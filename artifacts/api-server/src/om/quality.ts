import type { IRouter, Request, Response, NextFunction } from "express";
import { sql } from "drizzle-orm";
import { getAuth, clerkClient } from "@clerk/express";
import { db } from "./db";
import { requireAdmin } from "../lib/authorization";
import { DEMO_MODE, DEMO_USER } from "../lib/demo";
import { saToday } from "../purchasing/util";

// Weekly quality meeting: corrective action records for failed approvals and DC rejects, and the DC reject log.
// The approval pass rates themselves come from the critical path (approval outcomes and their dates).

const requireAuth = (_req: Request, _res: Response, next: NextFunction) => next();
const isDay = (s: unknown) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const str = (v: unknown, n: number) => String(v === undefined || v === null ? "" : v).slice(0, n);

/** The signed-in user's email or name, for "who" columns. Falls back to Unknown. */
export async function whoIs(req: Request): Promise<string> {
  if (DEMO_MODE) return DEMO_USER.username;
  try {
    const { userId } = getAuth(req);
    if (!userId) return "Unknown";
    const u: any = await clerkClient.users.getUser(userId);
    const primary = (u.emailAddresses || []).find((e: any) => e.id === u.primaryEmailAddressId) || (u.emailAddresses || [])[0];
    return (primary && primary.emailAddress) || u.username || [u.firstName, u.lastName].filter(Boolean).join(" ") || "Unknown";
  } catch {
    return "Unknown";
  }
}

// Fit, PPS and DC are the original sources. The rest are the QMS stages, so a non-conformance can be raised from any inspection.
const STAGES = ["Fit", "PPS", "DC", "Inbound and pre-production", "Production", "Dispatch", "System-wide", "Other"];
const DISPOSITIONS = ["Hold", "Rework", "Release with concession", "Reject"];
const JOB_PHASES = ["Cutting", "Branding", "Sewing", "Clean and F-check", "Pressing", "Packing"];

function cleanAction(b: any) {
  const src = b && typeof b === "object" ? b : {};
  const whysIn: any[] = Array.isArray(src.whys) ? src.whys : [];
  const whys = Array.from({ length: 5 }, (_v, i) => str(whysIn[i], 300));
  return {
    orderId: str(src.orderId, 40),
    orderNo: str(src.orderNo, 60),
    client: str(src.client, 80),
    stage: STAGES.includes(String(src.stage)) ? String(src.stage) : "Other",
    stepKey: str(src.stepKey, 60),
    sourceDate: isDay(src.sourceDate) ? String(src.sourceDate) : "",
    problem: str(src.problem, 800).trim(),
    value: str(src.value, 200),
    whys,
    rootCause: str(src.rootCause, 600),
    solution: str(src.solution, 1200),
    owner: str(src.owner, 80),
    due: isDay(src.due) ? String(src.due) : "",
    signedBy: str(src.signedBy, 80),
    signedOn: isDay(src.signedOn) ? String(src.signedOn) : "",
    result: str(src.result, 1200),
    status: src.status === "closed" ? "closed" : "open",
    reasonCode: str(src.reasonCode, 80),
    qtyAffected: src.qtyAffected === null || src.qtyAffected === undefined || src.qtyAffected === "" || !Number.isFinite(Math.round(Number(src.qtyAffected))) ? null : Math.max(0, Math.round(Number(src.qtyAffected))),
    disposition: DISPOSITIONS.includes(String(src.disposition)) ? String(src.disposition) : "",
    source: str(src.source, 40),
    sourceRef: str(src.sourceRef, 80),
    verifiedBy: str(src.verifiedBy, 80),
  };
}

const actionOut = (x: any) => {
  let whys: string[] = [];
  try {
    whys = JSON.parse(x.whys || "[]");
  } catch {
    whys = [];
  }
  while (whys.length < 5) whys.push("");
  return {
    id: x.id, orderId: x.order_id, orderNo: x.order_no, client: x.client, stage: x.stage, stepKey: x.step_key, sourceDate: x.source_date,
    problem: x.problem, value: x.value_text, whys, rootCause: x.root_cause, solution: x.solution, owner: x.owner, due: x.due,
    signedBy: x.signed_by, signedOn: x.signed_on, result: x.result, status: x.status, createdBy: x.created_by,
    reasonCode: x.reason_code || "", qtyAffected: x.qty_affected === undefined ? null : x.qty_affected, disposition: x.disposition || "", source: x.source || "",
    sourceRef: x.source_ref || "", verifiedBy: x.verified_by || "", closedOn: x.closed_on || "",
    createdAt: new Date(x.created_at).toISOString(), updatedAt: new Date(x.updated_at).toISOString(),
  };
};

export function registerQuality(app: IRouter) {
  const ready = db
    .execute(sql`
      CREATE TABLE IF NOT EXISTS quality_actions (
        id SERIAL PRIMARY KEY,
        order_id TEXT NOT NULL DEFAULT '', order_no TEXT NOT NULL DEFAULT '', client TEXT NOT NULL DEFAULT '',
        stage TEXT NOT NULL DEFAULT 'Other', step_key TEXT NOT NULL DEFAULT '', source_date TEXT NOT NULL DEFAULT '',
        problem TEXT NOT NULL DEFAULT '', value_text TEXT NOT NULL DEFAULT '', whys TEXT NOT NULL DEFAULT '[]',
        root_cause TEXT NOT NULL DEFAULT '', solution TEXT NOT NULL DEFAULT '', owner TEXT NOT NULL DEFAULT '', due TEXT NOT NULL DEFAULT '',
        signed_by TEXT NOT NULL DEFAULT '', signed_on TEXT NOT NULL DEFAULT '', result TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'open', created_by TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `)
    .then(() =>
      db.execute(sql`
        ALTER TABLE quality_actions
          ADD COLUMN IF NOT EXISTS reason_code TEXT NOT NULL DEFAULT '',
          ADD COLUMN IF NOT EXISTS qty_affected INTEGER,
          ADD COLUMN IF NOT EXISTS disposition TEXT NOT NULL DEFAULT '',
          ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT '',
          ADD COLUMN IF NOT EXISTS source_ref TEXT NOT NULL DEFAULT '',
          ADD COLUMN IF NOT EXISTS verified_by TEXT NOT NULL DEFAULT '',
          ADD COLUMN IF NOT EXISTS closed_on TEXT NOT NULL DEFAULT ''
      `),
    )
    .then(() =>
      db.execute(sql`
        CREATE TABLE IF NOT EXISTS dc_rejects (
          id SERIAL PRIMARY KEY,
          order_id TEXT NOT NULL, order_no TEXT NOT NULL DEFAULT '', client TEXT NOT NULL DEFAULT '', day TEXT NOT NULL,
          qty INTEGER NOT NULL DEFAULT 0, reason TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
          created_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `),
    )
    .then(() =>
      db.execute(sql`
        CREATE TABLE IF NOT EXISTS job_card_results (
          order_id TEXT NOT NULL, phase TEXT NOT NULL,
          units_in INTEGER, units_out INTEGER, rejects INTEGER, reworks INTEGER,
          started TEXT NOT NULL DEFAULT '', finished TEXT NOT NULL DEFAULT '', comments TEXT NOT NULL DEFAULT '', signed_by TEXT NOT NULL DEFAULT '',
          updated_by TEXT NOT NULL DEFAULT '', updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (order_id, phase)
        )
      `),
    )
    .then(() =>
      db.execute(sql`
        CREATE TABLE IF NOT EXISTS audit_findings (
          id SERIAL PRIMARY KEY,
          day TEXT NOT NULL, source TEXT NOT NULL DEFAULT '', order_id TEXT NOT NULL DEFAULT '', order_no TEXT NOT NULL DEFAULT '',
          client TEXT NOT NULL DEFAULT '', defect TEXT NOT NULL, qty INTEGER NOT NULL DEFAULT 1, notes TEXT NOT NULL DEFAULT '',
          created_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `),
    )
    // Major or minor, as the RBA report counts them (the KPI tracker has one line for each).
    .then(() => db.execute(sql`ALTER TABLE audit_findings ADD COLUMN IF NOT EXISTS severity TEXT NOT NULL DEFAULT ''`));
  ready.catch((e: any) => console.error("[om] quality tables init failed:", e.message));

  const wrap = (fn: (req: Request, res: Response) => Promise<void | Response>) => async (req: Request, res: Response) => {
    try {
      await ready;
      await fn(req, res);
    } catch (e: any) {
      console.error("[quality]", e.message);
      res.status(500).json({ message: e.message });
    }
  };

  // ── Corrective actions ────────────────────────────────────────────────────
  app.get("/quality/actions", requireAuth, wrap(async (_req, res) => {
    const r: any = await db.execute(sql`SELECT * FROM quality_actions ORDER BY (status = 'open') DESC, updated_at DESC, id DESC`);
    res.json(r.rows.map(actionOut));
  }));

  app.get("/quality/actions/:id", requireAuth, wrap(async (req, res): Promise<void | Response> => {
    const r: any = await db.execute(sql`SELECT * FROM quality_actions WHERE id = ${parseInt(String(req.params.id), 10) || 0}`);
    if (!r.rows.length) return res.status(404).json({ message: "Action not found" });
    res.json(actionOut(r.rows[0]));
  }));

  // One action per failed approval: asking again for the same order and step returns the one that exists.
  app.post("/quality/actions", requireAuth, wrap(async (req, res): Promise<void | Response> => {
    const a = cleanAction(req.body);
    if (!a.problem) return res.status(400).json({ message: "Describe the problem" });
    const by = await whoIs(req);
    // The check and the insert run under one lock on the order, step and date, so two tablets raising the same action at the same moment get one record.
    const made: { id: number; existing: boolean } = await db.transaction(async (tx) => {
    if (a.orderId && a.stepKey) {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(718502, hashtext(${a.orderId + "|" + a.stepKey + "|" + a.sourceDate}))`);
      const ex: any = await tx.execute(sql`SELECT id FROM quality_actions WHERE order_id = ${a.orderId} AND step_key = ${a.stepKey} AND source_date = ${a.sourceDate} LIMIT 1`);
      if (ex.rows.length) return { id: ex.rows[0].id, existing: true };
    }
    const r: any = await tx.execute(sql`
      INSERT INTO quality_actions (order_id, order_no, client, stage, step_key, source_date, problem, value_text, whys, root_cause, solution, owner, due, signed_by, signed_on, result, status, created_by, reason_code, qty_affected, disposition, source, source_ref, verified_by)
      VALUES (${a.orderId}, ${a.orderNo}, ${a.client}, ${a.stage}, ${a.stepKey}, ${a.sourceDate}, ${a.problem}, ${a.value}, ${JSON.stringify(a.whys)}, ${a.rootCause}, ${a.solution}, ${a.owner}, ${a.due}, ${a.signedBy}, ${a.signedOn}, ${a.result}, ${a.status}, ${by}, ${a.reasonCode}, ${a.qtyAffected}, ${a.disposition}, ${a.source}, ${a.sourceRef}, ${a.verifiedBy})
      RETURNING id
    `);
    return { id: r.rows[0].id, existing: false };
    });
    if (made.existing) return res.json({ ok: true, id: made.id, existing: true });
    res.status(201).json({ ok: true, id: made.id });
  }));

  // Only the fields that are in the body change; the rest keep what is stored, so a screen that leaves out the whys or the quantity does not blank them.
  app.put("/quality/actions/:id", requireAuth, wrap(async (req, res): Promise<void | Response> => {
    const id = parseInt(String(req.params.id), 10) || 0;
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const out: { code: number; message: string } | null = await db.transaction(async (tx) => {
      const curRes: any = await tx.execute(sql`SELECT * FROM quality_actions WHERE id = ${id} FOR UPDATE`);
      if (!curRes.rows.length) return { code: 404, message: "Action not found" };
      const cur = actionOut(curRes.rows[0]);
      const sent: Record<string, unknown> = {};
      for (const k of Object.keys(cur)) if ((body as any)[k] !== undefined) sent[k] = (body as any)[k];
      const a = cleanAction({ ...cur, ...sent });
      if (!a.problem) return { code: 400, message: "Describe the problem" };
      if (a.status === "closed" && (!a.solution.trim() || !a.result.trim())) return { code: 400, message: "Add the solution and the result before closing the action" };
      // One raised by the system (a failed audit, a customer return, a failed receiving check, a call) needs an owner and someone else's check that the fix worked before it can close.
      if (a.status === "closed") {
        const src = String(curRes.rows[0].source || "");
        if (["AQL audit", "Customer return", "Receiving inspection", "call"].includes(src) && (!String(a.owner || "").trim() || !String(a.verifiedBy || "").trim())) return { code: 400, message: "This non-conformance was raised by the system. Name the owner of the action and who checked that it worked before closing it." };
      }
      await tx.execute(sql`
        UPDATE quality_actions SET
          stage = ${a.stage}, problem = ${a.problem}, value_text = ${a.value}, whys = ${JSON.stringify(a.whys)}, root_cause = ${a.rootCause},
          solution = ${a.solution}, owner = ${a.owner}, due = ${a.due}, signed_by = ${a.signedBy}, signed_on = ${a.signedOn},
          result = ${a.result}, status = ${a.status}, updated_at = NOW(),
          reason_code = ${a.reasonCode}, qty_affected = ${a.qtyAffected}, disposition = ${a.disposition}, verified_by = ${a.verifiedBy},
          closed_on = CASE WHEN ${a.status}::text = 'closed' THEN (CASE WHEN closed_on = '' THEN ${saToday()} ELSE closed_on END) ELSE '' END
        WHERE id = ${id}
      `);
      return null;
    });
    if (out) return res.status(out.code).json({ message: out.message });
    res.json({ ok: true });
  }));

  app.delete("/quality/actions/:id", requireAdmin, wrap(async (req, res) => {
    await db.execute(sql`DELETE FROM quality_actions WHERE id = ${parseInt(String(req.params.id), 10) || 0}`);
    res.json({ ok: true });
  }));

  // ── DC rejects ────────────────────────────────────────────────────────────
  app.get("/quality/dc-rejects", requireAuth, wrap(async (_req, res) => {
    const r: any = await db.execute(sql`SELECT * FROM dc_rejects ORDER BY day DESC, id DESC`);
    res.json(r.rows.map((x: any) => ({
      id: x.id, orderId: x.order_id, orderNo: x.order_no, client: x.client, day: x.day, qty: x.qty, reason: x.reason, notes: x.notes, createdBy: x.created_by,
    })));
  }));

  app.post("/quality/dc-rejects", requireAuth, wrap(async (req, res): Promise<void | Response> => {
    const b = req.body || {};
    const orderId = str(b.orderId, 40).trim();
    const day = String(b.day || "");
    const qty = Math.round(Number(b.qty));
    const reason = str(b.reason, 120).trim();
    const notes = str(b.notes, 500).trim();
    if (!orderId) return res.status(400).json({ message: "Choose the order" });
    if (!isDay(day)) return res.status(400).json({ message: "Enter the date the DC rejected it" });
    if (!Number.isFinite(qty) || qty < 1 || qty > 10000000) return res.status(400).json({ message: "Enter the number of units rejected" });
    if (!reason) return res.status(400).json({ message: "Choose a reason" });
    if (/^other/i.test(reason) && !notes) return res.status(400).json({ message: "Add notes when the reason is Other" });
    const by = await whoIs(req);
    const r: any = await db.execute(sql`
      INSERT INTO dc_rejects (order_id, order_no, client, day, qty, reason, notes, created_by)
      VALUES (${orderId}, ${str(b.orderNo, 60)}, ${str(b.client, 80)}, ${day}, ${qty}, ${reason}, ${notes}, ${by}) RETURNING id
    `);
    res.status(201).json({ ok: true, id: r.rows[0].id });
  }));

  app.delete("/quality/dc-rejects/:id", requireAdmin, wrap(async (req, res) => {
    await db.execute(sql`DELETE FROM dc_rejects WHERE id = ${parseInt(String(req.params.id), 10) || 0}`);
    res.json({ ok: true });
  }));

  // ── Job card results ──────────────────────────────────────────────────────
  // What the paper job card records for each phase of an order: units in, units out, rejects, reworks, start and finish and
  // comments. Typed in once when production is done, so rejects and reworks per phase can be counted and shown on the quality
  // dashboard. Cutting uses Units out for the units cut; Packing uses Units in for received and Units out for packed.
  const num = (v: unknown) => {
    if (v === undefined || v === null || v === "") return null;
    const n = Math.round(Number(v));
    return Number.isFinite(n) && n >= 0 && n <= 10000000 ? n : null;
  };
  const jcOut = (x: any) => ({
    orderId: x.order_id, phase: x.phase, unitsIn: x.units_in, unitsOut: x.units_out, rejects: x.rejects, reworks: x.reworks,
    started: x.started, finished: x.finished, comments: x.comments, signedBy: x.signed_by, updatedBy: x.updated_by, updatedAt: new Date(x.updated_at).toISOString(),
  });

  app.get("/quality/job-card-results", requireAuth, wrap(async (_req, res) => {
    const r: any = await db.execute(sql`SELECT * FROM job_card_results ORDER BY updated_at DESC LIMIT 5000`);
    res.json(r.rows.map(jcOut));
  }));

  app.get("/quality/job-card-results/:orderId", requireAuth, wrap(async (req, res) => {
    const r: any = await db.execute(sql`SELECT * FROM job_card_results WHERE order_id = ${String(req.params.orderId)}`);
    res.json(r.rows.map(jcOut));
  }));

  // One phase at a time, so two people typing different phases do not overwrite each other.
  app.put("/quality/job-card-results/:orderId/:phase", requireAuth, wrap(async (req, res): Promise<void | Response> => {
    const phase = String(req.params.phase);
    if (JOB_PHASES.indexOf(phase) < 0) return res.status(400).json({ message: "Unknown phase" });
    const b = req.body || {};
    const by = await whoIs(req);
    const started = str(b.started, 40);
    const finished = str(b.finished, 40);
    await db.execute(sql`
      INSERT INTO job_card_results (order_id, phase, units_in, units_out, rejects, reworks, started, finished, comments, signed_by, updated_by, updated_at)
      VALUES (${String(req.params.orderId)}, ${phase}, ${num(b.unitsIn)}, ${num(b.unitsOut)}, ${num(b.rejects)}, ${num(b.reworks)}, ${started}, ${finished}, ${str(b.comments, 600)}, ${str(b.signedBy, 80)}, ${by}, NOW())
      ON CONFLICT (order_id, phase) DO UPDATE SET units_in = EXCLUDED.units_in, units_out = EXCLUDED.units_out, rejects = EXCLUDED.rejects, reworks = EXCLUDED.reworks,
        started = EXCLUDED.started, finished = EXCLUDED.finished, comments = EXCLUDED.comments, signed_by = EXCLUDED.signed_by, updated_by = EXCLUDED.updated_by, updated_at = NOW()
    `);
    res.json({ ok: true });
  }));

  app.delete("/quality/job-card-results/:orderId", requireAdmin, wrap(async (req, res) => {
    await db.execute(sql`DELETE FROM job_card_results WHERE order_id = ${String(req.params.orderId)}`);
    res.json({ ok: true });
  }));

  // ── Audit findings ────────────────────────────────────────────────────────
  // What an audit (the external quality auditor's RBA report, an internal audit) found, one row per defect type per
  // report, so the defect history shows which problem is biggest and whether it is coming down.
  const findingOut = (x: any) => ({
    id: x.id, day: x.day, source: x.source, orderId: x.order_id, orderNo: x.order_no, client: x.client, defect: x.defect, qty: x.qty, notes: x.notes, createdBy: x.created_by,
    severity: x.severity || "",
  });

  app.get("/quality/audit-findings", requireAuth, wrap(async (_req, res) => {
    const r: any = await db.execute(sql`SELECT * FROM audit_findings ORDER BY day DESC, id DESC LIMIT 2000`);
    res.json(r.rows.map(findingOut));
  }));

  app.post("/quality/audit-findings", requireAuth, wrap(async (req, res): Promise<void | Response> => {
    const b = req.body || {};
    const day = String(b.day || "");
    const defect = str(b.defect, 120).trim();
    const qty = Math.round(Number(b.qty));
    const notes = str(b.notes, 500).trim();
    if (!isDay(day)) return res.status(400).json({ message: "Enter the date of the audit" });
    if (!defect) return res.status(400).json({ message: "Choose the defect type" });
    if (!Number.isFinite(qty) || qty < 1 || qty > 100000) return res.status(400).json({ message: "Enter how many were found" });
    if (/^other/i.test(defect) && !notes) return res.status(400).json({ message: "Add notes when the defect is Other" });
    const by = await whoIs(req);
    const r: any = await db.execute(sql`
      INSERT INTO audit_findings (day, source, order_id, order_no, client, defect, qty, notes, created_by, severity)
      VALUES (${day}, ${str(b.source, 60).trim()}, ${str(b.orderId, 40)}, ${str(b.orderNo, 60)}, ${str(b.client, 80)}, ${defect}, ${qty}, ${notes}, ${by}, ${b.severity === "Major" || b.severity === "Minor" ? b.severity : ""}) RETURNING id
    `);
    res.status(201).json({ ok: true, id: r.rows[0].id });
  }));

  app.delete("/quality/audit-findings/:id", requireAdmin, wrap(async (req, res) => {
    await db.execute(sql`DELETE FROM audit_findings WHERE id = ${parseInt(String(req.params.id), 10) || 0}`);
    res.json({ ok: true });
  }));
}
