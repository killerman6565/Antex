import type { IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { audit } from "../lib/audit";
import { newId } from "../ref/store";
import { postTxn } from "../stock/ledger";
import { nextDocNo } from "../lib/docNumbers";
import { raiseCall } from "../calls/lib";
import { text, num, fail, bad, missing, saToday } from "../purchasing/util";

// Asset care (round R10): failure modes and the ranked list from the breakdown data, repeat offenders, parts used on a breakdown (cost to the machine), the operator's start-of-shift check,
// spares with a critical flag, the budget against actual, and the figures a maintenance manager asks for (planned against breakdown hours, time between failures, time to repair, response time).
// Mounted inside the maintenance router, so every path is under /api/maintenance.
export function registerCare(router: IRouter) {
  const view = requirePerm("maintenance.view");
  const edit = requirePerm("maintenance.edit");
  const typeNames = async (): Promise<Record<string, string>> => { const r = (await query("SELECT data FROM ref_data WHERE key = 'machineTypes'"))[0]; return Object.fromEntries((r && Array.isArray(r.data) ? r.data : []).map((t: any) => [t.id, t.name])); };

  // ---- failure modes
  router.get("/failure-modes", view, async (req, res) => {
    try {
      const t = text(req.query.typeId, 60); const tn = await typeNames();
      const rows = await query("SELECT f.*, (SELECT count(*)::int FROM breakdowns b WHERE b.failure_mode_id = f.id) AS n, (SELECT COALESCE(sum(b.minutes_down),0)::int FROM breakdowns b WHERE b.failure_mode_id = f.id) AS minutes FROM failure_modes f WHERE ($1 = '' OR f.machine_type_id = $1) ORDER BY f.machine_type_id, f.symptom", [t]);
      res.json(rows.map((f) => ({ id: f.id, machineTypeId: f.machine_type_id, machineTypeName: tn[f.machine_type_id] || f.machine_type_id, symptom: f.symptom, cause: f.cause, fix: f.fix, severity: f.severity, detectability: f.detectability, spareItemId: f.spare_item_id, active: f.active, breakdowns: f.n, minutesDown: f.minutes })));
    } catch (e) { fail(res, e); }
  });
  const modeBody = (b: any) => ({ symptom: text(b.symptom, 160), cause: text(b.cause, 240), fix: text(b.fix, 300), severity: Math.min(5, Math.max(1, Math.round(Number(b.severity)) || 3)), detectability: Math.min(5, Math.max(1, Math.round(Number(b.detectability)) || 3)), spareItemId: text(b.spareItemId, 40) });
  router.post("/failure-modes", edit, async (req, res) => {
    try {
      const b = req.body || {}; const m = modeBody(b); const typeId = text(b.machineTypeId, 60);
      if (!typeId || !(await typeNames())[typeId]) throw bad("Choose the machine type."); if (!m.symptom) throw bad("Say what the symptom is.");
      const id = newId();
      await query("INSERT INTO failure_modes (id, machine_type_id, symptom, cause, fix, severity, detectability, spare_item_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [id, typeId, m.symptom, m.cause, m.fix, m.severity, m.detectability, m.spareItemId]);
      await audit(req, "create", "failure_mode", id); res.status(201).json({ id });
    } catch (e) { fail(res, e); }
  });
  router.put("/failure-modes/:id", edit, async (req, res) => {
    try {
      const id = text(req.params.id, 40); const cur = (await query("SELECT * FROM failure_modes WHERE id = $1", [id]))[0]; if (!cur) throw missing("Failure mode");
      const b = req.body || {}; const m = modeBody({ ...cur, spareItemId: cur.spare_item_id, ...b });
      await query("UPDATE failure_modes SET symptom = $2, cause = $3, fix = $4, severity = $5, detectability = $6, spare_item_id = $7, active = $8 WHERE id = $1", [id, m.symptom || cur.symptom, m.cause, m.fix, m.severity, m.detectability, m.spareItemId, b.active === undefined ? cur.active : b.active === true]);
      await audit(req, "update", "failure_mode", id); res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });
  // Ranked by risk: how often it happens (from the breakdowns, not typed) x how long it stops the line x severity x how hard it is to see coming. Proposes a task or a spare.
  router.get("/failure-modes/ranked", view, async (req, res) => {
    try {
      const days = Math.min(730, Math.max(7, Number(req.query.days) || 180)); const tn = await typeNames();
      const rows = await query("SELECT f.*, count(b.id)::int AS n, COALESCE(sum(b.minutes_down),0)::int AS minutes, count(DISTINCT b.machine_id)::int AS machines FROM failure_modes f LEFT JOIN breakdowns b ON b.failure_mode_id = f.id AND b.reported_at >= now() - ($1::int || ' days')::interval WHERE f.active GROUP BY f.id", [days]);
      const unclassified = (await query("SELECT count(*)::int AS n FROM breakdowns WHERE status = 'closed' AND failure_mode_id = '' AND reported_at >= now() - ($1::int || ' days')::interval", [days]))[0].n;
      const ranked = rows.filter((f) => f.n > 0).map((f) => {
        const occurrence = f.n >= 10 ? 5 : f.n >= 6 ? 4 : f.n >= 3 ? 3 : f.n >= 2 ? 2 : 1;
        const rpn = occurrence * f.severity * f.detectability;
        const avg = f.n ? Math.round(f.minutes / f.n) : 0;
        const proposal = f.spare_item_id ? "Keep the spare in stock (it is linked)." : f.detectability >= 4 ? "Add a check or a planned replacement: this fault gives little warning." : f.n >= 3 ? "Add a preventive task for this machine type." : "Watch it.";
        return { id: f.id, machineTypeName: tn[f.machine_type_id] || f.machine_type_id, symptom: f.symptom, cause: f.cause, fix: f.fix, breakdowns: f.n, machines: f.machines, minutesDown: f.minutes, avgMinutes: avg, severity: f.severity, detectability: f.detectability, occurrence, rpn, proposal };
      }).sort((a, b) => b.rpn - a.rpn || b.minutesDown - a.minutesDown);
      res.json({ days, unclassified, rows: ranked });
    } catch (e) { fail(res, e); }
  });
  // The same machine, the same operator, the same failure mode.
  router.get("/repeat", view, async (req, res) => {
    try {
      const days = Math.min(365, Math.max(7, Number(req.query.days) || 90));
      const machines = await query("SELECT b.machine_id, m.asset_no, m.type_name, m.line_id, count(*)::int AS n, COALESCE(sum(b.minutes_down),0)::int AS minutes FROM breakdowns b JOIN machines m ON m.id = b.machine_id WHERE b.reported_at >= now() - ($1::int || ' days')::interval GROUP BY 1,2,3,4 HAVING count(*) >= 3 ORDER BY n DESC", [days]);
      const operators = await query("SELECT COALESCE(NULLIF(b.operator_id,''), b.operator) AS who, max(b.operator) AS name, count(*)::int AS n, count(DISTINCT b.machine_id)::int AS machines FROM breakdowns b WHERE b.reported_at >= now() - ($1::int || ' days')::interval AND (b.operator <> '' OR b.operator_id <> '') GROUP BY 1 HAVING count(*) >= 3 ORDER BY n DESC", [days]);
      const modes = await query("SELECT b.machine_id, m.asset_no, f.symptom, count(*)::int AS n FROM breakdowns b JOIN machines m ON m.id = b.machine_id JOIN failure_modes f ON f.id = b.failure_mode_id WHERE b.reported_at >= now() - ($1::int || ' days')::interval GROUP BY 1,2,3 HAVING count(*) >= 2 ORDER BY n DESC", [days]);
      res.json({ days, machines: machines.map((r) => ({ machineId: r.machine_id, assetNo: r.asset_no, typeName: r.type_name, lineId: r.line_id, breakdowns: r.n, minutesDown: r.minutes })), operators: operators.map((r) => ({ operator: r.name || r.who, breakdowns: r.n, machines: r.machines })), sameFault: modes.map((r) => ({ machineId: r.machine_id, assetNo: r.asset_no, symptom: r.symptom, times: r.n })) });
    } catch (e) { fail(res, e); }
  });

  // ---- parts used on a breakdown: they come off the one stock ledger and cost to the machine
  router.get("/breakdowns/:id/parts", view, async (req, res) => {
    try { res.json((await query("SELECT p.*, i.code, i.name FROM breakdown_parts p JOIN items i ON i.id = p.item_id WHERE p.breakdown_id = $1 ORDER BY p.id", [Number(req.params.id)])).map((p) => ({ id: Number(p.id), itemId: p.item_id, code: p.code, name: p.name, qty: Number(p.qty), unitCost: p.unit_cost === null ? null : Number(p.unit_cost), value: Number(p.value), by: p.by_user, at: p.at }))); } catch (e) { fail(res, e); }
  });
  router.post("/breakdowns/:id/parts", edit, async (req, res) => {
    try {
      const id = Number(req.params.id), b = req.body || {}; const bd = (await query("SELECT id, machine_id, br_no FROM breakdowns WHERE id = $1", [id]))[0]; if (!bd) throw missing("Breakdown");
      const item = (await query("SELECT id, code, name, std_cost, uom FROM items WHERE id = $1 AND active", [text(b.itemId, 40)]))[0]; if (!item) throw bad("Choose the part.");
      const qty = num(b.qty); if (qty === null || qty <= 0 || qty > 10000) throw bad("Quantity must be more than zero.");
      const cost = item.std_cost === null ? null : Number(item.std_cost);
      const by = text(b.by, 80) || "Mechanic";
      const out = await withTx(async (q) => {
        // The lots are locked first, so two mechanics logging the last part queue up; the balances are read after the lock so the second one sees what the first took.
        await q("SELECT id FROM material_lots WHERE item_id = $1 AND warehouse_id NOT IN ('QUAR','FG') ORDER BY id FOR UPDATE", [item.id]);
        // taken from the oldest lots first, like any issue from the trims store, so the lots and the ledger keep agreeing
        const lots = (await q("SELECT m.id, m.warehouse_id, m.location, m.uom, m.unit_cost, COALESCE((SELECT SUM(t.qty) FROM stock_txns t WHERE t.lot_id = m.id),0) AS balance FROM material_lots m WHERE m.item_id = $1 AND m.warehouse_id NOT IN ('QUAR','FG') ORDER BY m.id", [item.id])).filter((l: any) => Number(l.balance) > 0.0005);
        // Only the lots the loop draws from count as on hand (quarantine and finished goods do not).
        const onHand = lots.reduce((a: number, l: any) => a + Number(l.balance), 0);
        if (qty > onHand + 1e-9) throw bad("Only " + Math.round(onHand * 1000) / 1000 + " of " + item.name + " in stock.");
        let left = qty, txn = 0;
        for (const lot of lots) { if (left <= 0.0005) break; const take = Math.min(left, Number(lot.balance)); txn = await postTxn({ kind: "ISSUE", itemId: item.id, qty: -take, lotId: lot.id, warehouseId: lot.warehouse_id, location: lot.location, uom: lot.uom, unitCost: lot.unit_cost, docType: "breakdown", docId: String(id), note: "Part for " + bd.br_no, by }, q as any); left -= take; }
        // If the lots could not cover the whole quantity, roll everything back rather than charge a part that was not taken out of stock.
        if (left > 0.0005) throw bad("Only " + Math.round((qty - left) * 1000) / 1000 + " of " + item.name + " could be taken from stock. Nothing was recorded.");
        const r = await q("INSERT INTO breakdown_parts(breakdown_id, machine_id, item_id, qty, unit_cost, value, txn_id, by_user) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id", [id, bd.machine_id, item.id, qty, cost, Math.round(qty * (cost || 0) * 100) / 100, txn, by]);
        return Number(r[0].id);
      });
      await audit(req, "create", "breakdown_part", out); res.status(201).json({ id: out });
    } catch (e) { fail(res, e); }
  });
  // Spares: items kind 'spare' with a minimum, maximum and a critical flag. A critical spare under its minimum raises a call (the stock rule raises it for any item with a minimum).
  router.get("/spares", view, async (_req, res) => {
    try {
      const rows = await query("SELECT i.id, i.code, i.name, i.uom, i.std_cost, i.min_level, i.max_level, i.critical, i.active, COALESCE(s.q,0) AS on_hand FROM items i LEFT JOIN (SELECT item_id, SUM(qty) AS q FROM stock_txns GROUP BY item_id) s ON s.item_id = i.id WHERE i.kind = 'spare' ORDER BY i.critical DESC, i.name");
      res.json(rows.map((r) => ({ id: r.id, code: r.code, name: r.name, uom: r.uom, stdCost: r.std_cost === null ? null : Number(r.std_cost), min: Number(r.min_level), max: Number(r.max_level), critical: r.critical, active: r.active, onHand: Number(r.on_hand), below: Number(r.min_level) > 0 && Number(r.on_hand) < Number(r.min_level) })));
    } catch (e) { fail(res, e); }
  });
  router.post("/spares", edit, async (req, res) => {
    try {
      const b = req.body || {}; const code = text(b.code, 40).toUpperCase(), name = text(b.name, 120); if (!code || !name) throw bad("A spare needs a code and a name.");
      if ((await query("SELECT 1 FROM items WHERE lower(code) = lower($1)", [code])).length) throw bad("The code " + code + " is already used.");
      const id = newId();
      await query("INSERT INTO items (id, code, kind, name, uom, std_cost, min_level, max_level, critical) VALUES ($1,$2,'spare',$3,$4,$5,$6,$7,$8)", [id, code, name, text(b.uom, 10) || "each", num(b.stdCost), num(b.min) || 0, num(b.max) || 0, b.critical === true]);
      const open = num(b.openingQty);
      if (open && open > 0) {
        // A spare is held in the trims store like any trim: a lot with a label, and the ledger posting that belongs to it.
        const grv = await nextDocNo("GRV"); const barcode = (await nextDocNo("TL", 6)).replace("-", "");
        await withTx(async (q) => {
          const ins = await q("INSERT INTO material_lots (item_id, lot_no, qty, uom, warehouse_id, barcode, unit_cost, grv_id) VALUES ($1,$2,$3,$4,'TRIM',$5,$6,$7) RETURNING id", [id, grv, open, text(b.uom, 10) || "each", barcode, num(b.stdCost), grv]);
          await postTxn({ kind: "GRV_IN", itemId: id, qty: open, lotId: ins[0].id, warehouseId: "TRIM", uom: text(b.uom, 10) || "each", unitCost: num(b.stdCost), docType: "GRV", docId: grv, note: "Opening stock of a spare", by: text(b.by, 80) || "Maintenance" }, q as any);
        });
      }
      await audit(req, "create", "spare", id); res.status(201).json({ id });
    } catch (e) { fail(res, e); }
  });
  // Classify a breakdown afterwards (the failure mode and the operator), for a fault that was closed without them.
  router.put("/breakdowns/:id/classify", edit, async (req, res) => {
    try {
      const id = Number(req.params.id), b = req.body || {}; if (!(await query("SELECT 1 FROM breakdowns WHERE id = $1", [id])).length) throw missing("Breakdown");
      if (b.failureModeId !== undefined) { if (b.failureModeId && !(await query("SELECT 1 FROM failure_modes WHERE id = $1", [text(b.failureModeId, 40)])).length) throw bad("That failure mode does not exist."); await query("UPDATE breakdowns SET failure_mode_id = $2 WHERE id = $1", [id, text(b.failureModeId, 40)]); }
      if (b.operatorId !== undefined) { const ops = (await query("SELECT data FROM ref_data WHERE key = 'operators'"))[0]; const op = ops && Array.isArray(ops.data) ? ops.data.find((o: any) => String(o.id) === text(b.operatorId, 40)) : null; await query("UPDATE breakdowns SET operator_id = $2, operator = COALESCE($3, operator) WHERE id = $1", [id, text(b.operatorId, 40), op ? String(op.name) : null]); }
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });
  router.put("/spares/:id", edit, async (req, res) => {
    try {
      const b = req.body || {}; const id = text(req.params.id, 40); if (!(await query("SELECT 1 FROM items WHERE id = $1 AND kind = 'spare'", [id])).length) throw missing("Spare");
      await query("UPDATE items SET min_level = COALESCE($2, min_level), max_level = COALESCE($3, max_level), critical = COALESCE($4, critical) WHERE id = $1", [id, num(b.min), num(b.max), b.critical === undefined ? null : b.critical === true]);
      await audit(req, "update", "spare", id, null, b); res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });

  // ---- the operator's start-of-shift check
  router.get("/checks", view, async (req, res) => {
    try {
      const line = text(req.query.lineId, 40), day = text(req.query.date, 10) || saToday(); const tn = await typeNames();
      const types = await query("SELECT DISTINCT machine_type_id FROM machines WHERE line_id = $1 AND status = 'in_service'", [line]);
      const items = await query("SELECT * FROM machine_check_items WHERE active ORDER BY position, text");
      const done = await query("SELECT item_id, ok FROM machine_checks WHERE day = $1 AND line_id = $2", [day, line]);
      const doneMap = new Map(done.map((d: any) => [d.item_id, d.ok]));
      const out = types.map((t: any) => ({ machineTypeId: t.machine_type_id, machineTypeName: tn[t.machine_type_id] || t.machine_type_id, items: items.filter((i: any) => i.machine_type_id === t.machine_type_id || i.machine_type_id === "*").map((i: any) => ({ id: i.id, text: i.text, ok: doneMap.has(i.id) ? doneMap.get(i.id) : null })) }));
      res.json({ day, lineId: line, types: out, complete: out.length > 0 && out.every((t) => t.items.every((i: any) => i.ok !== null)) });
    } catch (e) { fail(res, e); }
  });
  router.post("/checks", requirePerm("production.enter"), async (req, res) => {
    try {
      const b = req.body || {}; const line = text(b.lineId, 40), day = text(b.date, 10) || saToday(); const by = text(b.by, 80) || "Operator";
      const results: { typeId: string; itemId: string; ok: boolean; note?: string }[] = Array.isArray(b.results) ? b.results : []; if (!line || !results.length) throw bad("Tick the check items.");
      let failed = 0;
      for (const r of results) {
        const item = (await query("SELECT id, text FROM machine_check_items WHERE id = $1", [text(r.itemId, 40)]))[0]; if (!item) continue;
        await query("DELETE FROM machine_checks WHERE day = $1 AND line_id = $2 AND item_id = $3", [day, line, item.id]);
        await query("INSERT INTO machine_checks (day, line_id, machine_type_id, item_id, ok, note, by_user) VALUES ($1,$2,$3,$4,$5,$6,$7)", [day, line, text(r.typeId, 60), item.id, r.ok === true, text(r.note, 200), by]);
        if (r.ok !== true) { failed++; await raiseCall({ type: "machine_check_failed", lineId: line, note: item.text + (text(r.note, 200) ? ": " + text(r.note, 200) : ""), link: "/maintenance/breakdowns", by, ruleKey: "check:" + line + ":" + item.id + ":" + day, source: "person" }); }
      }
      res.json({ ok: true, failed });
    } catch (e) { fail(res, e); }
  });
  router.get("/check-items", view, async (_req, res) => { try { res.json((await query("SELECT * FROM machine_check_items ORDER BY machine_type_id, position")).map((i) => ({ id: i.id, machineTypeId: i.machine_type_id, text: i.text, position: i.position, active: i.active }))); } catch (e) { fail(res, e); } });
  router.post("/check-items", edit, async (req, res) => {
    try { const b = req.body || {}; const t = text(b.text, 160); if (!t) throw bad("Say what to check."); const id = newId(); await query("INSERT INTO machine_check_items (id, machine_type_id, text, position) VALUES ($1,$2,$3,COALESCE((SELECT max(position)+1 FROM machine_check_items WHERE machine_type_id = $2),0))", [id, text(b.machineTypeId, 60) || "*", t]); res.status(201).json({ id }); } catch (e) { fail(res, e); }
  });
  router.put("/check-items/:id", edit, async (req, res) => { try { const b = req.body || {}; await query("UPDATE machine_check_items SET text = COALESCE(NULLIF($2,''), text), active = COALESCE($3, active) WHERE id = $1", [text(req.params.id, 40), text(b.text, 160), b.active === undefined ? null : b.active === true]); res.json({ ok: true }); } catch (e) { fail(res, e); } });

  // ---- the numbers
  router.get("/budget", view, async (req, res) => {
    try {
      const month = /^\d{4}-\d{2}$/.test(String(req.query.month)) ? String(req.query.month) : saToday().slice(0, 7);
      const b = (await query("SELECT * FROM maintenance_budget WHERE month = $1", [month]))[0] || { amount: 0, labour_rate: 0 };
      const parts = Number((await query("SELECT COALESCE(sum(value),0) AS v FROM breakdown_parts WHERE to_char(at,'YYYY-MM') = $1", [month]))[0].v);
      const mins = Number((await query("SELECT COALESCE(sum(minutes_down),0) AS m FROM breakdowns WHERE status = 'closed' AND to_char(fixed_at,'YYYY-MM') = $1", [month]))[0].m);
      const labour = Math.round((mins / 60) * Number(b.labour_rate) * 100) / 100;
      res.json({ month, budget: Number(b.amount), labourRate: Number(b.labour_rate), parts, labour, actual: Math.round((parts + labour) * 100) / 100, over: Number(b.amount) > 0 && parts + labour > Number(b.amount) });
    } catch (e) { fail(res, e); }
  });
  router.put("/budget", edit, async (req, res) => {
    try { const b = req.body || {}; const month = /^\d{4}-\d{2}$/.test(String(b.month)) ? String(b.month) : saToday().slice(0, 7); await query("INSERT INTO maintenance_budget (month, amount, labour_rate) VALUES ($1,$2,$3) ON CONFLICT (month) DO UPDATE SET amount = EXCLUDED.amount, labour_rate = EXCLUDED.labour_rate", [month, Math.max(0, num(b.amount) || 0), Math.max(0, num(b.labourRate) || 0)]); res.json({ ok: true }); } catch (e) { fail(res, e); }
  });
  // Planned against breakdown work, time between failures, time to repair, and how fast the mechanic answered (from the call).
  router.get("/kpis", view, async (req, res) => {
    try {
      const days = Math.min(365, Math.max(7, Number(req.query.days) || 90));
      const bd = (await query("SELECT count(*)::int AS n, COALESCE(sum(minutes_down),0)::int AS minutes, COALESCE(round(avg(minutes_down)),0)::int AS mttr FROM breakdowns WHERE status = 'closed' AND reported_at >= now() - ($1::int || ' days')::interval", [days]))[0];
      const planned = (await query("SELECT count(*)::int AS n FROM services WHERE done_at >= current_date - $1::int", [days]))[0].n;
      const due = await query("SELECT count(*)::int AS n FROM services WHERE done_at >= current_date - $1::int AND schedule_id IS NOT NULL", [days]);
      const running = Number((await query("SELECT COALESCE(sum(minutes_worked),0) AS m FROM robot_dash_daily WHERE line_id <> '_factory' AND day >= to_char(current_date - $1::int, 'YYYY-MM-DD')", [days]))[0].m) / 60;
      const machines = Number((await query("SELECT count(*)::int AS n FROM machines WHERE status IN ('in_service','in_repair')"))[0].n);
      const resp = (await query("SELECT COALESCE(round(avg(EXTRACT(EPOCH FROM (ack_at - raised_at))/60)),0)::int AS ack, count(*)::int AS n FROM calls WHERE type = 'machine_down' AND ack_at IS NOT NULL AND raised_at >= now() - ($1::int || ' days')::interval", [days]))[0];
      const overdue = (await query("SELECT count(*)::int AS n FROM service_schedule WHERE active"))[0].n;
      res.json({ days, breakdowns: bd.n, breakdownHours: Math.round((bd.minutes / 60) * 10) / 10, serviceJobsDone: planned, scheduledServicesDone: due[0].n, plannedToBreakdownRatio: bd.n > 0 ? Math.round((planned / bd.n) * 10) / 10 : null,
        mttrMinutes: bd.mttr, mtbfHours: bd.n > 0 && machines > 0 ? Math.round((running * 1) / Math.max(1, bd.n) * 10) / 10 : null, machines, responseMinutes: resp.n ? resp.ack : null, responseSamples: resp.n, schedules: overdue });
    } catch (e) { fail(res, e); }
  });
}
