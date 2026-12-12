import { Router, type IRouter } from "express";
import { query } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { audit } from "../lib/audit";
import { getSettings } from "../appSettings";
import { text, num, fail, bad, missing, saToday } from "../purchasing/util";

// Planning, sales and operations, and cash (round R14). Mounted at /api/sop.
//   projections   a customer's forecast by month that orders draw down; nothing is bought without an order or a projection
//   month         demand (orders plus undrawn projections) against capacity in standard minutes, materials cover, cash tied up in stock, and the decisions taken
//   plan vs actual   units planned and made each week
//   penalties     what customers charged for being late, next to the late reason on the job
//   styles        runners, repeaters and strangers: the long tail that costs more than it earns
//   cash          days to get paid, days of stock, days to pay and the cycle, by month; the sourcing comparison for a material
const router: IRouter = Router();
const view = requirePerm("mgmt.view");
const edit = requirePerm("jobs.edit");
const money = requirePerm("finance.view");
const by = (req: any) => text(req.body && req.body.by, 80) || "Demo user";
const r1 = (n: number) => Math.round(n * 10) / 10;
const monthOf = (d: string) => d.slice(0, 7);
const addMonths = (m: string, n: number) => { const [y, mo] = m.split("-").map(Number); const d = new Date(Date.UTC(y, mo - 1 + n, 1)); return d.toISOString().slice(0, 7); };

// ---------------------------------------------------------------- projections and call-offs
async function projectionsWithDrawdown(month: string) {
  const rows = await query("SELECT p.*, c.name AS customer, s.style_no, s.name AS style_name FROM customer_projections p LEFT JOIN customers c ON c.id = p.customer_id LEFT JOIN styles s ON s.id = p.style_id WHERE ($1 = '' OR p.month = $1) ORDER BY p.month, c.name, s.style_no", [month]);
  const drawn = await query("SELECT o.customer_id, o.style_id, substr(o.delivery_date,1,7) AS month, COALESCE(sum(o.ordered_quantity),0)::int AS qty FROM orders o WHERE o.delivery_date ~ '^\\d{4}-\\d{2}' AND o.status !~* 'cancel' GROUP BY 1,2,3");
  const key = (c: string, s: string, m: string) => c + "|" + s + "|" + m;
  const dm = new Map(drawn.map((d: any) => [key(d.customer_id || "", d.style_id || "", d.month), Number(d.qty)]));
  const dc = new Map<string, number>(); for (const d of drawn) { const k = (d.customer_id || "") + "||" + d.month; dc.set(k, (dc.get(k) || 0) + Number(d.qty)); }
  const out = rows.map((p: any) => {
    const exact = dm.get(key(p.customer_id, p.style_id || "", p.month));
    const orders = p.style_id ? (exact || 0) : (dc.get(p.customer_id + "||" + p.month) || 0);
    return { id: Number(p.id), customerId: p.customer_id, customer: p.customer || p.customer_id, styleId: p.style_id, style: p.style_no ? p.style_no + " " + (p.style_name || "") : "Any style", month: p.month, qty: p.qty, note: p.note, ordered: orders, remaining: Math.max(0, p.qty - orders), drawnPct: p.qty > 0 ? Math.min(100, Math.round((orders / p.qty) * 100)) : 0 };
  });
  return out;
}
router.get("/projections", view, async (req, res) => { try { res.json(await projectionsWithDrawdown(/^\d{4}-\d{2}$/.test(String(req.query.month)) ? String(req.query.month) : "")); } catch (e) { fail(res, e); } });
router.post("/projections", edit, async (req, res) => {
  try {
    const b = req.body || {}; const cust = text(b.customerId, 60); if (!cust || !(await query("SELECT 1 FROM customers WHERE id = $1", [cust])).length) throw bad("Choose the customer.");
    const month = text(b.month, 7); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw bad("The month must look like 2027-02."); const qty = Math.round(Number(b.qty)); if (!(qty > 0)) throw bad("Enter the quantity forecast.");
    const r = await query("INSERT INTO customer_projections (customer_id, style_id, month, qty, note, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [cust, text(b.styleId, 60), month, qty, text(b.note, 300), by(req)]);
    await audit(req, "create", "projection", r[0].id); res.status(201).json({ id: Number(r[0].id) });
  } catch (e) { fail(res, e); }
});
router.delete("/projections/:id", edit, async (req, res) => { try { const r = await query("DELETE FROM customer_projections WHERE id = $1 RETURNING id", [Number(req.params.id)]); if (!r.length) throw missing("Projection"); res.json({ ok: true }); } catch (e) { fail(res, e); } });
// The rule "nothing is bought without an order or a projection": purchase orders that are for no job, and for a customer with no projection.
router.get("/unsupported-purchases", view, async (_req, res) => {
  try {
    const rows = await query("SELECT p.id, p.po_no, p.kind, v.name AS vendor, p.po_date, (p.totals->>'total')::numeric AS total FROM purchase_orders p LEFT JOIN vendors v ON v.id = p.vendor_id WHERE p.status NOT IN ('cancelled','draft') AND p.order_id IS NULL AND NOT EXISTS (SELECT 1 FROM purchase_order_lines l WHERE l.po_id = p.id AND l.order_id IS NOT NULL) AND p.po_date >= current_date - 90 ORDER BY p.po_date DESC LIMIT 100");
    const anyProj = Number((await query("SELECT count(*)::int AS n FROM customer_projections WHERE month >= to_char(current_date, 'YYYY-MM')"))[0].n);
    res.json({ projectionsExist: anyProj > 0, rows: rows.map((r) => ({ id: Number(r.id), poNo: r.po_no, kind: r.kind, vendor: r.vendor, date: r.po_date, total: r.total === null ? null : Number(r.total) })) });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- the monthly sales and operations page
router.get("/month", view, async (req, res) => {
  try {
    const months = Math.min(12, Math.max(2, Number(req.query.months) || 6)); const start = monthOf(saToday());
    const keys = Array.from({ length: months }, (_, i) => addMonths(start, i));
    const demand = await query("SELECT substr(o.delivery_date,1,7) AS m, COALESCE(sum(GREATEST(o.ordered_quantity - o.dispatched_quantity, 0)),0)::int AS units, COALESCE(sum(GREATEST(o.ordered_quantity - o.dispatched_quantity, 0) * COALESCE(s.smv, 0)),0) AS minutes FROM orders o LEFT JOIN styles s ON s.id = o.style_id WHERE o.delivery_date ~ '^\\d{4}-\\d{2}' AND COALESCE(o.dispatched_date,'') = '' AND o.status !~* 'dispatch|cancel' GROUP BY 1");
    const dmap = new Map(demand.map((d: any) => [d.m, d]));
    const projs = (await projectionsWithDrawdown("")).filter((p) => keys.includes(p.month));
    const smv = new Map((await query("SELECT id, smv FROM styles")).map((s: any) => [s.id, Number(s.smv || 0)]));
    const avgSmv = (() => { const v = Array.from(smv.values()).filter((x) => x > 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0; })();
    const { planLoad } = await import("../robot/planning"); const { getConfig, pool } = await import("../robot/index");
    const weeks = Math.min(26, months * 5); const cap = await planLoad(pool, () => getConfig(), weeks);
    const capBy = new Map<string, number>(); cap.total.forEach((w: any) => { const m = monthOf(w.week); capBy.set(m, (capBy.get(m) || 0) + w.capacity); });
    const stockValue = Number((await query("SELECT COALESCE(sum(value),0) AS v FROM stock_txns"))[0].v);
    const { requirementsForMany } = await import("../purchasing/requirements");
    const open = await query("SELECT id, substr(delivery_date,1,7) AS m FROM orders WHERE delivery_date ~ '^\\d{4}-\\d{2}' AND COALESCE(dispatched_date,'') = '' AND status !~* 'dispatch|cancel' LIMIT 400");
    const req2 = await requirementsForMany(open.map((o: any) => Number(o.id))).catch(() => new Map<number, any>());
    const shortBy = new Map<string, { jobs: number; value: number }>();
    for (const o of open) { const r: any = req2.get(Number(o.id)); if (!r) continue; const sh = r.lines.filter((l: any) => l.short > 0); if (!sh.length) continue; const g = shortBy.get(o.m) || { jobs: 0, value: 0 }; g.jobs++; g.value += sh.reduce((a: number, l: any) => a + l.short * (l.unitCost || 0), 0); shortBy.set(o.m, g); }
    const decisions = await query("SELECT * FROM sop_decisions WHERE month = ANY($1::text[]) ORDER BY id DESC", [keys]);
    res.json({ months: keys.map((m) => { const d: any = dmap.get(m) || { units: 0, minutes: 0 }; const pm = projs.filter((p) => p.month === m); const projUnits = pm.reduce((a, p) => a + p.remaining, 0); const projMin = pm.reduce((a, p) => a + p.remaining * (p.styleId ? (smv.get(p.styleId) || avgSmv) : avgSmv), 0);
      const demandMin = Math.round(Number(d.minutes) + projMin), capacity = capBy.get(m) || 0; const sh = shortBy.get(m) || { jobs: 0, value: 0 };
      return { month: m, orderUnits: d.units, projectionUnits: projUnits, demandMinutes: demandMin, capacityMinutes: capacity, loadPct: capacity > 0 ? Math.round((demandMin / capacity) * 100) : null, jobsShortOfMaterial: sh.jobs, shortValue: Math.round(sh.value), decisions: decisions.filter((x: any) => x.month === m).map((x: any) => ({ id: Number(x.id), text: x.text, owner: x.owner, decidedOn: x.decided_on })) }; }),
      cashInStock: Math.round(stockValue), capacityHorizonWeeks: weeks });
  } catch (e) { fail(res, e); }
});
router.post("/decisions", edit, async (req, res) => { try { const b = req.body || {}; if (!text(b.text, 300)) throw bad("Write the decision."); const r = await query("INSERT INTO sop_decisions (month, text, owner, created_by) VALUES ($1,$2,$3,$4) RETURNING id", [/^\d{4}-\d{2}$/.test(text(b.month, 7)) ? text(b.month, 7) : monthOf(saToday()), text(b.text, 300), text(b.owner, 80), by(req)]); res.status(201).json({ id: Number(r[0].id) }); } catch (e) { fail(res, e); } });

// ---------------------------------------------------------------- plan against actual, by week
router.get("/plan-vs-actual", view, async (req, res) => {
  try {
    const weeks = Math.min(26, Math.max(2, Number(req.query.weeks) || 8)); const { getConfig, pool } = await import("../robot/index"); const { addDays, isWorkingDay } = await import("@workspace/production-calc");
    const cfg = await getConfig(); const monday = (d: string) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x.toISOString().slice(0, 10); };
    const first = addDays(monday(saToday()), -(weeks - 1) * 7); const keys = Array.from({ length: weeks }, (_, i) => addDays(first, i * 7));
    const plans = (await pool.query("SELECT line_id, start_day, qty, planned_days FROM robot_order_plan WHERE status <> 'cancelled' AND start_day <= $1", [addDays(keys[keys.length - 1], 6)])).rows;
    const planned = new Map<string, number[]>();
    for (const p of plans) { const days = Math.max(1, Math.round(Number(p.planned_days) || 1)); if (!/^\d{4}-\d{2}-\d{2}$/.test(p.start_day)) continue; let d = p.start_day, done = 0; const a = planned.get(p.line_id) || keys.map(() => 0);
      for (let g = 0; done < days && g < 400; g++, d = addDays(d, 1)) { if (!isWorkingDay(cfg.shift, d, p.line_id)) continue; done++; const wi = keys.indexOf(monday(d)); if (wi >= 0) a[wi] += Number(p.qty) / days; } planned.set(p.line_id, a); }
    const act = await pool.query("SELECT line_id, day, total FROM robot_dash_daily WHERE line_id <> '_factory' AND day >= $1", [first]);
    const actual = new Map<string, number[]>(); for (const r of act.rows) { const a = actual.get(r.line_id) || keys.map(() => 0); const wi = keys.indexOf(monday(r.day)); if (wi >= 0) a[wi] += Number(r.total); actual.set(r.line_id, a); }
    const names: Record<string, string> = {}; for (const l of cfg.lines || []) names[l.id] = l.name;
    const ids = Array.from(new Set([...planned.keys(), ...actual.keys()]));
    const lines = ids.map((id) => ({ lineId: id, name: names[id] || id, weeks: keys.map((w, i) => { const p = Math.round((planned.get(id) || [])[i] || 0), a = Math.round((actual.get(id) || [])[i] || 0); return { week: w, planned: p, actual: a, pct: p > 0 ? Math.round((a / p) * 100) : null }; }) }));
    res.json({ weeks: keys, lines, total: keys.map((w, i) => { const p = lines.reduce((x, l) => x + l.weeks[i].planned, 0), a = lines.reduce((x, l) => x + l.weeks[i].actual, 0); return { week: w, planned: p, actual: a, pct: p > 0 ? Math.round((a / p) * 100) : null }; }) });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- customer penalties, next to the late reason
router.get("/penalties", view, async (_req, res) => {
  try {
    const rows = await query("SELECT p.*, o.order_no, o.late_reason, o.delivery_date, o.dispatched_date FROM customer_penalties p JOIN orders o ON o.id = p.order_id ORDER BY p.penalty_date DESC, p.id DESC LIMIT 300");
    const list = rows.map((p) => ({ id: Number(p.id), orderId: Number(p.order_id), orderNo: p.order_no, customer: p.customer, amount: Number(p.amount), date: p.penalty_date, note: p.note, lateReason: p.late_reason || "", deliveryDate: p.delivery_date, dispatchedDate: p.dispatched_date || "", reconciled: !!p.late_reason }));
    const byReason = new Map<string, number>(); for (const p of list) byReason.set(p.lateReason || "No late reason recorded", (byReason.get(p.lateReason || "No late reason recorded") || 0) + p.amount);
    const byCustomer = new Map<string, number>(); for (const p of list) byCustomer.set(p.customer, (byCustomer.get(p.customer) || 0) + p.amount);
    res.json({ total: list.reduce((a, p) => a + p.amount, 0), withoutReason: list.filter((p) => !p.reconciled).length, byReason: Array.from(byReason.entries()).map(([reason, amount]) => ({ reason, amount })).sort((a, b) => b.amount - a.amount), byCustomer: Array.from(byCustomer.entries()).map(([customer, amount]) => ({ customer, amount })).sort((a, b) => b.amount - a.amount), rows: list });
  } catch (e) { fail(res, e); }
});
router.post("/penalties", edit, async (req, res) => {
  try {
    const b = req.body || {}; const o = (await query("SELECT id, client FROM orders WHERE id = $1", [Number(b.orderId)]))[0]; if (!o) throw bad("Choose the job the penalty is for.");
    const amount = num(b.amount); if (amount === null || amount <= 0) throw bad("Enter the amount charged.");
    const r = await query("INSERT INTO customer_penalties (order_id, customer, amount, penalty_date, note, created_by) VALUES ($1,$2,$3,COALESCE($4::date, current_date),$5,$6) RETURNING id", [o.id, o.client, amount, /^\d{4}-\d{2}-\d{2}$/.test(text(b.date, 10)) ? text(b.date, 10) : null, text(b.note, 300), by(req)]);
    await audit(req, "create", "penalty", r[0].id); res.status(201).json({ id: Number(r[0].id) });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- runners, repeaters and strangers
router.get("/styles", view, async (_req, res) => {
  try {
    const rows = await query("SELECT o.style_id, max(o.style_name) AS name, max(o.client) AS customer, count(*)::int AS jobs, COALESCE(sum(o.ordered_quantity),0)::int AS units, max(s.style_no) AS style_no, max(s.smv) AS smv FROM orders o LEFT JOIN styles s ON s.id = o.style_id WHERE o.status !~* 'cancel' AND o.delivery_date >= to_char(current_date - 365, 'YYYY-MM-DD') GROUP BY o.style_id, COALESCE(NULLIF(o.style_id,''), o.style_name) ORDER BY units DESC");
    const changes = await query("SELECT o.style_id, COALESCE(sum(c.minutes_lost),0)::int AS minutes, count(*)::int AS n FROM line_changes c JOIN orders o ON o.id::text = c.to_order_id GROUP BY 1");
    const cm = new Map(changes.map((c: any) => [c.style_id, c]));
    const total = rows.reduce((a: number, r: any) => a + r.units, 0); let run = 0;
    const list = rows.map((r: any) => { run += r.units; const share = total > 0 ? run / total : 0; const klass = (run - r.units) / Math.max(1, total) < 0.8 && r.jobs >= 2 ? "Runner" : r.jobs >= 3 ? "Repeater" : "Stranger"; const c: any = cm.get(r.style_id) || { minutes: 0, n: 0 };
      return { styleId: r.style_id, styleNo: r.style_no || "", name: r.name, customer: r.customer, jobs: r.jobs, units: r.units, sharePct: total ? r1((r.units / total) * 100) : 0, cumulativePct: r1(share * 100), class: klass, changeovers: c.n, changeoverMinutes: c.minutes, minutesPerUnit: r.units ? r1(c.minutes / r.units * 10) / 10 : null }; });
    res.json({ total, classes: ["Runner", "Repeater", "Stranger"].map((k) => ({ class: k, styles: list.filter((x) => x.class === k).length, units: list.filter((x) => x.class === k).reduce((a, x) => a + x.units, 0), changeoverMinutes: list.filter((x) => x.class === k).reduce((a, x) => a + x.changeoverMinutes, 0) })), rows: list.slice(0, 80) });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- cash conversion cycle, by month
export async function cashCycle(monthsIn: number) {
    const months = Math.min(12, Math.max(1, monthsIn)); const now = monthOf(saToday());
    // Three queries in all, grouped by day, then added up per month here: this used to be seven queries for every month shown.
    const inv = await query("SELECT direction, date::text AS d, COALESCE(sum(total * fx_rate),0) AS total, COALESCE(sum(subtotal * fx_rate),0) AS sub FROM invoices WHERE status NOT IN ('void','draft') GROUP BY 1,2");
    const pay = await query("SELECT i.direction, p.date::text AS d, COALESCE(sum(p.amount * COALESCE(i.fx_rate,1)),0) AS amt FROM payments p JOIN invoices i ON i.id = p.invoice_id WHERE i.status <> 'void' GROUP BY 1,2");
    const stk = await query("SELECT at::date::text AS d, COALESCE(sum(value),0) AS v FROM stock_txns GROUP BY 1");
    const upto = (rows: any[], dir: string | null, col: string, end: string) => rows.reduce((a, r) => (r.d <= end && (dir === null || r.direction === dir) ? a + Number(r[col]) : a), 0);
    const between = (rows: any[], dir: string, col: string, from: string, end: string) => rows.reduce((a, r) => (r.d > from && r.d <= end && r.direction === dir ? a + Number(r[col]) : a), 0);
    const out = [];
    for (let i = months - 1; i >= 0; i--) {
      const m = addMonths(now, -i); const end = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10); const from = new Date(new Date(end + "T00:00:00Z").getTime() - 89 * 86400000).toISOString().slice(0, 10);
      const f = (dir: string) => ({ balance: Math.max(0, upto(inv, dir, "total", end) - upto(pay, dir, "amt", end)), perDay: between(inv, dir, "sub", from, end) / 90 });
      const ar = f("out"), ap = f("in");
      const stock = upto(stk, null, "v", end);
      // With hardly any supplier bills in the last 90 days, stock over purchases a day is not a real figure (it can run to years): say so instead of showing it.
      const thin = ap.perDay * 90 < stock * 0.05;
      const dso = ar.perDay > 0 ? ar.balance / ar.perDay : null, dpo = ap.perDay > 0 && !thin ? ap.balance / ap.perDay : null, dio = ap.perDay > 0 && !thin ? stock / ap.perDay : null;
      out.push({ month: m, receivables: Math.round(ar.balance), payables: Math.round(ap.balance), stock: Math.round(stock), salesPerDay: Math.round(ar.perDay), purchasesPerDay: Math.round(ap.perDay),
        daysToGetPaid: dso === null ? null : r1(dso), daysOfStock: dio === null ? null : r1(dio), daysToPay: dpo === null ? null : r1(dpo), cycleDays: dso !== null && dio !== null && dpo !== null ? r1(dso + dio - dpo) : null });
    }
  return { basis: "Days to get paid: receivables over sales a day. Days of stock: stock value over purchases a day. Days to pay: payables over purchases a day. Sales and purchases are the last 90 days, excluding VAT.", months: out };
}
router.get("/ccc", money, async (req, res) => { try { res.json(await cashCycle(Number(req.query.months) || 6)); } catch (e) { fail(res, e); } });

// ---------------------------------------------------------------- the sourcing comparison: the true cost of a material
type Opt = { name: string; price: number; currency: string; rate: number; freightPerUnit: number; dutyPct: number; otherPerUnit: number; leadDays: number; supplierTermsDays: number; qualityScore: number | null };
export function compareSourcing(options: Opt[], opts: { customerTermsDays: number; costOfMoneyPct: number; usagePerGarment: number; garmentsPerMonth: number }) {
  const rows = options.map((o) => {
    const local = o.price * (o.rate || 1);
    const landed = (local + o.freightPerUnit) * (1 + o.dutyPct / 100) + o.otherPerUnit;
    // Cash is out from the day the supplier is paid and back only when the customer pays: the stock sits for the lead time before it can be used, then the garment is made and the customer takes their terms.
    const cashDays = Math.max(0, o.leadDays + opts.customerTermsDays - o.supplierTermsDays);
    const finance = landed * (opts.costOfMoneyPct / 100) * (cashDays / 365);
    const total = landed + finance;
    return { name: o.name, localPrice: r2(local), landed: r2(landed), cashDays, finance: r2(finance), total: r2(total), perGarment: r2(total * opts.usagePerGarment), cashTiedUpPerMonth: Math.round(landed * opts.usagePerGarment * opts.garmentsPerMonth * (cashDays / 30)), leadDays: o.leadDays, qualityScore: o.qualityScore };
  });
  const cheapest = rows.reduce((b, r) => (r.total < b.total ? r : b), rows[0]);
  return { rows, cheapest: cheapest ? cheapest.name : "", savingVsNext: rows.length > 1 ? r2(rows.filter((r) => r !== cheapest).reduce((m, r) => Math.min(m, r.total - cheapest.total), Infinity)) : 0 };
}
const r2 = (n: number) => Math.round(n * 100) / 100;
router.post("/sourcing/calc", money, async (req, res) => {
  try {
    const b = req.body || {}; const set = await getSettings(); const list = Array.isArray(b.options) ? b.options : []; if (list.length < 2) throw bad("Give at least two options to compare.");
    const options: Opt[] = list.slice(0, 6).map((o: any) => ({ name: text(o.name, 80) || "Option", price: Number(o.price) || 0, currency: text(o.currency, 3) || "ZAR", rate: Number(o.rate) > 0 ? Number(o.rate) : 1, freightPerUnit: Number(o.freightPerUnit) || 0, dutyPct: Number(o.dutyPct) || 0, otherPerUnit: Number(o.otherPerUnit) || 0, leadDays: Math.max(0, Number(o.leadDays) || 0), supplierTermsDays: Math.max(0, Number(o.supplierTermsDays) || 0), qualityScore: o.qualityScore === undefined || o.qualityScore === null || o.qualityScore === "" ? null : Number(o.qualityScore) }));
    if (options.some((o) => !(o.price > 0))) throw bad("Every option needs a price.");
    const opts = { customerTermsDays: Math.max(0, Number(b.customerTermsDays) || 30), costOfMoneyPct: b.costOfMoneyPct === undefined || b.costOfMoneyPct === "" ? Number(set["finance.costOfMoneyPct"] ?? 11.75) : Number(String(b.costOfMoneyPct).trim().replace(",", ".")), usagePerGarment: Number(b.usagePerGarment) > 0 ? Number(b.usagePerGarment) : 1, garmentsPerMonth: Math.max(0, Number(b.garmentsPerMonth) || 0) };
    if (!Number.isFinite(opts.costOfMoneyPct)) throw bad("The cost of money must be a number, for example 11.75.");
    const result = { ...compareSourcing(options, opts), inputs: { ...opts } };
    let id: number | null = null;
    if (b.save === true) { const r = await query("INSERT INTO sourcing_comparisons (name, material, inputs, result, proposal_id, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [text(b.name, 120) || "Comparison", text(b.material, 120), JSON.stringify({ options, ...opts }), JSON.stringify(result), text(b.proposalId, 60), by(req)]); id = Number(r[0].id); }
    res.json({ ...result, savedId: id });
  } catch (e) { fail(res, e); }
});
router.get("/sourcing", money, async (_req, res) => { try { res.json((await query("SELECT id, name, material, result, proposal_id, created_by, created_at FROM sourcing_comparisons ORDER BY id DESC LIMIT 50")).map((r) => ({ id: Number(r.id), name: r.name, material: r.material, cheapest: r.result.cheapest, rows: r.result.rows, proposalId: r.proposal_id, by: r.created_by, at: r.created_at }))); } catch (e) { fail(res, e); } });
router.get("/sourcing/defaults", money, async (_req, res) => { try { const set = await getSettings(); res.json({ costOfMoneyPct: Number(set["finance.costOfMoneyPct"] ?? 11.75), vendors: (await query("SELECT id, name, country, currency, freight_pct, duty_pct, payment_terms_days, lead_days_default FROM vendors WHERE active ORDER BY name")).map((v) => ({ id: v.id, name: v.name, country: v.country, currency: v.currency, freightPct: Number(v.freight_pct), dutyPct: Number(v.duty_pct), paymentTermsDays: v.payment_terms_days, leadDays: v.lead_days_default })) }); } catch (e) { fail(res, e); } });
router.put("/vendors/:id/landed", money, async (req, res) => { try { const b = req.body || {}; const r = await query("UPDATE vendors SET freight_pct = COALESCE($2, freight_pct), duty_pct = COALESCE($3, duty_pct), payment_terms_days = COALESCE($4, payment_terms_days) WHERE id = $1 RETURNING id", [text(req.params.id, 60), num(b.freightPct), num(b.dutyPct), num(b.paymentTermsDays)]); if (!r.length) throw missing("Supplier"); res.json({ ok: true }); } catch (e) { fail(res, e); } });

export default router;
