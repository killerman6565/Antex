import type { IRouter } from "express";
import { query } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { fail, bad } from "../purchasing/util";
import { afterCostMany } from "./aftercost";
import { factoryRate } from "../costing/rate";

// The money thread of a job, from the price it was quoted at to the cash that came in: quoted value, what the factory's minutes are worth against what a minute costs, invoiced, credited, paid,
// still owed, penalties. Built from the proposal, after-costing, the invoices and the payments, so nothing here is typed a second time.
const r2 = (x: number) => Math.round(x * 100) / 100;
export async function jobMoney(orderIds: number[]) {
  if (!orderIds.length) return [];
  const [ac, rate] = await Promise.all([afterCostMany(orderIds), factoryRate()]);
  const inv = await query(`SELECT i.order_id, SUM(CASE WHEN i.kind = 'customer' THEN i.total * i.fx_rate ELSE 0 END)::float AS invoiced, SUM(CASE WHEN i.kind = 'customer_credit' THEN i.total * i.fx_rate ELSE 0 END)::float AS credited,
      COALESCE(SUM((SELECT COALESCE(SUM(p.amount),0) FROM payments p WHERE p.invoice_id = i.id) * i.fx_rate),0)::float AS paid
    FROM invoices i WHERE i.direction = 'out' AND i.status NOT IN ('void','draft') AND i.order_id = ANY($1::int[]) GROUP BY i.order_id`, [orderIds]);
  const pen = await query("SELECT order_id, COALESCE(SUM(amount),0)::float AS v FROM customer_penalties WHERE order_id = ANY($1::int[]) GROUP BY order_id", [orderIds]);
  const smv = await query("SELECT o.id, s.smv FROM orders o LEFT JOIN styles s ON s.id = o.style_id WHERE o.id = ANY($1::int[])", [orderIds]);
  const ships = await query("SELECT DISTINCT so.order_id AS oid FROM shipments s JOIN sales_orders so ON s.sales_order_ids ? so.id::text WHERE so.order_id = ANY($1::int[]) AND s.status IN ('shipped','delivered')", [orderIds]).catch(() => [] as any[]);
  const invBy = new Map(inv.map((r: any) => [Number(r.order_id), r])), penBy = new Map(pen.map((r: any) => [Number(r.order_id), Number(r.v)])), smvBy = new Map(smv.map((r: any) => [Number(r.id), Number(r.smv) || 0])), shipped = new Set(ships.map((r: any) => Number(r.oid)));
  return orderIds.map((id) => {
    const a: any = ac.get(id); if (!a) return { orderId: id, available: false };
    const i: any = invBy.get(id) || { invoiced: 0, credited: 0, paid: 0 }; const price = Number(a.costedPrice) || 0; const units = Number(a.units) || 0; const style = smvBy.get(id) || 0;
    const materials = (a.buckets || []).filter((b: any) => ["fabric", "trims", "other"].includes(b.bucket)).reduce((s: number, b: any) => s + (Number(b.costed) || 0), 0);
    const minutes = style * units; const addedPerMin = minutes > 0 && price > 0 ? (price - materials) / minutes : null; const cmtRate = rate.rate;
    const net = i.invoiced - i.credited; const outstanding = Math.max(0, net - i.paid);
    const stage = i.invoiced > 0 && outstanding < 0.5 && net > 0 ? "paid" : i.invoiced > 0 ? "invoiced" : shipped.has(id) ? "shipped" : price > 0 && a.proposalId ? "ordered" : "quoted";
    return { orderId: id, available: true, orderNo: a.orderNo, customer: a.customer, units, proposalId: a.proposalId, quotedValue: r2(price), smv: style, standardMinutes: Math.round(minutes), factoryRate: cmtRate,
      factoryCostOfMinutes: r2(minutes * cmtRate), valueAddedPerMinute: addedPerMin === null ? null : r2(addedPerMin), marginPerMinute: addedPerMin === null ? null : r2(addedPerMin - cmtRate),
      quotedMarginPct: a.costedMarginPct, actualMarginPct: a.marginPct, invoiced: r2(i.invoiced), credited: r2(i.credited), paid: r2(i.paid), outstanding: r2(outstanding), penalties: r2(penBy.get(id) || 0), stage };
  });
}
export function registerJobMoney(router: IRouter) {
  const view = requirePerm("finance.view");
  router.get("/job-money", view, async (req, res) => {
    try {
      const ids = String(req.query.orderIds || "").split(",").map((x) => Number(x)).filter((x) => Number.isInteger(x) && x > 0).slice(0, 200);
      if (!ids.length) throw bad("Give the job numbers (orderIds=1,2).");
      res.json(await jobMoney(ids));
    } catch (e) { fail(res, e); }
  });
  // The finance view of the same thing: every open job (and those finished in the last 90 days) with its money thread, so the one place that holds it can be filtered and sorted.
  router.get("/job-money-list", view, async (req, res) => {
    try {
      const ids = (await query("SELECT id FROM orders WHERE status !~* 'cancel' AND (COALESCE(dispatched_date,'') = '' OR dispatched_date >= to_char(current_date - 90, 'YYYY-MM-DD')) ORDER BY id DESC LIMIT 300")).map((r: any) => Number(r.id));
      res.json((await jobMoney(ids)).filter((x: any) => x.available));
    } catch (e) { fail(res, e); }
  });
  router.get("/job-money/:id", view, async (req, res) => { try { const id = Number(req.params.id); res.json((await jobMoney([id]))[0]); } catch (e) { fail(res, e); } });
}
