import { raiseCall, closeCallsByRef } from "../calls/lib";
import { registerCare } from "./care";
import { Router, type IRouter } from "express";
import { query, getPool, withTx } from "../lib/pg";
import { requirePerm, requireAdmin } from "../lib/authorization";
import { audit } from "../lib/audit";
import { nextDocNo } from "../lib/docNumbers";
import { newId } from "../ref/store";
import { applyDowntimeToLosses } from "../robot/downtime";
import { text, num, fail, bad, missing, isDay, saToday } from "../purchasing/util";

// Maintenance: the machines (one row each, with an asset number), breakdowns reported from the line and closed by the mechanic (the minutes flow into lost time as
// "Machine breakdown"), the preventive service schedule, moves between lines, and the downtime dashboard. Mounted at /api/maintenance.
const router: IRouter = Router();
const view = requirePerm("maintenance.view");
const edit = requirePerm("maintenance.edit");
const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
const actor = (req: any) => text(req.body && req.body.by, 80) || "Demo user";
const LOST_REASON = "Machine breakdown";
const STATUSES = ["in_service", "in_repair", "spare", "disposed"];

async function lineNames(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  try { const ref = (await query("SELECT data FROM ref_data WHERE key = 'lines'"))[0]; for (const l of (ref && Array.isArray(ref.data) ? ref.data : [])) if (l && l.id) out[l.id] = l.omLineName || l.name || l.id; } catch { /* no lines yet */ }
  return out;
}
async function typeNames(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  try { const ref = (await query("SELECT data FROM ref_data WHERE key = 'machineTypes'"))[0]; for (const t of (ref && Array.isArray(ref.data) ? ref.data : [])) if (t && t.id) out[t.id] = t.name; } catch { /* no types yet */ }
  return out;
}
const daysBetween = (a: string, b: string) => Math.round((new Date(a + "T00:00:00Z").getTime() - new Date(b + "T00:00:00Z").getTime()) / 86400000);
const addDays = (d: string, n: number) => new Date(new Date(d + "T00:00:00Z").getTime() + n * 86400000).toISOString().slice(0, 10);

router.get("/lookups", view, async (_req, res) => {
  try {
    const ln = await lineNames(), tn = await typeNames();
    const reasons = (await query("SELECT id, code, name FROM reason_codes WHERE kind = 'downtime' AND active ORDER BY position, name"));
    res.json({ lines: Object.entries(ln).map(([id, name]) => ({ id, name })), machineTypes: Object.entries(tn).map(([id, name]) => ({ id, name })), reasons });
  } catch (e) { fail(res, e); }
});

// ---------------- machines ----------------
const MACHINE_SQL = `SELECT m.*, (SELECT count(*)::int FROM breakdowns b WHERE b.machine_id = m.id AND b.status = 'open') AS open_breakdowns,
  (SELECT count(*)::int FROM breakdowns b WHERE b.machine_id = m.id) AS breakdown_count, (SELECT to_char(max(s.done_at),'YYYY-MM-DD') FROM services s WHERE s.machine_id = m.id) AS last_service FROM machines m`;
const machineOut = (m: any, ln: Record<string, string>) => ({ id: m.id, assetNo: m.asset_no, machineTypeId: m.machine_type_id, typeName: m.type_name, serial: m.serial, lineId: m.line_id, lineName: m.line_id ? ln[m.line_id] || m.line_id : "", status: m.status, purchasedAt: m.purchased_at ? new Date(m.purchased_at).toISOString().slice(0, 10) : null, notes: m.notes, openBreakdowns: m.open_breakdowns, breakdowns: m.breakdown_count, lastService: m.last_service || null });

router.get("/machines", view, async (req, res) => {
  try {
    const ln = await lineNames();
    const where: string[] = []; const vals: unknown[] = [];
    if (text(req.query.lineId)) { vals.push(text(req.query.lineId, 40)); where.push("m.line_id = $" + vals.length); }
    if (text(req.query.status)) { vals.push(text(req.query.status, 20)); where.push("m.status = $" + vals.length); }
    if (text(req.query.typeId)) { vals.push(text(req.query.typeId, 60)); where.push("m.machine_type_id = $" + vals.length); }
    if (text(req.query.q)) { vals.push("%" + text(req.query.q, 60) + "%"); where.push("(m.asset_no ILIKE $" + vals.length + " OR m.serial ILIKE $" + vals.length + " OR m.type_name ILIKE $" + vals.length + ")"); }
    res.json((await query(MACHINE_SQL + (where.length ? " WHERE " + where.join(" AND ") : "") + " ORDER BY m.asset_no LIMIT 1000", vals)).map((m) => machineOut(m, ln)));
  } catch (e) { fail(res, e); }
});

router.get("/machines/:id", view, async (req, res) => {
  try {
    const m = (await query(MACHINE_SQL + " WHERE m.id = $1 OR m.asset_no = $1", [text(req.params.id, 60)]))[0];
    if (!m) throw missing("Machine");
    const ln = await lineNames();
    const bds = await query("SELECT b.*, c.name AS reason FROM breakdowns b LEFT JOIN reason_codes c ON c.id = b.reason_id WHERE b.machine_id = $1 ORDER BY b.id DESC LIMIT 50", [m.id]);
    const svc = await query("SELECT s.*, to_char(s.done_at,'YYYY-MM-DD') AS d, sc.name AS schedule FROM services s LEFT JOIN service_schedule sc ON sc.id = s.schedule_id WHERE s.machine_id = $1 ORDER BY s.id DESC LIMIT 50", [m.id]);
    const mv = await query("SELECT * FROM machine_moves WHERE machine_id = $1 ORDER BY id DESC LIMIT 50", [m.id]);
    res.json({ ...machineOut(m, ln), breakdownList: bds.map((b) => ({ id: Number(b.id), brNo: b.br_no, reason: b.reason || "", reportedAt: b.reported_at, fixedAt: b.fixed_at, minutesDown: b.minutes_down, mechanic: b.mechanic, comment: b.comment, status: b.status })), serviceList: svc.map((s) => ({ id: Number(s.id), doneAt: s.d, by: s.by_user, schedule: s.schedule || "", notes: s.notes, failedItems: (Array.isArray(s.checklist_result) ? s.checklist_result : []).filter((x: any) => x.ok === false).length })), moves: mv.map((x) => ({ from: ln[x.from_line_id] || x.from_line_id || "store", to: ln[x.to_line_id] || x.to_line_id || "store", at: x.at, by: x.by_user })) });
  } catch (e) { fail(res, e); }
});

async function makeMachine(b: any, by: string) {
  const tn = await typeNames();
  const typeId = text(b.machineTypeId, 60);
  if (!typeId || !tn[typeId]) throw bad("Choose the machine type.");
  const status = text(b.status, 20) || "in_service";
  if (!STATUSES.includes(status)) throw bad("Status must be one of " + STATUSES.join(", ") + ".");
  const lineId = text(b.lineId, 40);
  if (lineId && !(await lineNames())[lineId]) throw bad("Choose one of the production lines.");
  if (b.purchasedAt && !isDay(b.purchasedAt)) throw bad("The purchase date must be yyyy-mm-dd.");
  const serial = text(b.serial, 60);
  if (serial && (await query("SELECT 1 FROM machines WHERE lower(serial) = lower($1) AND machine_type_id = $2", [serial, typeId])).length) throw bad("A " + tn[typeId] + " with serial " + serial + " is already registered.");
  const asset = text(b.assetNo, 30) || (await nextDocNo("MC", 4));
  if ((await query("SELECT 1 FROM machines WHERE lower(asset_no) = lower($1)", [asset])).length) throw bad("The asset number " + asset + " is already used.");
  const id = newId();
  await query("INSERT INTO machines (id, asset_no, machine_type_id, type_name, serial, line_id, status, purchased_at, notes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)", [id, asset, typeId, tn[typeId], serial, lineId, status, b.purchasedAt || null, text(b.notes, 300)]);
  if (lineId) await query("INSERT INTO machine_moves (machine_id, from_line_id, to_line_id, by_user) VALUES ($1,'',$2,$3)", [id, lineId, by]);
  return id;
}

router.post("/machines", edit, async (req, res) => {
  try {
    const id = await makeMachine(req.body || {}, actor(req));
    await audit(req, "create", "machine", id);
    const m = (await query(MACHINE_SQL + " WHERE m.id = $1", [id]))[0];
    res.status(201).json(machineOut(m, await lineNames()));
  } catch (e) { fail(res, e); }
});

router.put("/machines/:id", edit, async (req, res) => {
  try {
    const m = (await query("SELECT * FROM machines WHERE id = $1", [text(req.params.id, 60)]))[0];
    if (!m) throw missing("Machine");
    const b = req.body || {};
    const status = b.status === undefined ? m.status : text(b.status, 20);
    if (!STATUSES.includes(status)) throw bad("Status must be one of " + STATUSES.join(", ") + ".");
    if (status !== "in_repair" && m.status === "in_repair" && (await query("SELECT 1 FROM breakdowns WHERE machine_id = $1 AND status = 'open'", [m.id])).length) throw bad("This machine has an open breakdown. Close it (with the mechanic's comment) instead.");
    if (b.purchasedAt && !isDay(b.purchasedAt)) throw bad("The purchase date must be yyyy-mm-dd.");
    await query("UPDATE machines SET status = $2, serial = $3, notes = $4, purchased_at = $5 WHERE id = $1", [m.id, status, b.serial === undefined ? m.serial : text(b.serial, 60), b.notes === undefined ? m.notes : text(b.notes, 300), b.purchasedAt === undefined ? m.purchased_at : b.purchasedAt || null]);
    await audit(req, "update", "machine", m.id, { status: m.status }, { status });
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

router.post("/machines/:id/move", edit, async (req, res) => {
  try {
    const m = (await query("SELECT * FROM machines WHERE id = $1", [text(req.params.id, 60)]))[0];
    if (!m) throw missing("Machine");
    const to = text(req.body && req.body.toLineId, 40);
    if (to && !(await lineNames())[to]) throw bad("Choose one of the production lines (or leave it blank to take the machine off the lines).");
    if (to === m.line_id) throw bad("The machine is already there.");
    if (m.status === "disposed") throw bad("A disposed machine cannot be moved.");
    await withTx(async (q) => {
      await q("INSERT INTO machine_moves (machine_id, from_line_id, to_line_id, by_user) VALUES ($1,$2,$3,$4)", [m.id, m.line_id, to, actor(req)]);
      await q("UPDATE machines SET line_id = $2, status = CASE WHEN status = 'spare' AND $2 <> '' THEN 'in_service' WHEN $2 = '' AND status = 'in_service' THEN 'spare' ELSE status END WHERE id = $1", [m.id, to]);
    });
    await audit(req, "move", "machine", m.id, { line: m.line_id }, { line: to });
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// One-off: machines from the machine register's counts (owned and in repair by type), for types that have no machine yet. Safe to run again.
export async function backfillMachinesFromRegister(): Promise<number> {
  if (!process.env.DATABASE_URL) return 0;
  let n = 0;
  try {
    const reg = (await query("SELECT data FROM ref_data WHERE key = 'machineRegister'"))[0];
    const rows: any[] = reg && Array.isArray(reg.data) ? reg.data : [];
    const tn = await typeNames();
    for (const r of rows) {
      const typeId = String(r.id || "");
      if (!tn[typeId] || !(Number(r.owned) > 0)) continue;
      if ((await query("SELECT 1 FROM machines WHERE machine_type_id = $1 LIMIT 1", [typeId])).length) continue;
      for (let i = 0; i < Number(r.owned); i++) { await makeMachine({ machineTypeId: typeId, status: i < Number(r.repair || 0) ? "in_repair" : "in_service", notes: "From the machine register" }, "System"); n++; }
    }
  } catch (e: any) { console.error("[maintenance] register backfill:", e.message); }
  return n;
}
router.post("/machines/import-register", requireAdmin, async (_req, res) => { try { res.json({ created: await backfillMachinesFromRegister() }); } catch (e) { fail(res, e); } });

// ---------------- breakdowns ----------------
const BD_SQL = "SELECT b.*, c.name AS reason, m.asset_no, m.type_name FROM breakdowns b LEFT JOIN reason_codes c ON c.id = b.reason_id LEFT JOIN machines m ON m.id = b.machine_id";
const bdOut = (b: any, ln: Record<string, string>) => {
  const open = b.status === "open";
  const live = open ? Math.max(1, Math.round((Date.now() - new Date(b.reported_at).getTime()) / 60000)) : null;
  return { id: Number(b.id), brNo: b.br_no, machineId: b.machine_id, assetNo: b.asset_no, typeName: b.type_name, lineId: b.line_id, lineName: ln[b.line_id] || b.line_id, operator: b.operator, reasonId: b.reason_id, reason: b.reason || "", reportedAt: b.reported_at, mechanic: b.mechanic, comment: b.comment, fixedAt: b.fixed_at, minutesDown: open ? live : b.minutes_down, status: b.status, signature: b.signature };
};

router.get("/breakdowns", view, async (req, res) => {
  try {
    const ln = await lineNames();
    const where: string[] = []; const vals: unknown[] = [];
    if (text(req.query.status)) { vals.push(text(req.query.status, 10)); where.push("b.status = $" + vals.length); }
    if (text(req.query.lineId)) { vals.push(text(req.query.lineId, 40)); where.push("b.line_id = $" + vals.length); }
    res.json((await query(BD_SQL + (where.length ? " WHERE " + where.join(" AND ") : "") + " ORDER BY (b.status = 'open') DESC, b.id DESC LIMIT 500", vals)).map((b) => bdOut(b, ln)));
  } catch (e) { fail(res, e); }
});

// The operator raises it from the line tablet: the machine, what is wrong, who is affected. The line's lost time starts counting at once.
router.post("/breakdowns", edit, async (req, res) => {
  try {
    const b = req.body || {};
    const m = (await query("SELECT * FROM machines WHERE id = $1 OR asset_no = $1", [text(b.machineId, 60)]))[0];
    if (!m) throw bad("Choose the machine.");
    if (m.status === "disposed") throw bad("That machine is disposed.");
    const reason = (await query("SELECT id, code FROM reason_codes WHERE id = $1 AND kind = 'downtime' AND active", [text(b.reasonId, 40)]))[0];
    if (!reason) throw bad("Choose what is wrong.");
    if (reason.code === "OTHER" && !text(b.comment, 300)) throw bad("\"Other\" needs a comment saying what is wrong.");
    const operators = b.operatorsAffected === undefined || b.operatorsAffected === "" ? 1 : Number(b.operatorsAffected);
    if (!Number.isInteger(operators) || operators < 1 || operators > 200) throw bad("Operators affected must be a whole number, 1 or more.");
    const lineId = m.line_id || text(b.lineId, 40);
    if (!lineId) throw bad("This machine is not on a line. Move it to one first, or say which line.");
    // Captured from a paper report afterwards: the time it was reported can be in the past (not the future, not more than 90 days ago).
    const reported = b.reportedAt ? new Date(b.reportedAt) : new Date();
    if (isNaN(reported.getTime())) throw bad("The time reported is not a date and time.");
    if (reported.getTime() > Date.now() + 60000) throw bad("The time reported is in the future.");
    if (reported.getTime() < Date.now() - 90 * 86400000) throw bad("The time reported is more than 90 days ago.");
    const day = new Date(reported.getTime() + 2 * 3600 * 1000).toISOString().slice(0, 10);
    const no = await nextDocNo("BR");
    const id = await withTx(async (q) => {
      // A lock on this machine for the length of the transaction, so a double tap cannot pass the open check twice.
      await q("SELECT pg_advisory_xact_lock(hashtext($1))", ["breakdown-open:" + m.id]);
      if ((await q("SELECT 1 FROM breakdowns WHERE machine_id = $1 AND status = 'open'", [m.id])).length) throw bad(m.asset_no + " already has an open breakdown.");
      const dt = await q("INSERT INTO robot_downtime (day, line_id, station_id, reason, started_at, operators_affected, note, by_user) VALUES ($1,$2,'',$3,$4,$5,$6,$7) RETURNING id", [day, lineId, LOST_REASON, reported.toISOString(), operators, "Breakdown " + no + " " + m.asset_no, actor(req)]);
      const ins = await q("INSERT INTO breakdowns (br_no, machine_id, line_id, operator, reason_id, comment, downtime_id, reported_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id", [no, m.id, lineId, text(b.operator, 80), reason.id, text(b.comment, 500), dt[0].id, reported.toISOString()]);
      await q("UPDATE robot_downtime SET breakdown_id = $2 WHERE id = $1", [dt[0].id, ins[0].id]);
      await q("UPDATE machines SET status = 'in_repair' WHERE id = $1", [m.id]);
      return Number(ins[0].id);
    });
    // The operator comes from the operators list when the screen sends one (the free-text name is only a fallback).
    if (text(b.operatorId, 40)) {
      const ops = (await query("SELECT data FROM ref_data WHERE key = 'operators'"))[0]; const op = ops && Array.isArray(ops.data) ? ops.data.find((o: any) => String(o.id) === text(b.operatorId, 40)) : null;
      await query("UPDATE breakdowns SET operator_id = $2, operator = CASE WHEN $3 <> '' THEN $3 ELSE operator END WHERE id = $1", [id, text(b.operatorId, 40), op ? String(op.name) : ""]);
    }
    await audit(req, "create", "breakdown", id);
    // The mechanic sees it in the calls inbox; closing the breakdown closes the call.
    await raiseCall({ type: "machine_down", lineId, machineId: m.id, note: m.asset_no + " (" + m.type_name + "): " + (reason.code === "OTHER" ? text(b.comment, 200) : text(b.comment, 200) || "Machine broke down"), link: "/maintenance/breakdowns", by: text(b.operator, 80), chainRef: "breakdown:" + id });
    const row = (await query(BD_SQL + " WHERE b.id = $1", [id]))[0];
    res.status(201).json(bdOut(row, await lineNames()));
  } catch (e) { fail(res, e); }
});

// The mechanic closes it: who fixed it, the comment, the signature (the name typed on the tablet). The minutes down are worked out and go into the line's
// lost time as "Machine breakdown" (End of shift is filled in, unreviewed, as for any stoppage captured at the line).
router.post("/breakdowns/:id/close", edit, async (req, res) => {
  try {
    const id = Number(req.params.id), b = req.body || {};
    const bd = (await query("SELECT * FROM breakdowns WHERE id = $1", [id]))[0];
    if (!bd) throw missing("Breakdown");
    if (bd.status !== "open") throw bad("This breakdown is already closed.");
    const mechanic = text(b.mechanic, 80), comment = text(b.comment, 500), signature = text(b.signature, 80);
    if (!mechanic) throw bad("Enter the mechanic's name.");
    if (!comment) throw bad("Enter what was done (the mechanic's comment).");
    if (!signature) throw bad("The mechanic must sign (type their name).");
    const fixed = b.fixedAt ? new Date(b.fixedAt) : new Date();
    if (isNaN(fixed.getTime()) || fixed.getTime() < new Date(bd.reported_at).getTime() - 1000) throw bad("The time fixed cannot be before the breakdown was reported.");
    if (fixed.getTime() > Date.now() + 60000) throw bad("The time fixed is in the future.");
    const minutes = Math.max(1, Math.round((fixed.getTime() - new Date(bd.reported_at).getTime()) / 60000));
    await withTx(async (q) => {
      await q("UPDATE breakdowns SET status = 'closed', mechanic = $2, comment = CASE WHEN comment = '' THEN $3 ELSE comment || E'\\nMechanic: ' || $3 END, signature = $4, fixed_at = $5, minutes_down = $6 WHERE id = $1", [id, mechanic, comment, signature, fixed.toISOString(), minutes]);
      await q("UPDATE machines SET status = 'in_service' WHERE id = $1 AND status = 'in_repair'", [bd.machine_id]);
      if (bd.downtime_id) await q("UPDATE robot_downtime SET ended_at = $2, minutes = $3 WHERE id = $1 AND ended_at IS NULL", [bd.downtime_id, fixed.toISOString(), minutes]);
    });
    if (bd.downtime_id) {
      const dt = (await query("SELECT day, line_id FROM robot_downtime WHERE id = $1", [bd.downtime_id]))[0];
      if (dt) await applyDowntimeToLosses(getPool(), dt.day, dt.line_id, [LOST_REASON]);
    }
    if (text(b.failureModeId, 40)) {
      const fm = (await query("SELECT id FROM failure_modes WHERE id = $1", [text(b.failureModeId, 40)]))[0];
      if (!fm) throw bad("That failure mode does not exist.");
      await query("UPDATE breakdowns SET failure_mode_id = $2 WHERE id = $1", [id, fm.id]);
    }
    await audit(req, "close", "breakdown", id, null, { minutes });
    await closeCallsByRef("breakdown:" + id, text(req.body && req.body.mechanic, 80) || "Mechanic", "Fixed in " + minutes + " minutes" + (text(req.body && req.body.comment, 200) ? ": " + text(req.body.comment, 200) : ""));
    res.json({ ok: true, minutesDown: minutes });
  } catch (e) { fail(res, e); }
});

// ---------------- preventive service ----------------
router.get("/schedules", view, async (_req, res) => {
  try {
    const tn = await typeNames();
    const rows = await query("SELECT s.*, m.asset_no FROM service_schedule s LEFT JOIN machines m ON m.id = s.machine_id ORDER BY s.name, s.id");
    res.json(rows.map((s) => ({ id: Number(s.id), name: s.name, machineTypeId: s.machine_type_id, typeName: tn[s.machine_type_id] || "", machineId: s.machine_id, assetNo: s.asset_no || "", intervalDays: s.interval_days, checklist: Array.isArray(s.checklist) ? s.checklist : [], active: s.active })));
  } catch (e) { fail(res, e); }
});
router.post("/schedules", edit, async (req, res) => {
  try {
    const b = req.body || {};
    const name = text(b.name, 120);
    if (!name) throw bad("Give the service a name.");
    const days = Number(b.intervalDays);
    if (!Number.isInteger(days) || days < 1 || days > 3650) throw bad("The interval must be a whole number of days, 1 to 3650.");
    const typeId = text(b.machineTypeId, 60), machineId = text(b.machineId, 60);
    if (!typeId && !machineId) throw bad("Choose a machine type or one machine.");
    if (typeId && !(await typeNames())[typeId]) throw bad("Unknown machine type.");
    if (machineId && !(await query("SELECT 1 FROM machines WHERE id = $1", [machineId])).length) throw bad("Unknown machine.");
    const checklist = (Array.isArray(b.checklist) ? b.checklist : String(b.checklist || "").split("\n")).map((x: unknown) => text(x, 120)).filter(Boolean).slice(0, 40);
    const ins = await query("INSERT INTO service_schedule (name, machine_type_id, machine_id, interval_days, checklist, interval_hours) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [name, typeId, machineId, days, JSON.stringify(checklist), num(b.intervalHours) && Number(b.intervalHours) > 0 ? Math.round(Number(b.intervalHours)) : null]);
    await audit(req, "create", "service_schedule", ins[0].id);
    res.status(201).json({ id: Number(ins[0].id) });
  } catch (e) { fail(res, e); }
});
router.delete("/schedules/:id", edit, async (req, res) => {
  try { const r = await query("UPDATE service_schedule SET active = FALSE WHERE id = $1 AND active RETURNING id", [Number(req.params.id)]); if (!r.length) throw missing("Schedule"); res.json({ ok: true }); } catch (e) { fail(res, e); }
});

// Every machine against every schedule that applies to it: when it was last done, when it is next due, how late. days = how far ahead to look.
router.get("/services/due", view, async (req, res) => {
  try {
    const days = Math.max(0, Math.min(365, Number(req.query.days ?? 7)));
    const today = saToday(), horizon = addDays(today, days);
    const ln = await lineNames();
    const rows = await query(`SELECT s.id AS schedule_id, s.name, s.interval_days, s.interval_hours, s.checklist, m.id AS machine_id, m.asset_no, m.type_name, m.line_id, m.status,
        (SELECT to_char(max(v.done_at),'YYYY-MM-DD') FROM services v WHERE v.machine_id = m.id AND v.schedule_id = s.id) AS last_done,
        to_char(COALESCE(m.purchased_at, m.created_at::date), 'YYYY-MM-DD') AS base,
        (SELECT COALESCE(sum(d.minutes_worked),0)/60 FROM robot_dash_daily d WHERE d.line_id = m.line_id AND m.line_id <> '' AND d.day >= to_char(COALESCE((SELECT max(v.done_at) FROM services v WHERE v.machine_id = m.id AND v.schedule_id = s.id), COALESCE(m.purchased_at, m.created_at::date)),'YYYY-MM-DD')) AS run_hours
      FROM service_schedule s JOIN machines m ON (s.machine_id = m.id OR (s.machine_id = '' AND s.machine_type_id = m.machine_type_id))
      WHERE s.active AND m.status IN ('in_service','in_repair','spare')`);
    const out = rows.map((r) => { const last = r.last_done || r.base; const byHours = r.interval_hours && Number(r.run_hours) >= Number(r.interval_hours); const next = byHours ? today : addDays(last, r.interval_days); return { intervalHours: r.interval_hours, runningHours: Math.round(Number(r.run_hours || 0)), dueByHours: !!byHours, scheduleId: Number(r.schedule_id), service: r.name, intervalDays: r.interval_days, machineId: r.machine_id, assetNo: r.asset_no, typeName: r.type_name, lineName: ln[r.line_id] || r.line_id || "not on a line", lastDone: r.last_done, nextDue: next, daysOverdue: Math.max(0, daysBetween(today, next)), daysLeft: daysBetween(next, today), checklist: Array.isArray(r.checklist) ? r.checklist : [] }; })
      .filter((r) => r.nextDue <= horizon).sort((a, b) => a.nextDue.localeCompare(b.nextDue));
    res.json({ today, days, overdue: out.filter((r) => r.daysOverdue > 0).length, rows: out });
  } catch (e) { fail(res, e); }
});

router.post("/services", edit, async (req, res) => {
  try {
    const b = req.body || {};
    const m = (await query("SELECT * FROM machines WHERE id = $1 OR asset_no = $1", [text(b.machineId, 60)]))[0];
    if (!m) throw bad("Choose the machine.");
    let sched: any = null;
    if (b.scheduleId !== undefined && b.scheduleId !== null && b.scheduleId !== "") {
      sched = (await query("SELECT * FROM service_schedule WHERE id = $1", [Number(b.scheduleId)]))[0];
      if (!sched) throw bad("Unknown service schedule.");
      if (sched.machine_id ? sched.machine_id !== m.id : sched.machine_type_id !== m.machine_type_id) throw bad("That service does not apply to this machine.");
    }
    const done = b.doneAt || saToday();
    if (!isDay(done)) throw bad("The date done must be yyyy-mm-dd.");
    if (done > saToday()) throw bad("The date done is in the future.");
    const result = (Array.isArray(b.checklistResult) ? b.checklistResult : []).map((x: any) => ({ item: text(x && x.item, 120), ok: !(x && x.ok === false) }));
    const failed = result.filter((x: any) => !x.ok).length;
    if (failed && !text(b.notes, 300)) throw bad("Say what was found for the " + failed + " item(s) that failed.");
    const ins = await query("INSERT INTO services (machine_id, schedule_id, done_at, by_user, checklist_result, notes) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [m.id, sched ? sched.id : null, done, actor(req), JSON.stringify(result), text(b.notes, 300)]);
    await audit(req, "create", "service", ins[0].id);
    res.status(201).json({ id: Number(ins[0].id), nextDue: sched ? addDays(done, sched.interval_days) : null, failedItems: failed });
  } catch (e) { fail(res, e); }
});

// ---------------- downtime dashboard ----------------
router.get("/dashboard", view, async (req, res) => {
  try {
    const from = text(req.query.from, 10) || addDays(saToday(), -30), to = text(req.query.to, 10) || saToday();
    const rate = num(req.query.minuteRate) ?? 0;
    const ln = await lineNames();
    const rows = await query(`SELECT b.id, b.machine_id, b.line_id, b.status, b.minutes_down, b.reported_at, m.asset_no, m.type_name, c.name AS reason, COALESCE(d.operators_affected, 1) AS ops
      FROM breakdowns b LEFT JOIN machines m ON m.id = b.machine_id LEFT JOIN reason_codes c ON c.id = b.reason_id LEFT JOIN robot_downtime d ON d.id = b.downtime_id
      WHERE (b.reported_at AT TIME ZONE 'Africa/Johannesburg')::date >= $1::date AND (b.reported_at AT TIME ZONE 'Africa/Johannesburg')::date <= $2::date`, [from, to]);
    const closed = rows.filter((r) => r.status === "closed");
    const minutes = closed.reduce((a, r) => a + Number(r.minutes_down), 0);
    const opMinutes = closed.reduce((a, r) => a + Number(r.minutes_down) * Number(r.ops), 0);
    const group = (key: (r: any) => string) => { const m = new Map<string, { count: number; minutes: number }>(); for (const r of closed) { const k = key(r); const x = m.get(k) || { count: 0, minutes: 0 }; x.count++; x.minutes += Number(r.minutes_down); m.set(k, x); } return Array.from(m.entries()).map(([name, v]) => ({ name, count: v.count, minutes: v.minutes, mttr: r1(v.minutes / v.count) })).sort((a, b) => b.minutes - a.minutes); };
    const denom = Number((await query("SELECT COALESCE(SUM(present_minutes),0) AS p FROM robot_dash_daily WHERE line_id <> '_factory' AND day >= $1 AND day <= $2", [from, to]))[0].p);
    const repeats = new Map<string, number>(); for (const r of rows) { const k = r.asset_no + " · " + (r.reason || ""); repeats.set(k, (repeats.get(k) || 0) + 1); }
    const inRepair = await query("SELECT type_name, count(*)::int AS n FROM machines WHERE status = 'in_repair' GROUP BY type_name ORDER BY n DESC");
    const totals = (await query("SELECT status, count(*)::int AS n FROM machines GROUP BY status")).reduce((m: Record<string, number>, r) => { m[r.status] = r.n; return m; }, {});
    res.json({
      period: { from, to }, breakdowns: rows.length, closed: closed.length, open: rows.length - closed.length, minutesDown: minutes, mttrMinutes: closed.length ? r1(minutes / closed.length) : null,
      operatorMinutesLost: opMinutes, downtimeCost: rate ? r2(opMinutes * rate) : null, minuteRate: rate || null, downtimePctOfAvailable: denom ? r2((opMinutes / denom) * 100) : null, availableOperatorMinutes: denom,
      byLine: group((r) => ln[r.line_id] || r.line_id || "No line"), byMachine: group((r) => r.asset_no + " (" + r.type_name + ")").slice(0, 15), byType: group((r) => r.type_name || "Unknown"), byReason: group((r) => r.reason || "Unknown"),
      repeatFaults: Array.from(repeats.entries()).filter(([, n]) => n >= 2).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
      inRepairNow: inRepair.map((r) => ({ typeName: r.type_name, count: r.n })), machines: { total: (Object.values(totals) as number[]).reduce((a: number, n: number) => a + n, 0), ...totals },
    });
  } catch (e) { fail(res, e); }
});

registerCare(router);
export default router;
