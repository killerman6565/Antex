import { Router, type IRouter } from "express";
import { tracked, added } from "./history";
import { query, withTx } from "../lib/pg";
import { requirePerm } from "./perm";
import { runningHours, serviceState, saDay } from "@workspace/production-calc/antex";
import { text, num, fail, bad, missing, int, bool, isDay, actor, event, assertDept, r1, r2, type Q, when, scopeOf } from "./util";
import { raiseCall } from "./calls";
import { recalcDept, loadCtx } from "./engine";
import { ratesOf } from "./rates";

// Machine care: breakdowns, planned services, spares, planned stops on the board, repeat offenders, planned against unplanned downtime, and who runs which machine each shift.
// Mounted at /api/ax/care. A breakdown raised from the tablet also marks the machine down for the planner; closing it marks the machine working again.
const router: IRouter = Router();
const view = requirePerm("ax.view"), floor = requirePerm("ax.floor"), edit = requirePerm("ax.edit"), plan = requirePerm("ax.plan"), admin = requirePerm("ax.admin");

/** The failure-mode list a machine uses: looms, knitting machines, braiders, warpers, winders, then the ones that fit any machine. */
const modeGroup = (grp: string) => (/warp/.test(grp) ? "warp" : ["knit", "weave", "braid", "wind"].includes(grp) ? grp : "");
const MIN = 60000;
const ts = (v: unknown, what: string): Date | null => { if (v === undefined || v === null || v === "") return null; const d = new Date(String(v)); if (isNaN(d.getTime())) throw bad(what + " is not a valid date and time."); return d; };
const mustMachine = async (code: unknown, q: Q = (s, p) => query(s, p as unknown[])) => { const m = (await q("SELECT * FROM ax_machines WHERE code = $1", [text(code, 40)]))[0]; if (!m) throw missing("Machine"); return m; };

// ---------------------------------------------------------------- failure modes and the planned/unplanned tag on stop reasons
router.get("/failure-modes", view, async (req, res) => {
  try {
    const code = text(req.query.machine, 40); let grps: string[] | null = null;
    if (code) { const m = await mustMachine(code); grps = ["", modeGroup(m.grp)]; }
    res.json(await query("SELECT id, grp, name, active FROM ax_failure_modes WHERE ($1::text[] IS NULL OR grp = ANY($1::text[])) AND ($2::boolean OR active) ORDER BY (grp = ''), grp, sort, name", [grps, bool(req.query.all)]));
  } catch (e) { fail(res, e); }
});
router.post("/failure-modes", admin, async (req, res) => {
  try {
    const grp = text(req.body && req.body.grp, 12), name = text(req.body && req.body.name, 80); if (!name) throw bad("Give the failure mode a name.");
    if (!["", "knit", "weave", "braid", "warp", "wind"].includes(grp)) throw bad("Choose a machine type from the list.");
    const r = await query("INSERT INTO ax_failure_modes (grp, name, sort) VALUES ($1,$2,50) ON CONFLICT (grp, name) DO UPDATE SET active = TRUE RETURNING id", [grp, name]);
    await added(req, "Failure mode", name);
    res.status(201).json({ id: r[0].id });
  } catch (e) { fail(res, e); }
});
router.put("/failure-modes/:id", admin, tracked("Failure mode", "ax_failure_modes", "id", (req) => req.params.id), async (req, res) => {
  try { const u = await query("UPDATE ax_failure_modes SET active = $2 WHERE id = $1 RETURNING id", [int(req.params.id), bool(req.body && req.body.active)]); if (!u.length) throw missing("Failure mode"); res.json({ ok: true }); } catch (e) { fail(res, e); }
});
router.get("/reasons", view, async (_req, res) => { try { res.json(await query("SELECT id, name, dept, planned, off_standard AS \"offStandard\", active FROM ax_reasons WHERE kind = 'stop' ORDER BY sort, name")); } catch (e) { fail(res, e); } });

// ---------------------------------------------------------------- breakdowns
const BD_SQL = `SELECT b.id, b.machine, b.dept, b.stop_id AS "stopId", b.failure_mode AS "failureMode", b.description, b.reported_by AS "reportedBy", b.fixed_by AS "fixedBy", b.started_at AS "startedAt", b.ended_at AS "endedAt",
  b.root_cause AS "rootCause", b.action, b.cost, b.marked_down AS "markedDown",
  CASE WHEN b.ended_at IS NULL THEN 'open' ELSE 'closed' END AS status,
  round((extract(epoch FROM (coalesce(b.ended_at, now()) - b.started_at)) / 60)::numeric, 0)::int AS minutes,
  coalesce((SELECT sum(p.qty * coalesce(p.unit_cost, 0)) FROM ax_breakdown_parts p WHERE p.breakdown_id = b.id), 0)::float AS "partsCost",
  coalesce((SELECT json_agg(json_build_object('id', p.id, 'name', p.name, 'qty', p.qty, 'unitCost', p.unit_cost) ORDER BY p.id) FROM ax_breakdown_parts p WHERE p.breakdown_id = b.id), '[]'::json) AS parts
  FROM ax_breakdowns b`;

type PartIn = { spareId?: number; name?: string; qty?: number };
/** Adds the parts used to a breakdown and takes them off the spares list. A spare that is not on the list can be typed in by name. */
async function addParts(q: Q, id: number, parts: unknown) {
  if (parts === undefined || parts === null) return;
  if (!Array.isArray(parts) || parts.length > 30) throw bad("Parts used must be a short list.");
  for (const p of parts as PartIn[]) {
    const qty = num(p && p.qty); if (!qty || qty <= 0 || qty > 100000) throw bad("Enter how many of each part were used.");
    if (p.spareId) {
      const s = (await q("SELECT * FROM ax_spares WHERE id = $1 FOR UPDATE", [int(p.spareId)]))[0]; if (!s) throw missing("Spare part");
      await q("UPDATE ax_spares SET on_hand = greatest(0, on_hand - $2), updated_at = now() WHERE id = $1", [s.id, qty]);
      await q("INSERT INTO ax_breakdown_parts (breakdown_id, spare_id, name, qty, unit_cost) VALUES ($1,$2,$3,$4,$5)", [id, s.id, s.name, qty, s.unit_cost]);
    } else {
      const name = text(p.name, 80); if (!name) throw bad("Choose the spare part or type its name.");
      await q("INSERT INTO ax_breakdown_parts (breakdown_id, name, qty) VALUES ($1,$2,$3)", [id, name, qty]);
    }
  }
}
async function checkMode(m: any, mode: string) {
  if (!mode) throw bad("Choose what failed.");
  const ok = (await query("SELECT 1 FROM ax_failure_modes WHERE name = $1 AND grp = ANY($2::text[]) AND active", [mode, ["", modeGroup(m.grp)]])).length;
  if (!ok) throw bad("\"" + mode + "\" is not on the failure list for " + m.code + ". Choose one from the list.");
}

router.get("/breakdowns", view, async (req, res) => {
  try {
    const machine = text(req.query.machine, 40), open = bool(req.query.open), from = ts(req.query.from, "From"), to = ts(req.query.to, "To");
    res.json(await query(BD_SQL + " WHERE ($1::text = '' OR b.machine = $1) AND (NOT $2::boolean OR b.ended_at IS NULL) AND ($3::timestamptz IS NULL OR b.started_at >= $3) AND ($4::timestamptz IS NULL OR b.started_at < $4) ORDER BY b.started_at DESC LIMIT $5", [machine, open, from, to, Math.min(500, int(req.query.limit, 200))]));
  } catch (e) { fail(res, e); }
});
router.get("/breakdowns/:id", view, async (req, res) => { try { const r = (await query(BD_SQL + " WHERE b.id = $1", [int(req.params.id)]))[0]; if (!r) throw missing("Breakdown"); res.json(r); } catch (e) { fail(res, e); } });

// Log a breakdown. From the tablet: the machine is stopped and marked down for the planner. From the office: give the start and end after the event (markDown false).
router.post("/breakdowns", floor, async (req, res) => {
  try {
    const b = req.body || {}; const who = text(b.operator, 80) || actor(req);
    const m = await mustMachine(b.machine); await checkMode(m, text(b.failureMode, 80));
    const started = ts(b.startedAt, "The start time") || when(b), ended = ts(b.endedAt, "The end time");
    if (started.getTime() > Date.now() + 5 * MIN) throw bad("The start time is in the future.");
    if (ended && ended <= started) throw bad("The end time must be after the start time.");
    const markDown = !ended && b.markDown !== false;
    const cost = b.cost === undefined || b.cost === null || b.cost === "" ? null : num(b.cost); if (cost !== null && (cost < 0 || cost > 1e8)) throw bad("Enter the cost as a number of rand.");
    const id = await withTx(async (q: Q) => {
      await q("SELECT 1 FROM ax_machines WHERE code = $1 FOR UPDATE", [m.code]);
      if (!ended && (await q("SELECT 1 FROM ax_breakdowns WHERE machine = $1 AND ended_at IS NULL", [m.code])).length) throw bad(m.code + " already has an open breakdown. Close it first.");
      let stopId: number | null = null;
      if (!ended) {
        const open = (await q("SELECT id FROM ax_stops WHERE machine = $1 AND scope = 'machine' AND ended_at IS NULL", [m.code]))[0];
        if (open) stopId = open.id;
        else if (markDown) {
          // the machine was still showing as running: stop it with the Break down reason so the lost time counts
          const r = (await q("SELECT id, name, off_standard FROM ax_reasons WHERE kind = 'stop' AND name = 'Break down' AND active ORDER BY dept LIMIT 1"))[0];
          const jobs = (await q("SELECT job_id FROM ax_runs WHERE machine = $1 AND ended_at IS NULL", [m.code])).map((x: any) => x.job_id);
          stopId = (await q("INSERT INTO ax_stops (machine, job_id, scope, dept, reason_id, reason, off_standard, operator, note) VALUES ($1,$2,'machine',$3,$4,$5,$6,$7,$8) RETURNING id", [m.code, jobs[0] || null, m.dept, r ? r.id : null, r ? r.name : "Break down", r ? r.off_standard : false, who, "Breakdown"]))[0].id;
          if (jobs.length) await q("UPDATE ax_jobs SET status = 'stopped', updated_at = now() WHERE id = ANY($1::int[]) AND status = 'running'", [jobs]);
        }
      }
      const row = (await q("INSERT INTO ax_breakdowns (machine, dept, stop_id, failure_mode, description, reported_by, fixed_by, started_at, ended_at, root_cause, action, cost, marked_down) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id",
        [m.code, m.dept, stopId, text(b.failureMode, 80), text(b.description, 400), who, text(b.fixedBy, 80), started, ended, text(b.rootCause, 300), text(b.action, 300), cost, markDown]))[0];
      await addParts(q, row.id, b.parts);
      if (markDown) await q("UPDATE ax_machines SET status = 'down' WHERE code = $1", [m.code]);
      await event("care", who, m.code + " breakdown: " + text(b.failureMode, 80) + (markDown ? " (marked down)" : ""), {}, q);
      return row.id;
    });
    if (markDown) await recalcDept(m.dept); // after the commit, so the planner sees the machine as down
    // a machine that has just broken calls the workshop itself, so nobody presses two buttons
    if (markDown) await raiseCall("maintenance", m.code, m.dept, who, text(b.failureMode, 80), when(b));
    res.status(201).json({ id });
  } catch (e) { fail(res, e); }
});

// Repaired. Marks the machine working again (when this was the only open breakdown) and ends the stop it was raised from, which restarts the paused jobs.
router.post("/breakdowns/:id/close", floor, async (req, res) => {
  try {
    const b = req.body || {}; const who = text(b.operator, 80) || actor(req);
    const cost = b.cost === undefined || b.cost === null || b.cost === "" ? undefined : num(b.cost); if (cost !== undefined && (cost === null || cost < 0 || cost > 1e8)) throw bad("Enter the cost as a number of rand.");
    const out = await withTx(async (q: Q) => {
      const bd = (await q("SELECT * FROM ax_breakdowns WHERE id = $1 FOR UPDATE", [int(req.params.id)]))[0]; if (!bd) throw missing("Breakdown");
      if (bd.ended_at) throw bad("This breakdown is already closed.");
      const ended = ts(b.endedAt, "The end time") || when(b); if (ended <= new Date(bd.started_at)) throw bad("The end time must be after the start time.");
      await q("UPDATE ax_breakdowns SET ended_at = $2, fixed_by = coalesce(nullif($3,''), fixed_by, ''), root_cause = coalesce(nullif($4,''), root_cause), action = coalesce(nullif($5,''), action), cost = coalesce($6, cost) WHERE id = $1",
        [bd.id, ended, text(b.fixedBy, 80) || who, text(b.rootCause, 300), text(b.action, 300), cost === undefined ? null : cost]);
      await addParts(q, bd.id, b.parts);
      let backUp = false;
      if (bd.marked_down && b.backUp !== false && !(await q("SELECT 1 FROM ax_breakdowns WHERE machine = $1 AND ended_at IS NULL AND id <> $2", [bd.machine, bd.id])).length) {
        await q("UPDATE ax_machines SET status = 'ok' WHERE code = $1", [bd.machine]); backUp = true;
        // and the call to the workshop is answered by the repair
        await q("UPDATE ax_calls SET closed_at = now(), closed_by = $2, close_note = 'Repaired', ack_at = coalesce(ack_at, now()), ack_by = CASE WHEN ack_at IS NULL THEN $2 ELSE ack_by END WHERE machine = $1 AND kind = 'maintenance' AND closed_at IS NULL", [bd.machine, who]);
        if (bd.stop_id && b.resumeStop !== false) {
          const s = (await q("UPDATE ax_stops SET ended_at = now() WHERE id = $1 AND ended_at IS NULL RETURNING machine, scope", [bd.stop_id]))[0];
          if (s && s.scope === "machine") await q("UPDATE ax_jobs SET status = 'running', updated_at = now() WHERE status = 'stopped' AND id IN (SELECT job_id FROM ax_runs WHERE machine = $1 AND ended_at IS NULL)", [bd.machine]);
        }
      }
      await event("care", who, bd.machine + " repaired after " + Math.round((ended.getTime() - new Date(bd.started_at).getTime()) / MIN) + " min (" + bd.failure_mode + ")" + (backUp ? ", marked working" : ""), {}, q);
      return { backUp, dept: bd.dept };
    });
    if (out.backUp) await recalcDept(out.dept);
    res.json({ ok: true, backUp: out.backUp });
  } catch (e) { fail(res, e); }
});
router.put("/breakdowns/:id", edit, async (req, res) => {
  try {
    const b = req.body || {}; const bd = (await query("SELECT * FROM ax_breakdowns WHERE id = $1", [int(req.params.id)]))[0]; if (!bd) throw missing("Breakdown");
    const m = await mustMachine(bd.machine); const mode = "failureMode" in b ? text(b.failureMode, 80) : bd.failure_mode; if (mode !== bd.failure_mode) await checkMode(m, mode);
    const s = "startedAt" in b ? ts(b.startedAt, "The start time") : new Date(bd.started_at), e2 = "endedAt" in b ? ts(b.endedAt, "The end time") : bd.ended_at ? new Date(bd.ended_at) : null;
    if (!s || (e2 && e2 <= s)) throw bad("The end time must be after the start time.");
    const cost = "cost" in b ? (b.cost === null || b.cost === "" ? null : num(b.cost)) : bd.cost; if (cost !== null && (cost === undefined || cost < 0 || cost > 1e8)) throw bad("Enter the cost as a number of rand.");
    await query("UPDATE ax_breakdowns SET failure_mode=$2, description=$3, fixed_by=$4, root_cause=$5, action=$6, cost=$7, started_at=$8, ended_at=$9 WHERE id=$1",
      [bd.id, mode, "description" in b ? text(b.description, 400) : bd.description, "fixedBy" in b ? text(b.fixedBy, 80) : bd.fixed_by, "rootCause" in b ? text(b.rootCause, 300) : bd.root_cause, "action" in b ? text(b.action, 300) : bd.action, cost, s, e2]);
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
router.post("/breakdowns/:id/parts", edit, async (req, res) => {
  try { await withTx(async (q: Q) => { if (!(await q("SELECT 1 FROM ax_breakdowns WHERE id = $1", [int(req.params.id)])).length) throw missing("Breakdown"); await addParts(q, int(req.params.id), [req.body]); }); res.status(201).json({ ok: true }); } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- services (by calendar days or by running hours)
type Svc = { id: number; machine: string; name: string; basis: string; every: number; last_done_at: string | null; created_at: string; note: string; active: boolean };
/** Each service with how much of its interval is used: days since it was last done, or running hours (from ax_runs, stops taken out) since then. */
async function serviceRows(machine = ""): Promise<any[]> {
  const rows: Svc[] = await query("SELECT * FROM ax_services WHERE active AND ($1::text = '' OR machine = $1) ORDER BY machine, name", [machine]);
  const hrs = rows.filter((r) => r.basis === "hours");
  const now = new Date(); let runs: any[] = [], stops: any[] = [];
  if (hrs.length) {
    const since = new Date(Math.min(...hrs.map((r) => new Date(r.last_done_at || r.created_at).getTime()))), ms = [...new Set(hrs.map((r) => r.machine))];
    [runs, stops] = await Promise.all([
      query("SELECT machine, started_at, ended_at FROM ax_runs WHERE machine = ANY($1::text[]) AND coalesce(ended_at, now()) > $2", [ms, since]),
      query("SELECT machine, started_at, ended_at FROM ax_stops WHERE machine = ANY($1::text[]) AND scope = 'machine' AND coalesce(ended_at, now()) > $2", [ms, since]),
    ]);
  }
  const span = (x: any) => ({ from: new Date(x.started_at), to: x.ended_at ? new Date(x.ended_at) : now });
  return rows.map((r) => {
    const since = new Date(r.last_done_at || r.created_at), every = Number(r.every);
    const used = r.basis === "hours" ? runningHours(runs.filter((x) => x.machine === r.machine).map(span), stops.filter((x) => x.machine === r.machine).map(span), since, now) : r2((now.getTime() - since.getTime()) / 86400000);
    const dueOn = r.basis === "days" ? saDay(new Date(since.getTime() + every * 86400000)) : null;
    return { id: r.id, machine: r.machine, name: r.name, basis: r.basis, every, lastDoneAt: r.last_done_at, note: r.note, used: r2(used), left: r2(every - used), dueOn, state: serviceState(used, every) };
  });
}
router.get("/services", view, async (req, res) => { try { res.json(await serviceRows(text(req.query.machine, 40))); } catch (e) { fail(res, e); } });
router.get("/services/due", view, async (_req, res) => { try { res.json((await serviceRows()).filter((s) => s.state !== "ok")); } catch (e) { fail(res, e); } });
router.get("/services/log", view, async (req, res) => {
  try { res.json(await query("SELECT id, service_id AS \"serviceId\", machine, name, done_at AS \"doneAt\", done_by AS \"doneBy\", hours_run AS \"hoursRun\", note FROM ax_service_log WHERE ($1::text = '' OR machine = $1) ORDER BY done_at DESC LIMIT 200", [text(req.query.machine, 40)])); } catch (e) { fail(res, e); }
});
const BASIS = ["days", "hours"];
router.post("/services", edit, async (req, res) => {
  try {
    const b = req.body || {}; const name = text(b.name, 80); if (!name) throw bad("Give the service a name, for example Grease and check.");
    const basis = text(b.basis, 6) || "days"; if (!BASIS.includes(basis)) throw bad("Count the service in days or running hours.");
    const every = num(b.every); if (!every || every <= 0 || every > 100000) throw bad("Enter how many " + basis + " between services.");
    const machines: string[] = Array.isArray(b.machines) ? b.machines.map((x: unknown) => text(x, 40)) : [text(b.machine, 40)];
    if (!machines.length || machines.length > 200 || machines.some((c) => !c)) throw bad("Choose at least one machine.");
    const last = ts(b.lastDoneAt, "The last done date");
    const ids = await withTx(async (q: Q) => { const out: number[] = []; for (const c of machines) { await mustMachine(c, q); out.push((await q("INSERT INTO ax_services (machine, name, basis, every, last_done_at, note) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [c, name, basis, every, last, text(b.note, 200)]))[0].id); } return out; });
    res.status(201).json({ ids });
  } catch (e) { fail(res, e); }
});
router.put("/services/:id", edit, async (req, res) => {
  try {
    const b = req.body || {}; const s = (await query("SELECT * FROM ax_services WHERE id = $1", [int(req.params.id)]))[0]; if (!s) throw missing("Service");
    const every = "every" in b ? num(b.every) : Number(s.every); if (!every || every <= 0 || every > 100000) throw bad("Enter how many between services.");
    const basis = "basis" in b ? text(b.basis, 6) : s.basis; if (!BASIS.includes(basis)) throw bad("Count the service in days or running hours.");
    await query("UPDATE ax_services SET name = coalesce(nullif($2,''), name), basis = $3, every = $4, note = $5, active = $6 WHERE id = $1", [s.id, text(b.name, 80), basis, every, "note" in b ? text(b.note, 200) : s.note, "active" in b ? bool(b.active) : s.active]);
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
// Done and signed: the person who did it signs with their name; the interval starts again from now.
router.post("/services/:id/done", floor, async (req, res) => {
  try {
    const b = req.body || {}; const who = text(b.by, 80) || text(b.operator, 80) || actor(req); if (!who) throw bad("Sign with the name of the person who did the service.");
    const at = ts(b.at, "The date done") || new Date(); if (at.getTime() > Date.now() + 5 * MIN) throw bad("The date done is in the future.");
    const s = (await serviceRows()).find((x) => x.id === int(req.params.id)); if (!s) throw missing("Service");
    await withTx(async (q: Q) => {
      await q("UPDATE ax_services SET last_done_at = $2 WHERE id = $1", [s.id, at]);
      await q("INSERT INTO ax_service_log (service_id, machine, name, done_at, done_by, hours_run, note) VALUES ($1,$2,$3,$4,$5,$6,$7)", [s.id, s.machine, s.name, at, who, s.basis === "hours" ? s.used : null, text(b.note, 200)]);
      await event("care", who, s.machine + " service done: " + s.name, {}, q);
    });
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- planned stops (blocks) the planner works around
router.get("/blocks", view, async (req, res) => {
  try {
    const from = ts(req.query.from, "From") || new Date(Date.now() - 86400000), to = ts(req.query.to, "To");
    res.json(await query("SELECT b.id, b.machine, b.starts_at AS \"startsAt\", b.ends_at AS \"endsAt\", b.kind, b.note, b.service_id AS \"serviceId\", m.dept FROM ax_blocks b JOIN ax_machines m ON m.code = b.machine WHERE b.ends_at > $1 AND ($2::timestamptz IS NULL OR b.starts_at < $2) AND ($3::text = '' OR b.machine = $3) ORDER BY b.starts_at", [from, to, text(req.query.machine, 40)]));
  } catch (e) { fail(res, e); }
});
router.post("/blocks", plan, async (req, res) => {
  try {
    const b = req.body || {}; const m = await mustMachine(b.machine); await assertDept(req, m.dept);
    const s = ts(b.startsAt, "The start"), e = ts(b.endsAt, "The end"); if (!s || !e) throw bad("Give the start and the end."); if (e <= s) throw bad("The end must be after the start.");
    if (e.getTime() - s.getTime() > 60 * 86400000) throw bad("A planned stop can be at most 60 days long.");
    const kind = ["service", "shutdown", "other"].includes(text(b.kind, 10)) ? text(b.kind, 10) : "service";
    const sid = b.serviceId ? int(b.serviceId) : null; if (sid && !(await query("SELECT 1 FROM ax_services WHERE id = $1", [sid])).length) throw missing("Service");
    const r = await withTx(async (q: Q) => {
      const id = (await q("INSERT INTO ax_blocks (machine, starts_at, ends_at, kind, note, service_id, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id", [m.code, s, e, kind, text(b.note, 200), sid, actor(req)]))[0].id;
      await event("care", actor(req), "Planned stop on " + m.code + ": " + (text(b.note, 200) || kind), {}, q); return id;
    });
    await recalcDept(m.dept);
    res.status(201).json({ id: r });
  } catch (e) { fail(res, e); }
});
router.delete("/blocks/:id", plan, async (req, res) => {
  try {
    const b = (await query("SELECT b.*, m.dept FROM ax_blocks b JOIN ax_machines m ON m.code = b.machine WHERE b.id = $1", [int(req.params.id)]))[0]; if (!b) throw missing("Planned stop"); await assertDept(req, b.dept);
    await query("DELETE FROM ax_blocks WHERE id = $1", [b.id]); await recalcDept(b.dept);
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- spares
const SP_SQL = "SELECT id, code, name, grp, on_hand AS \"onHand\", min_qty AS \"minQty\", unit_cost AS \"unitCost\", location, active, (min_qty > 0 AND on_hand < min_qty) AS low FROM ax_spares";
router.get("/spares", view, async (_req, res) => { try { res.json(await query(SP_SQL + " WHERE active ORDER BY low DESC, name")); } catch (e) { fail(res, e); } });
const spareIn = (b: any, d: any = {}) => {
  const n = (k: string, dflt: number | null) => { if (!(k in b)) return dflt; const v = b[k]; if (v === null || v === "") return null; const x = num(v); if (x === null || x < 0 || x > 1e9) throw bad("Enter " + k + " as a number, zero or more."); return x; };
  return { name: "name" in b ? text(b.name, 80) : d.name, grp: "grp" in b ? text(b.grp, 12) : d.grp || "", onHand: n("onHand", d.on_hand ?? 0), minQty: n("minQty", d.min_qty ?? 0), unitCost: n("unitCost", d.unit_cost ?? null), location: "location" in b ? text(b.location, 60) : d.location || "" };
};
router.post("/spares", edit, async (req, res) => {
  try {
    const b = req.body || {}; const code = text(b.code, 30), v = spareIn(b); if (!code || !v.name) throw bad("A spare part needs a code and a name.");
    if ((await query("SELECT 1 FROM ax_spares WHERE code = $1", [code])).length) throw bad("There is already a spare with code " + code + ".");
    res.status(201).json({ id: (await query("INSERT INTO ax_spares (code, name, grp, on_hand, min_qty, unit_cost, location) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id", [code, v.name, v.grp, v.onHand ?? 0, v.minQty ?? 0, v.unitCost, v.location]))[0].id });
  } catch (e) { fail(res, e); }
});
router.put("/spares/:id", edit, async (req, res) => {
  try {
    const d = (await query("SELECT * FROM ax_spares WHERE id = $1", [int(req.params.id)]))[0]; if (!d) throw missing("Spare part"); const v = spareIn(req.body || {}, d); if (!v.name) throw bad("A spare part needs a name.");
    await query("UPDATE ax_spares SET name=$2, grp=$3, on_hand=$4, min_qty=$5, unit_cost=$6, location=$7, active=$8, updated_at=now() WHERE id=$1", [d.id, v.name, v.grp, v.onHand ?? 0, v.minQty ?? 0, v.unitCost, v.location, req.body && "active" in req.body ? bool(req.body.active) : d.active]);
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
// Stock in (positive) or out (negative) without a breakdown: a delivery, a count correction.
router.post("/spares/:id/adjust", edit, async (req, res) => {
  try {
    const delta = num(req.body && req.body.delta); if (delta === null || delta === 0 || Math.abs(delta) > 1e6) throw bad("Enter how many to add (or a minus number to take off).");
    const r = await withTx(async (q: Q) => { const s = (await q("SELECT * FROM ax_spares WHERE id = $1 FOR UPDATE", [int(req.params.id)]))[0]; if (!s) throw missing("Spare part"); if (Number(s.on_hand) + delta < 0) throw bad("Only " + Number(s.on_hand) + " of " + s.name + " on hand."); await q("UPDATE ax_spares SET on_hand = on_hand + $2, updated_at = now() WHERE id = $1", [s.id, delta]); await event("care", actor(req), s.name + (delta > 0 ? " +" : " ") + delta + (req.body.note ? " (" + text(req.body.note, 80) + ")" : ""), {}, q); return Number(s.on_hand) + delta; });
    res.json({ onHand: r });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- machine history, repeat offenders, downtime, summary
router.get("/machines/:code/history", view, async (req, res) => {
  try {
    const m = await mustMachine(req.params.code); const days = Math.min(730, int(req.query.days, 180));
    const now = new Date(), from = new Date(Date.now() - days * 86400000);
    const [bds, svcs, log, blocks, stops, runRows, stopRows] = await Promise.all([
      query(BD_SQL + " WHERE b.machine = $1 ORDER BY b.started_at DESC LIMIT 100", [m.code]), serviceRows(m.code),
      query("SELECT id, name, done_at AS \"doneAt\", done_by AS \"doneBy\", hours_run AS \"hoursRun\", note FROM ax_service_log WHERE machine = $1 ORDER BY done_at DESC LIMIT 50", [m.code]),
      query("SELECT id, starts_at AS \"startsAt\", ends_at AS \"endsAt\", kind, note FROM ax_blocks WHERE machine = $1 AND ends_at > now() ORDER BY starts_at", [m.code]),
      query("SELECT s.reason, coalesce(r.planned, false) AS planned, round(sum(extract(epoch FROM (coalesce(s.ended_at, now()) - s.started_at)) / 60))::int AS minutes, count(*)::int AS n FROM ax_stops s LEFT JOIN ax_reasons r ON r.id = s.reason_id WHERE s.machine = $1 AND s.started_at > $2 GROUP BY 1, 2 ORDER BY 3 DESC", [m.code, from]),
      query("SELECT started_at, ended_at FROM ax_runs WHERE machine = $1 AND coalesce(ended_at, now()) > $2", [m.code, from]),
      query("SELECT started_at, ended_at FROM ax_stops WHERE machine = $1 AND scope = 'machine' AND coalesce(ended_at, now()) > $2", [m.code, from]),
    ]);
    const span = (x: any) => ({ from: new Date(x.started_at), to: x.ended_at ? new Date(x.ended_at) : now });
    const runH = runningHours(runRows.map(span), stopRows.map(span), from, now);
    const inWin = bds.filter((b: any) => new Date(b.startedAt) >= from);
    res.json({ machine: { code: m.code, name: m.name, dept: m.dept, grp: m.grp, status: m.status, make: m.make }, days, breakdowns: bds, services: svcs, serviceLog: log, blocks, stopsByReason: stops,
      runningHours: runH, breakdownCount: inWin.length, downMinutes: inWin.reduce((a: number, b: any) => a + b.minutes, 0), mtbfHours: inWin.length ? r1(runH / inWin.length) : null, cost: r2(inWin.reduce((a: number, b: any) => a + b.partsCost + Number(b.cost || 0), 0)) });
  } catch (e) { fail(res, e); }
});

// Machines and failure modes that keep coming back.
router.get("/repeat", view, async (req, res) => {
  try {
    const days = Math.min(730, int(req.query.days, 90)), min = Math.max(2, int(req.query.min, 2)); const since = new Date(Date.now() - days * 86400000);
    const [machines, modes, types] = await Promise.all([
      query("SELECT machine, dept, count(*)::int AS count, round(sum(extract(epoch FROM (coalesce(ended_at, now()) - started_at)) / 60))::int AS minutes, max(started_at) AS \"lastAt\", mode() WITHIN GROUP (ORDER BY failure_mode) AS \"topMode\" FROM ax_breakdowns WHERE started_at >= $1 GROUP BY machine, dept HAVING count(*) >= $2 ORDER BY count(*) DESC, 4 DESC", [since, min]),
      query("SELECT machine, failure_mode AS \"failureMode\", count(*)::int AS count, max(started_at) AS \"lastAt\" FROM ax_breakdowns WHERE started_at >= $1 GROUP BY machine, failure_mode HAVING count(*) >= $2 ORDER BY count(*) DESC, 1", [since, min]),
      query("SELECT m.grp, b.failure_mode AS \"failureMode\", count(*)::int AS count, count(DISTINCT b.machine)::int AS machines FROM ax_breakdowns b JOIN ax_machines m ON m.code = b.machine WHERE b.started_at >= $1 GROUP BY m.grp, b.failure_mode HAVING count(*) >= $2 ORDER BY count(*) DESC", [since, min]),
    ]);
    res.json({ days, min, machines, modes, types });
  } catch (e) { fail(res, e); }
});

// Planned against unplanned downtime, from the stops the tablets record (clock minutes, as the stop timer shows).
router.get("/downtime", view, async (req, res) => {
  try {
    const to = ts(req.query.to, "To") || new Date(), from = ts(req.query.from, "From") || new Date(to.getTime() - 30 * 86400000), dept = text(req.query.dept, 30);
    if (from >= to) throw bad("The start must be before the end.");
    const rates = ratesOf(await loadCtx()); // a machine that is not ticked for the rate has minutes and no rand
    const rows = await query(`SELECT s.machine, s.reason, s.dept, coalesce(r.planned, false) AS planned, count(*)::int AS n,
        round(sum(extract(epoch FROM (least(coalesce(s.ended_at, now()), $2::timestamptz) - greatest(s.started_at, $1::timestamptz))) / 60))::int AS minutes
      FROM ax_stops s LEFT JOIN ax_reasons r ON r.id = s.reason_id
      WHERE s.started_at < $2 AND coalesce(s.ended_at, now()) > $1 AND ($3::text = '' OR s.dept = $3) GROUP BY 1, 2, 3, 4 ORDER BY 6 DESC`, [from, to, dept]);
    const sum = (f: (r: any) => boolean) => rows.filter(f).reduce((a: number, r: any) => a + r.minutes, 0);
    const bd = await query("SELECT count(*)::int AS n, coalesce(round(sum(extract(epoch FROM (coalesce(ended_at, now()) - started_at)) / 60)),0)::int AS minutes FROM ax_breakdowns WHERE started_at < $2 AND coalesce(ended_at, now()) > $1 AND ($3::text = '' OR dept = $3)", [from, to, dept]);
    const planned = sum((r) => r.planned), unplanned = sum((r) => !r.planned);
    const cost = (f: (r: any) => boolean) => Math.round(rows.filter(f).reduce((a: number, r: any) => a + r.minutes * (rates.machine(r.machine) || 0), 0));
    const by = new Map<string, any>();
    for (const r of rows) { const k = r.reason + "|" + r.dept + "|" + r.planned; const g = by.get(k) || { reason: r.reason, dept: r.dept, planned: r.planned, n: 0, minutes: 0, cost: 0 }; g.n += r.n; g.minutes += r.minutes; g.cost += r.minutes * (rates.machine(r.machine) || 0); by.set(k, g); }
    res.json({ from, to, plannedMin: planned, unplannedMin: unplanned, plannedPct: planned + unplanned ? Math.round((planned / (planned + unplanned)) * 100) : 0, plannedCost: cost((r) => r.planned), unplannedCost: cost((r) => !r.planned), breakdowns: bd[0], byReason: [...by.values()].sort((a, b) => b.minutes - a.minutes).map((g) => ({ ...g, cost: Math.round(g.cost) })) });
  } catch (e) { fail(res, e); }
});

// Asset care at a glance (last N days): how much is planned against broken, repair and response times, the faults that cost most, the machines that repeat and the spares.
// shortcut: time between failures uses the hours the machines actually ran (from the run records); upgrade to calendar machine hours if Antex wants it against shifts.
router.get("/overview", view, async (req, res) => {
  try {
    const days = Math.min(365, Math.max(7, int(req.query.days, 90))); const since = new Date(Date.now() - days * 86400000);
    const [bd, svc, ran, resp, mach, faults, rep, spares] = await Promise.all([
      query("SELECT count(*)::int AS n, coalesce(sum(extract(epoch FROM (coalesce(ended_at, now()) - started_at)) / 3600), 0)::float AS hours, coalesce(avg(extract(epoch FROM (ended_at - started_at)) / 60) FILTER (WHERE ended_at IS NOT NULL), 0)::float AS mttr, coalesce(sum(cost), 0)::float AS cost FROM ax_breakdowns WHERE started_at >= $1", [since]),
      query("SELECT count(*)::int AS n FROM ax_service_log WHERE done_at >= $1", [since]),
      query("SELECT coalesce(sum(extract(epoch FROM (coalesce(ended_at, now()) - started_at)) / 3600), 0)::float AS hours FROM ax_runs WHERE started_at >= $1", [since]),
      query("SELECT count(*)::int AS n, coalesce(avg(extract(epoch FROM (ack_at - raised_at)) / 60), 0)::float AS minutes FROM ax_calls WHERE kind = $2 AND raised_at >= $1 AND ack_at IS NOT NULL", [since, "maintenance"]),
      query("SELECT count(*)::int AS n FROM ax_machines WHERE active AND kind = $1", ["production"]),
      query("SELECT m.grp, b.failure_mode AS \"failureMode\", count(*)::int AS times, round(sum(extract(epoch FROM (coalesce(b.ended_at, now()) - b.started_at)) / 60))::int AS minutes FROM ax_breakdowns b JOIN ax_machines m ON m.code = b.machine WHERE b.started_at >= $1 AND b.failure_mode <> $2 GROUP BY m.grp, b.failure_mode ORDER BY 4 DESC LIMIT 10", [since, ""]),
      query("SELECT machine, count(*)::int AS count, round(sum(extract(epoch FROM (coalesce(ended_at, now()) - started_at)) / 60))::int AS minutes FROM ax_breakdowns WHERE started_at >= $1 GROUP BY machine HAVING count(*) >= 2 ORDER BY 2 DESC, 3 DESC LIMIT 8", [since]),
      query(SP_SQL + " WHERE active ORDER BY low DESC, name LIMIT 12"),
    ]);
    const n = bd[0].n;
    res.json({ days, breakdowns: n, hoursDown: r1(bd[0].hours), mttrMin: Math.round(bd[0].mttr), cost: Math.round(bd[0].cost), servicesDone: svc[0].n, plannedPerBreakdown: n ? r1(svc[0].n / n) : null, mtbfHours: n ? Math.round(ran[0].hours / n) : null, responseMin: resp[0].n ? Math.round(resp[0].minutes) : null, responseCalls: resp[0].n, machines: mach[0].n, faults, repeat: rep, spares });
  } catch (e) { fail(res, e); }
});

router.get("/summary", view, async (_req, res) => {
  try {
    const [bd, sp, svc] = await Promise.all([query("SELECT count(*)::int AS n FROM ax_breakdowns WHERE ended_at IS NULL"), query("SELECT count(*)::int AS n FROM ax_spares WHERE active AND min_qty > 0 AND on_hand < min_qty"), serviceRows()]);
    res.json({ openBreakdowns: bd[0].n, lowSpares: sp[0].n, servicesOverdue: svc.filter((s) => s.state === "overdue").length, servicesSoon: svc.filter((s) => s.state === "soon").length });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- who runs which machines on a shift
const SHIFTS = ["day", "night"];
router.get("/assignments", view, async (req, res) => {
  try {
    const day = isDay(req.query.day) ? String(req.query.day) : saDay(new Date()), shift = text(req.query.shift, 8) || "day";
    res.json({ day, shift, rows: await query("SELECT a.machine, a.operator, p.name FROM ax_assignments a LEFT JOIN ax_people p ON p.clock = a.operator WHERE a.day = $1 AND a.shift = $2 ORDER BY a.operator, a.machine", [day, shift]) });
  } catch (e) { fail(res, e); }
});
// Give a machine to an operator for the shift, or clear it (operator blank). One operator, several machines; one operator per machine.
router.put("/assignments", plan, async (req, res) => {
  try {
    const b = req.body || {}; if (!isDay(b.day)) throw bad("Choose the date."); const shift = text(b.shift, 8) || "day"; if (!SHIFTS.includes(shift)) throw bad("Choose day or night shift.");
    const m = await mustMachine(b.machine); await assertDept(req, m.dept); const op = text(b.operator, 12);
    if (!op) { await query("DELETE FROM ax_assignments WHERE day = $1 AND shift = $2 AND machine = $3", [b.day, shift, m.code]); res.json({ ok: true }); return; }
    if (!(await query("SELECT 1 FROM ax_people WHERE clock = $1 AND active", [op])).length) throw bad("That clock number is not on the list.");
    await query("INSERT INTO ax_assignments (day, shift, machine, operator, by) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (day, shift, machine) DO UPDATE SET operator = EXCLUDED.operator, by = EXCLUDED.by", [b.day, shift, m.code, op, actor(req)]);
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
// Copy a shift's assignments from another day (yesterday's list is usually today's list).
router.post("/assignments/copy", plan, async (req, res) => {
  try {
    const b = req.body || {}; if (!isDay(b.from) || !isDay(b.to)) throw bad("Choose the dates."); const shift = text(b.shift, 8) || "day"; if (!SHIFTS.includes(shift)) throw bad("Choose day or night shift.");
    // a supervisor copies their own department's machines only
    const r = await query("INSERT INTO ax_assignments (day, shift, machine, operator, by) SELECT $2::date, shift, machine, operator, $4 FROM ax_assignments WHERE day = $1 AND shift = $3 AND (cardinality($5::text[]) = 0 OR machine IN (SELECT code FROM ax_machines WHERE dept = ANY($5::text[]))) ON CONFLICT (day, shift, machine) DO NOTHING RETURNING id", [b.from, b.to, shift, actor(req), await scopeOf(req)]);
    res.json({ copied: r.length });
  } catch (e) { fail(res, e); }
});

export default router;
