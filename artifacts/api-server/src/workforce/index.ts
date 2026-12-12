import { Router, type IRouter } from "express";
import { query, getPool } from "../lib/pg";
import { requirePerm, requireAdmin } from "../lib/authorization";
import { audit } from "../lib/audit";
import { getSettings } from "../appSettings";
import { updateRef } from "../ref/store";
import { text, num, fail, bad, missing, saToday, isDay } from "../purchasing/util";

// The people side of the factory beyond the roll call. Mounted at /api/workforce.
//   critical skills   every operation with fewer than two capable people, the ones open jobs need first
//   training plan     the skills the next four weeks of work need, against who has them; accepted suggestions become plan items, and finishing one raises the level in the skills matrix
//   induction         a checklist per new starter with review dates up to the end of probation
//   minutes           every minute of paid time as producing, outside the line's control, absent, on leave, in training or unaccounted
//   bonus             an optional calculator by line and week, off unless switched on in Settings
const router: IRouter = Router();
const view = requirePerm("mgmt.view");
const edit = requirePerm("calls.work");
const capableLevel = async () => Number((await getSettings())["people.capableLevel"]) || 3; // from this level up on the skills matrix a person can run the operation on their own (Settings, Business rules, People)
const by = (req: any) => text(req.body && req.body.by, 80) || "Demo user";

type Op = { id: string; name: string; machineTypeId: string };
async function base() {
  const refv = async (key: string) => { const r = (await query("SELECT data FROM ref_data WHERE key = $1", [key]))[0]; return r ? r.data : null; };
  const [ops, operators, skills, types] = await Promise.all([refv("operations"), refv("operators"), refv("skills"), refv("machineTypes")]);
  const levels: Record<string, Record<string, number>> = (skills && skills.levels) || {};
  const active = (Array.isArray(operators) ? operators : []).filter((o: any) => o && o.active !== false);
  const tname: Record<string, string> = Object.fromEntries((Array.isArray(types) ? types : []).map((t: any) => [t.id, t.name]));
  const operations: Op[] = (Array.isArray(ops) ? ops : []).map((o: any) => ({ id: String(o.id), name: o.name, machineTypeId: o.machineTypeId || "" }));
  return { operations, active, levels, tname };
}
async function demand(horizonDays: number | null) {
  const cut = horizonDays === null ? "" : " AND o.delivery_date <= '" + new Date(Date.now() + horizonDays * 864e5).toISOString().slice(0, 10) + "'";
  const rows = await query("SELECT so.operation_id, count(DISTINCT o.id)::int AS jobs, COALESCE(sum(o.ordered_quantity),0)::int AS units FROM orders o JOIN job_facts f ON f.order_id = o.id AND f.open JOIN style_operations so ON so.style_id = o.style_id WHERE COALESCE(so.operation_id,'') <> ''" + cut + " GROUP BY 1");
  return new Map(rows.map((r: any) => [r.operation_id, { jobs: r.jobs, units: r.units }]));
}

// ---------------------------------------------------------------- critical skills
router.get("/critical-skills", view, async (_req, res) => {
  try {
    const b = await base(); const dem = await demand(null); const CAPABLE = await capableLevel();
    const rows = b.operations.map((o) => {
      const capable = b.active.filter((p: any) => Number((b.levels[p.id] || {})[o.id] || 0) >= CAPABLE);
      const learning = b.active.filter((p: any) => { const l = Number((b.levels[p.id] || {})[o.id] || 0); return l > 0 && l < CAPABLE; });
      const d = dem.get(o.id) || { jobs: 0, units: 0 };
      return { operationId: o.id, name: o.name, machineTypeId: o.machineTypeId, machineType: b.tname[o.machineTypeId] || "", capable: capable.length, learning: learning.length, people: capable.slice(0, 4).map((p: any) => p.name), openJobs: d.jobs, openUnits: d.units, risk: capable.length === 0 ? "none" : capable.length === 1 ? "one" : "ok" };
    }).sort((a, b2) => a.capable - b2.capable || b2.openJobs - a.openJobs || a.name.localeCompare(b2.name));
    const thin = rows.filter((r) => r.capable < 2);
    res.json({ capableFrom: CAPABLE, operations: rows.length, atRisk: thin.length, none: rows.filter((r) => r.capable === 0).length, withOpenWork: thin.filter((r) => r.openJobs > 0).length, rows: rows.slice(0, 400) });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- training plan
router.get("/training", view, async (_req, res) => {
  try {
    const CAPABLE = await capableLevel(); const horizon = Number((await getSettings())["people.trainingHorizonDays"]) || 28; const b = await base(); const dem = await demand(horizon);
    const plan = await query("SELECT * FROM training_plans WHERE status = 'open' ORDER BY due = '', due, id");
    const planned = new Set(plan.map((p: any) => p.operation_id)); const planKey = new Set(plan.map((p: any) => p.operator_id + "|" + p.operation_id));
    const suggestions: any[] = [];
    for (const o of b.operations) {
      const d = dem.get(o.id); if (!d) continue;
      const capable = b.active.filter((p: any) => Number((b.levels[p.id] || {})[o.id] || 0) >= CAPABLE).length;
      if (capable >= 2) continue;
      const cands: any[] = [];
      for (const p of b.active) {
        const lv = Number((b.levels[p.id] || {})[o.id] || 0); if (lv >= CAPABLE) continue;
        const sameMachine = o.machineTypeId && b.operations.some((x) => x.machineTypeId === o.machineTypeId && x.id !== o.id && Number((b.levels[p.id] || {})[x.id] || 0) >= CAPABLE);
        if (lv > 0) cands.push({ id: p.id, name: p.name, current: lv, why: "Already learning it at level " + lv, score: 10 + lv });
        else if (sameMachine) cands.push({ id: p.id, name: p.name, current: 0, why: "Runs this machine already", score: 5 });
      }
      cands.sort((a, c) => c.score - a.score || a.name.localeCompare(c.name));
      suggestions.push({ operationId: o.id, name: o.name, machineType: b.tname[o.machineTypeId] || "", capable, openJobs: d.jobs, openUnits: d.units, planned: planned.has(o.id), candidates: cands.slice(0, 3).map(({ score, ...c }) => ({ ...c, onPlan: planKey.has(c.id + "|" + o.id) })) });
    }
    suggestions.sort((a, c) => a.capable - c.capable || c.openJobs - a.openJobs);
    const opName = Object.fromEntries(b.operations.map((o) => [o.id, o.name])); const pName = Object.fromEntries(b.active.map((p: any) => [p.id, p.name]));
    const done = await query("SELECT * FROM training_plans WHERE status = 'done' ORDER BY done_at DESC LIMIT 20");
    const row = (p: any) => ({ id: Number(p.id), operatorId: p.operator_id, operator: pName[p.operator_id] || p.operator_id, operationId: p.operation_id, operation: opName[p.operation_id] || p.operation_id, fromLevel: p.from_level, targetLevel: p.target_level, due: p.due, status: p.status, source: p.source, note: p.note, overdue: !!p.due && p.due < saToday() && p.status === "open", newLevel: p.new_level, doneAt: p.done_at });
    res.json({ horizonDays: horizon, suggestions: suggestions.slice(0, 60), plan: plan.map(row), done: done.map(row) });
  } catch (e) { fail(res, e); }
});
router.post("/training", edit, async (req, res) => {
  try {
    const b = req.body || {}; const bs = await base();
    const op = text(b.operatorId, 60), oper = text(b.operationId, 60);
    if (!bs.active.some((p: any) => p.id === op)) throw bad("Choose the operator."); if (!bs.operations.some((o) => o.id === oper)) throw bad("Choose the operation.");
    const CAPABLE = await capableLevel(); const target = Math.round(Number(b.targetLevel) || CAPABLE); if (target < 1 || target > 4) throw bad("The target level is 1 to 4.");
    const due = text(b.due, 10); if (due && !isDay(due)) throw bad("The due date must be a date.");
    const dup = await query("SELECT 1 FROM training_plans WHERE operator_id = $1 AND operation_id = $2 AND status = 'open'", [op, oper]); if (dup.length) throw bad("That person already has this on their plan.");
    const r = await query("INSERT INTO training_plans (operator_id, operation_id, from_level, target_level, due, source, note, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id", [op, oper, Number((bs.levels[op] || {})[oper] || 0), target, due || new Date(Date.now() + 28 * 864e5).toISOString().slice(0, 10), b.source === "gap" ? "gap" : "manual", text(b.note, 200), by(req)]);
    await audit(req, "create", "training_plans", String(r[0].id)); res.status(201).json({ id: Number(r[0].id) });
  } catch (e) { fail(res, e); }
});
router.post("/training/:id/done", edit, async (req, res) => {
  try {
    const id = Number(req.params.id); const t = (await query("SELECT * FROM training_plans WHERE id = $1", [id]))[0]; if (!t) throw missing("Plan item"); if (t.status !== "open") throw bad("That item is already closed.");
    const level = Math.round(Number(req.body && req.body.newLevel)); if (!(level >= 1 && level <= 4)) throw bad("Enter the level reached, 1 to 4.");
    // The skills matrix is read, the one cell raised and the matrix saved under a row lock, so a supervisor ticking another cell at the same moment is not lost.
    await updateRef<any>(getPool(), "skills", { levels: {}, updated: {} }, (cur) => {
      const doc = cur && typeof cur === "object" ? cur : { levels: {}, updated: {} };
      doc.levels = doc.levels || {};
      const lv = doc.levels[t.operator_id] || (doc.levels[t.operator_id] = {});
      if (level <= Number(lv[t.operation_id] || 0)) return undefined;
      lv[t.operation_id] = level; doc.updated = { ...(doc.updated || {}), [t.operator_id]: saToday() };
      return doc;
    });
    await query("UPDATE training_plans SET status = 'done', done_at = now(), new_level = $2 WHERE id = $1", [id, level]);
    await audit(req, "update", "training_plans", String(id), null, { newLevel: level }); res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
router.post("/training/:id/cancel", edit, async (req, res) => { try { const r = await query("UPDATE training_plans SET status = 'cancelled' WHERE id = $1 AND status = 'open' RETURNING 1", [Number(req.params.id)]); if (!r.length) throw missing("Plan item"); res.json({ ok: true }); } catch (e) { fail(res, e); } });

// ---------------------------------------------------------------- induction and probation
const addDays = (d: string, n: number) => new Date(new Date(d + "T00:00:00Z").getTime() + n * 864e5).toISOString().slice(0, 10);
async function ensureInduction(operators: any[]) {
  const win = Number((await getSettings())["people.inductionWindowDays"]) || 120;
  const recent = operators.filter((o) => o.startDate && o.startDate >= addDays(saToday(), -win));
  // One statement for every recent starter (it used to be one per person).
  if (recent.length) await query("INSERT INTO induction_items (operator_id, template_id, label, due_day) SELECT o.id, t.id, t.label, to_char(o.start::date + t.day_offset, 'YYYY-MM-DD') FROM unnest($1::text[], $2::text[]) AS o(id, start) CROSS JOIN induction_template t WHERE t.active ON CONFLICT DO NOTHING", [recent.map((o) => String(o.id)), recent.map((o) => String(o.startDate))]);
}
router.get("/induction", view, async (_req, res) => {
  try {
    const b = await base(); await ensureInduction(b.active); const today = saToday();
    const items = await query("SELECT * FROM induction_items ORDER BY operator_id, due_day, template_id");
    const by2 = new Map<string, any[]>(); for (const i of items) by2.set(i.operator_id, [...(by2.get(i.operator_id) || []), i]);
    const people = b.active.filter((p: any) => by2.has(p.id)).map((p: any) => {
      const list = by2.get(p.id)!; const open = list.filter((i) => !i.done_at); const overdue = open.filter((i) => i.due_day < today);
      const next = open[0];
      return { operatorId: p.id, name: p.name, startDate: p.startDate, day: Math.round((new Date(today).getTime() - new Date(p.startDate).getTime()) / 864e5), probationEnds: addDays(p.startDate, 90), total: list.length, done: list.length - open.length, overdue: overdue.length, nextDue: next ? next.due_day : "",
        items: list.map((i) => ({ templateId: i.template_id, label: i.label, due: i.due_day, done: !!i.done_at, doneBy: i.done_by, doneAt: i.done_at, late: !i.done_at && i.due_day < today })) };
    }).sort((a, c) => c.overdue - a.overdue || (a.nextDue || "9").localeCompare(c.nextDue || "9"));
    res.json({ people, newStarters: people.length, overdueItems: people.reduce((a, p) => a + p.overdue, 0), template: await query("SELECT id, label, day_offset AS \"dayOffset\", position, active FROM induction_template ORDER BY position, id") });
  } catch (e) { fail(res, e); }
});
router.post("/induction/:op/:tid/tick", edit, async (req, res) => {
  try {
    const undo = req.body && req.body.undo === true;
    const r = await query(undo ? "UPDATE induction_items SET done_at = NULL, done_by = '' WHERE operator_id = $1 AND template_id = $2 RETURNING 1" : "UPDATE induction_items SET done_at = now(), done_by = $3, note = $4 WHERE operator_id = $1 AND template_id = $2 RETURNING 1", undo ? [text(req.params.op, 60), Number(req.params.tid)] : [text(req.params.op, 60), Number(req.params.tid), by(req), text(req.body && req.body.note, 200)]);
    if (!r.length) throw missing("Checklist item"); res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
router.put("/induction/template", requireAdmin, async (req, res) => {
  try {
    const list = Array.isArray(req.body && req.body.items) ? req.body.items : null; if (!list || !list.length) throw bad("Send the checklist items.");
    await query("UPDATE induction_template SET active = FALSE");
    let pos = 1; for (const it of list) { const label = text(it.label, 120); if (!label) continue; const off = Math.max(0, Math.min(365, Math.round(Number(it.dayOffset) || 0)));
      if (it.id) await query("UPDATE induction_template SET label = $2, day_offset = $3, position = $4, active = TRUE WHERE id = $1", [Number(it.id), label, off, pos++]); else await query("INSERT INTO induction_template (label, day_offset, position) VALUES ($1,$2,$3)", [label, off, pos++]); }
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- where the minutes went
const monday = (d: string) => { const t = new Date(d + "T00:00:00Z"); const k = (t.getUTCDay() + 6) % 7; return new Date(t.getTime() - k * 864e5).toISOString().slice(0, 10); };
router.get("/minutes", view, async (req, res) => {
  try {
    const to = isDay(req.query.to) ? String(req.query.to) : saToday(), from = isDay(req.query.from) ? String(req.query.from) : addDays(to, -27);
    const dash = await query("SELECT day, line_id, rostered, absent, on_leave, present_minutes, off_standard_minutes, shift_minutes, earned_minutes FROM robot_dash_daily WHERE day BETWEEN $1 AND $2 AND total > 0", [from, to]);
    const tr = await query("SELECT day, line_id, status, count(*)::int AS n FROM robot_attendance WHERE status IN ('training','absent','leave') AND day BETWEEN $1 AND $2 GROUP BY 1,2,3", [from, to]);
    const lines = await query("SELECT data FROM ref_data WHERE key = 'lines'"); const lname: Record<string, string> = Object.fromEntries((Array.isArray(lines[0] && lines[0].data) ? lines[0].data : []).map((l: any) => [l.id, l.name]));
    type Row = { lineId: string; name: string; paid: number; producing: number; outside: number; absent: number; leave: number; training: number; unaccounted: number };
    const acc = new Map<string, Row>(); const get = (id: string): Row => { let r = acc.get(id); if (!r) { r = { lineId: id, name: id ? lname[id] || id : "Not on a line", paid: 0, producing: 0, outside: 0, absent: 0, leave: 0, training: 0, unaccounted: 0 }; acc.set(id, r); } return r; };
    const shiftOf = new Map<string, number>(); for (const d of dash) shiftOf.set(d.day, Math.max(shiftOf.get(d.day) || 0, Number(d.shift_minutes) || 0));
    const attBy = new Map<string, number>(tr.map((t: any) => [t.day + "|" + t.line_id + "|" + t.status, Number(t.n)])); const trainByKey = new Map<string, number>();
    for (const d of dash) {
      const r = get(d.line_id); const shift = Number(d.shift_minutes) || shiftOf.get(d.day) || 480;
      const absent = Number(d.absent) * shift, leave = Number(d.on_leave) * shift; const paid = Math.max(Number(d.rostered) * shift, Number(d.present_minutes) + absent + leave); const training = (attBy.get(d.day + "|" + d.line_id + "|training") || 0) * shift; for (const st of ["training", "absent", "leave"]) attBy.delete(d.day + "|" + d.line_id + "|" + st);
      const atWork = Math.max(0, paid - absent - leave - training); const outside = Math.min(Number(d.off_standard_minutes) || 0, atWork); const producing = Math.max(0, Math.min(Number(d.earned_minutes) || 0, atWork - outside));
      r.paid += paid; r.absent += absent; r.leave += leave; r.training += training; r.outside += outside; r.producing += producing; r.unaccounted += atWork - outside - producing;
    }
    // People marked absent, on leave or in training who are not placed on a line that day are added as paid time on the "Not on a line" row.
    for (const [k, n] of attBy) { const [day, line, status] = k.split("|"); if (line) continue; const r = get(""); const shift = shiftOf.get(day) || 480; r.paid += n * shift; (r as any)[status === "absent" ? "absent" : status === "leave" ? "leave" : "training"] += n * shift; }
    const rows = [...acc.values()].map((r) => ({ ...r, ...Object.fromEntries(["paid", "producing", "outside", "absent", "leave", "training", "unaccounted"].map((k) => [k, Math.round((r as any)[k])])) } as Row)).sort((a, b2) => b2.paid - a.paid);
    const tot = rows.reduce((t, r) => { for (const k of ["paid", "producing", "outside", "absent", "leave", "training", "unaccounted"] as const) t[k] += r[k]; return t; }, { paid: 0, producing: 0, outside: 0, absent: 0, leave: 0, training: 0, unaccounted: 0 });
    res.json({ from, to, total: tot, rows, note: "Producing is the standard minutes earned. Outside the line's control is lost time for reasons the line cannot fix. Unaccounted is the rest of the time people were at work: slower than standard, waiting, or time nobody recorded." });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- team bonus (off unless switched on)
router.get("/bonus", view, async (req, res) => {
  try {
    const s = await getSettings(); const week = monday(isDay(req.query.week) ? String(req.query.week) : saToday());
    if (s["bonus.enabled"] !== "on") { res.json({ enabled: false, week, message: "The team bonus calculator is off. Switch it on in Settings, Business rules, People." }); return; }
    const end = addDays(week, 6);
    const rows = await query("SELECT line_id, sum(earned_minutes) AS earned, sum(present_minutes) AS present, sum(off_standard_minutes) AS off, sum(operators)/NULLIF(count(*),0) AS avg_ops, count(*)::int AS days FROM robot_dash_daily WHERE day BETWEEN $1 AND $2 AND total > 0 GROUP BY 1", [week, end]);
    const lines = await query("SELECT data FROM ref_data WHERE key = 'lines'"); const lname: Record<string, string> = Object.fromEntries((Array.isArray(lines[0] && lines[0].data) ? lines[0].data : []).map((l: any) => [l.id, l.name]));
    const base2 = Number(s["bonus.basePct"]), per = Number(s["bonus.randPerPoint"]), cap = Number(s["bonus.capRand"]);
    const out = rows.map((r: any) => { const denom = Number(r.present) - Number(r.off); const eff = denom > 0 ? (Number(r.earned) / denom) * 100 : 0; const pts = Math.max(0, eff - base2); let each = pts * per; if (cap > 0) each = Math.min(each, cap); const ops = Math.round(Number(r.avg_ops) || 0);
      return { lineId: r.line_id, line: lname[r.line_id] || r.line_id, days: r.days, efficiencyPct: Math.round(eff * 10) / 10, pointsAbove: Math.round(pts * 10) / 10, operators: ops, perOperator: Math.round(each * 100) / 100, total: Math.round(each * ops * 100) / 100, capped: cap > 0 && pts * per > cap }; }).sort((a, b2) => b2.efficiencyPct - a.efficiencyPct);
    res.json({ enabled: true, week, to: end, rule: { startsAbovePct: base2, randPerPoint: per, capRand: cap }, rows: out, total: Math.round(out.reduce((a, r) => a + r.total, 0)), note: "A calculation only. Nothing is paid or exported from here." });
  } catch (e) { fail(res, e); }
});

export default router;
