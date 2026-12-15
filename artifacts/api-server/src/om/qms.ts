import type { IRouter, Request, Response, NextFunction } from "express";
import { sql } from "drizzle-orm";
import { db } from "./db";
import { requireAdmin } from "../lib/authorization";
import { QMS_ENABLED } from "../lib/features";
import { whoIs } from "./quality";
import { saToday } from "../purchasing/util";
import { SEED_AGENDAS, SEED_CHECKLISTS, SEED_KPIS, SEED_MEETINGS, SEED_REASONS, SEED_VERSION } from "./qmsSeed";

// The quality system's data: the lists behind the quality dashboard and the inspection forms (KPIs and their owners, reason codes,
// tick-sheets and audit sheets, the meetings and their agendas, the daily quality log) and the inspection records every form writes.
// The lists share one table, so a new list needs no new table. Inspections get their own table because the dashboards count them.

const requireAuth = (_req: Request, _res: Response, next: NextFunction) => next();
const isDay = (s: unknown) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const str = (v: unknown, n: number) => String(v === undefined || v === null ? "" : v).slice(0, n);

const SEEDS: Record<string, Record<string, string>[]> = {
  kpis: SEED_KPIS,
  reasons: SEED_REASONS,
  checklists: SEED_CHECKLISTS,
  meetings: SEED_MEETINGS,
  agendas: SEED_AGENDAS,
};
const KINDS = [...Object.keys(SEEDS), "dailylog"];
// Lists from the first version of the QMS pages (control points, documents, RACI, training, audit plan, meeting entries, reviewed marks)
// that the quality dashboard replaced. Removed once.
const RETIRED = ["controlPoints", "documents", "raci", "training", "audits", "meeting", "ack"];
const LONG_FIELDS = new Set(["items", "output", "notes", "issue", "action", "attendees", "purpose", "definition", "input", "record"]);

// Plain objects of short values only: a register row is a handful of fields, never a document.
function cleanData(b: unknown): Record<string, string> | null {
  if (!b || typeof b !== "object" || Array.isArray(b)) return null;
  const out: Record<string, string> = {};
  const keys = Object.keys(b as object).slice(0, 40);
  for (const k of keys) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(k)) continue;
    out[k] = str((b as any)[k], LONG_FIELDS.has(k) ? 4000 : 600);
  }
  return out;
}

const FORMS = ["inline", "eol", "embell", "finishing", "final", "packing", "checklist"];
const RESULTS = ["Pass", "Fail", "Hold"];

/**
 * Raises a non-conformance from outside the QMS pages, for example when a receiving inspection fails. One per source reference: asking
 * again for the same reference does nothing. Never throws: the caller's own work must not fail because the register could not be written.
 */
export async function raiseNc(n: { sourceRef: string; source: string; stage: string; problem: string; reasonCode?: string; qty?: number | null; disposition?: string; value?: string; orderNo?: string; client?: string; by?: string }): Promise<number | null> {
  if (!QMS_ENABLED) return null;
  try {
    const today = saToday();
    // The check and the insert run under one lock on the source reference, so two tablets raising the same one at the same moment get one record.
    const id = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(718501, hashtext(${"src:" + n.sourceRef}))`);
    const ex: any = await tx.execute(sql`SELECT id FROM quality_actions WHERE step_key = ${"src:" + n.sourceRef} LIMIT 1`);
    if (ex.rows.length) return ex.rows[0].id;
    const r: any = await tx.execute(sql`
      INSERT INTO quality_actions (order_id, order_no, client, stage, step_key, source_date, problem, value_text, whys, status, created_by, reason_code, qty_affected, disposition, source, source_ref)
      VALUES ('', ${str(n.orderNo, 60)}, ${str(n.client, 80)}, ${str(n.stage, 40)}, ${"src:" + n.sourceRef}, ${today}, ${str(n.problem, 800)}, ${str(n.value, 200)}, '["","","","",""]', 'open', ${str(n.by, 80) || "System"},
        ${str(n.reasonCode, 80)}, ${n.qty === undefined ? null : n.qty}, ${str(n.disposition, 40)}, ${str(n.source, 40)}, ${str(n.sourceRef, 80)})
      RETURNING id
    `);
    return r.rows[0].id;
    });
    return id;
  } catch (e: any) {
    console.error("[qms] could not raise a non-conformance:", e.message);
    return null;
  }
}

export function registerQms(app: IRouter) {
  const ready = db
    .execute(sql`
      CREATE TABLE IF NOT EXISTS qms_records (
        id SERIAL PRIMARY KEY, kind TEXT NOT NULL, data JSONB NOT NULL DEFAULT '{}'::jsonb,
        updated_by TEXT NOT NULL DEFAULT '', updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `)
    .then(() => db.execute(sql`CREATE INDEX IF NOT EXISTS qms_records_kind_idx ON qms_records (kind)`))
    .then(() => db.execute(sql`CREATE TABLE IF NOT EXISTS qms_seeded (kind TEXT PRIMARY KEY)`))
    .then(() =>
      db.execute(sql`
        CREATE TABLE IF NOT EXISTS qms_inspections (
          id SERIAL PRIMARY KEY, form TEXT NOT NULL, cp TEXT NOT NULL DEFAULT '', order_id TEXT NOT NULL DEFAULT '', order_no TEXT NOT NULL DEFAULT '',
          day TEXT NOT NULL, result TEXT NOT NULL DEFAULT 'Pass', data JSONB NOT NULL DEFAULT '{}'::jsonb,
          created_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `),
    )
    .then(() => db.execute(sql`CREATE INDEX IF NOT EXISTS qms_inspections_day_idx ON qms_inspections (day)`))
    .then(async () => {
      // Each starting list is loaded once per version. The marker row stops a list that people emptied on purpose from coming back. A new
      // version replaces the rows nobody has edited (they still say "Starting list") and leaves the ones somebody changed.
      for (const kind of Object.keys(SEEDS)) {
        const m: any = await db.execute(sql`INSERT INTO qms_seeded (kind) VALUES (${kind + ":" + SEED_VERSION}) ON CONFLICT DO NOTHING RETURNING kind`);
        if (!m.rows.length) continue;
        await db.execute(sql`DELETE FROM qms_records WHERE kind = ${kind} AND updated_by = 'Starting list'`);
        for (const row of SEEDS[kind]) {
          await db.execute(sql`INSERT INTO qms_records (kind, data, updated_by) VALUES (${kind}, ${JSON.stringify(row)}::jsonb, 'Starting list')`);
        }
      }
      // KPIs added after the first release are topped up by name, so a list somebody has already edited keeps its changes and gains the new ones.
      const top: any = await db.execute(sql`INSERT INTO qms_seeded (kind) VALUES ('topup:kpis:v3') ON CONFLICT DO NOTHING RETURNING kind`);
      if (top.rows.length) {
        const have: any = await db.execute(sql`SELECT data->>'kpi' AS kpi FROM qms_records WHERE kind = 'kpis'`);
        const names = new Set((have.rows as any[]).map((r) => String(r.kpi)));
        // Only when the list exists at all: an empty list that was just seeded already has every row, and one emptied on purpose stays empty.
        if (names.size) {
          for (const row of SEEDS.kpis) {
            if (!names.has(String(row.kpi))) await db.execute(sql`INSERT INTO qms_records (kind, data, updated_by) VALUES ('kpis', ${JSON.stringify(row)}::jsonb, 'Starting list')`);
          }
        }
      }
      // The floor meeting repeated the weekly review (same week, same defect of the week), so its starting rows are removed once. Rows someone edited stay.
      const dup: any = await db.execute(sql`INSERT INTO qms_seeded (kind) VALUES ('dedupe:floor:v1') ON CONFLICT DO NOTHING RETURNING kind`);
      if (dup.rows.length) await db.execute(sql`DELETE FROM qms_records WHERE kind IN ('meetings', 'agendas') AND updated_by = 'Starting list' AND data->>'meeting' = 'Production quality meeting (floor)'`);
      const gone: any = await db.execute(sql`INSERT INTO qms_seeded (kind) VALUES ('retired:v2') ON CONFLICT DO NOTHING RETURNING kind`);
      if (gone.rows.length) for (const kind of RETIRED) await db.execute(sql`DELETE FROM qms_records WHERE kind = ${kind}`);
    });
  ready.catch((e: any) => console.error("[om] qms tables init failed:", e.message));

  const wrap = (fn: (req: Request, res: Response) => Promise<void | Response>) => async (req: Request, res: Response) => {
    try {
      await ready;
      await fn(req, res);
    } catch (e: any) {
      console.error("[qms]", e.message);
      res.status(500).json({ message: e.message });
    }
  };
  const kindOf = (req: Request, res: Response): string | null => {
    const k = String(req.params.kind);
    if (!KINDS.includes(k)) { res.status(404).json({ message: "Unknown list" }); return null; }
    return k;
  };
  const idOf = (req: Request) => parseInt(String(req.params.id), 10) || 0;

  // ── Registers ─────────────────────────────────────────────────────────────
  app.get("/quality/qms/records/:kind", requireAuth, wrap(async (req, res) => {
    const kind = kindOf(req, res); if (!kind) return;
    const r: any = await db.execute(sql`SELECT id, data, updated_by, updated_at FROM qms_records WHERE kind = ${kind} ORDER BY id ASC LIMIT 5000`);
    res.json(r.rows.map((x: any) => ({ ...(x.data || {}), id: x.id, updatedBy: x.updated_by, updatedAt: new Date(x.updated_at).toISOString() })));
  }));

  app.post("/quality/qms/records/:kind", requireAuth, wrap(async (req, res): Promise<void | Response> => {
    const kind = kindOf(req, res); if (!kind) return;
    const d = cleanData(req.body);
    if (!d) return res.status(400).json({ message: "Nothing to save" });
    const by = await whoIs(req);
    const r: any = await db.execute(sql`INSERT INTO qms_records (kind, data, updated_by) VALUES (${kind}, ${JSON.stringify(d)}::jsonb, ${by}) RETURNING id`);
    res.status(201).json({ ok: true, id: r.rows[0].id });
  }));

  app.put("/quality/qms/records/:kind/:id", requireAuth, wrap(async (req, res): Promise<void | Response> => {
    const kind = kindOf(req, res); if (!kind) return;
    const d = cleanData(req.body);
    if (!d) return res.status(400).json({ message: "Nothing to save" });
    delete (d as any).id; delete (d as any).updatedBy; delete (d as any).updatedAt;
    const by = await whoIs(req);
    const r: any = await db.execute(sql`UPDATE qms_records SET data = ${JSON.stringify(d)}::jsonb, updated_by = ${by}, updated_at = NOW() WHERE id = ${idOf(req)} AND kind = ${kind} RETURNING id`);
    if (!r.rows.length) return res.status(404).json({ message: "Row not found" });
    res.json({ ok: true });
  }));

  app.delete("/quality/qms/records/:kind/:id", requireAdmin, wrap(async (req, res) => {
    const kind = kindOf(req, res); if (!kind) return;
    await db.execute(sql`DELETE FROM qms_records WHERE id = ${idOf(req)} AND kind = ${kind}`);
    res.json({ ok: true });
  }));

  // ── Inspections ───────────────────────────────────────────────────────────
  const inspOut = (x: any) => ({
    ...(x.data || {}), id: x.id, form: x.form, cp: x.cp, orderId: x.order_id, orderNo: x.order_no, day: x.day, result: x.result,
    createdBy: x.created_by, createdAt: new Date(x.created_at).toISOString(),
  });

  app.get("/quality/qms/inspections", requireAuth, wrap(async (req, res) => {
    const days = Math.min(3650, Math.max(1, parseInt(String(req.query.days || "365"), 10) || 365));
    const from = new Date(new Date(saToday() + "T00:00:00Z").getTime() - days * 86400000).toISOString().slice(0, 10);
    const orderId = String(req.query.orderId || "");
    const r: any = orderId
      ? await db.execute(sql`SELECT * FROM qms_inspections WHERE order_id = ${orderId} ORDER BY day DESC, id DESC LIMIT 200`)
      : await db.execute(sql`SELECT * FROM qms_inspections WHERE day >= ${from} ORDER BY day DESC, id DESC LIMIT 3000`);
    res.json(r.rows.map(inspOut));
  }));

  // The body is the whole inspection: the columns the lists and dashboards need are copied out, the rest is kept as it came.
  const cleanInspection = (b: any) => {
    const src = b && typeof b === "object" ? b : {};
    const form = String(src.form || "");
    const day = String(src.day || "");
    const result = String(src.result || "");
    if (!FORMS.includes(form)) return { error: "Unknown form" };
    if (!isDay(day)) return { error: "Enter the date of the inspection" };
    if (!RESULTS.includes(result)) return { error: "Choose the result" };
    const { id: _id, createdBy: _cb, createdAt: _ca, ...rest } = src;
    const json = JSON.stringify(rest);
    if (json.length > 60000) return { error: "That record is too large" };
    return { form, day, result, cp: str(src.cp, 20), orderId: str(src.orderId, 40), orderNo: str(src.orderNo, 60), json };
  };

  app.post("/quality/qms/inspections", requireAuth, wrap(async (req, res): Promise<void | Response> => {
    const c: any = cleanInspection(req.body);
    if (c.error) return res.status(400).json({ message: c.error });
    const by = await whoIs(req);
    const r: any = await db.execute(sql`
      INSERT INTO qms_inspections (form, cp, order_id, order_no, day, result, data, created_by)
      VALUES (${c.form}, ${c.cp}, ${c.orderId}, ${c.orderNo}, ${c.day}, ${c.result}, ${c.json}::jsonb, ${by}) RETURNING id
    `);
    res.status(201).json({ ok: true, id: r.rows[0].id });
  }));

  app.put("/quality/qms/inspections/:id", requireAuth, wrap(async (req, res): Promise<void | Response> => {
    const c: any = cleanInspection(req.body);
    if (c.error) return res.status(400).json({ message: c.error });
    const r: any = await db.execute(sql`
      UPDATE qms_inspections SET form = ${c.form}, cp = ${c.cp}, order_id = ${c.orderId}, order_no = ${c.orderNo}, day = ${c.day}, result = ${c.result}, data = ${c.json}::jsonb
      WHERE id = ${idOf(req)} RETURNING id
    `);
    if (!r.rows.length) return res.status(404).json({ message: "Inspection not found" });
    res.json({ ok: true });
  }));

  app.delete("/quality/qms/inspections/:id", requireAdmin, wrap(async (req, res) => {
    await db.execute(sql`DELETE FROM qms_inspections WHERE id = ${idOf(req)}`);
    res.json({ ok: true });
  }));

}
