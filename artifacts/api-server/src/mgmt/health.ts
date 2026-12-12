import { query } from "../lib/pg";
import { snapshot, clearSnapshots } from "../lib/snapshot";
import { saToday } from "../purchasing/util";
import { stockValuationData } from "../stock/index";
import { jobsAtRiskData } from "../om/prediction";
import { runReport, byKey } from "../reports/index";

// The management health check: twelve areas, each with a headline number, a colour from the thresholds, a 13-week trend and its top three exceptions. Every number is
// worked out the same way as the module's own report or dashboard (the reports are run, not re-derived), so a card never disagrees with the screen it opens.
const r2 = (x: number) => Math.round(x * 100) / 100;
const r1 = (x: number) => Math.round(x * 10) / 10;
export const weekOf = (day: string) => { const d = new Date(day + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
export const lastWeeks = (n = 13) => { const m = weekOf(saToday()); const out: string[] = []; for (let i = n - 1; i >= 0; i--) { const d = new Date(m + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - i * 7); out.push(d.toISOString().slice(0, 10)); } return out; };
// day-by-day values bucketed into the last 13 weeks
function bucket(weeks: string[], rows: { day: string; v: number }[], how: "sum" | "avg" = "sum"): number[] {
  const sum = new Map<string, number>(), cnt = new Map<string, number>();
  for (const r of rows) { const w = weekOf(String(r.day).slice(0, 10)); sum.set(w, (sum.get(w) || 0) + Number(r.v)); cnt.set(w, (cnt.get(w) || 0) + 1); }
  return weeks.map((w) => (sum.has(w) ? r2(how === "avg" ? (sum.get(w) as number) / (cnt.get(w) as number) : (sum.get(w) as number)) : 0));
}
const since = (weeks: string[]) => weeks[0];

export type Threshold = { area: string; metric: string; amber: number; red: number; direction: "up" | "down" };
export const rag = (v: number | null, t?: Threshold): "green" | "amber" | "red" | "none" => {
  if (v === null || v === undefined || !t) return "none";
  if (t.direction === "down") return v < t.red ? "red" : v < t.amber ? "amber" : "green";
  return v > t.red ? "red" : v > t.amber ? "amber" : "green";
};
const worse = (a: string, b: string) => { const o = ["none", "green", "amber", "red"]; return o.indexOf(b) > o.indexOf(a) ? b : a; };

type Ex = { text: string; href: string };
type Metric = { key: string; label: string; value: number | null; unit: string };
type AreaOut = { headline: { label: string; value: number | null; unit: string }; metrics: Metric[]; series: { label: string; values: number[] }; exceptions: Ex[] };

const rowsOf = async (key: string, filters: Record<string, string> = {}) => (await runReport(byKey(key)!, { filters, all: true })).rows;

// For each area, which way is better for the headline trend, so the week-on-week call-out can colour a change as good or bad. null means neither (a count of activity).
export const BETTER: Record<string, "up" | "down" | null> = { sales: "up", styles: null, purchasing: null, materials: null, trims: null, cutting: "down", production: "up", quality: "down", maintenance: "down", fg: null, despatch: "up", finance: "up" };
/** This week against last week and against the average of the four weeks before, from a 13 week series (the last value is the current week, which is part way through). */
export function trendOf(values: number[], better: "up" | "down" | null) {
  const n = values.length;
  const last = n ? values[n - 1] : 0, prev = n > 1 ? values[n - 2] : 0;
  const base = values.slice(Math.max(0, n - 5), Math.max(0, n - 1)).filter((v) => v > 0);
  const avg4 = base.length ? r2(base.reduce((a, b) => a + b, 0) / base.length) : null;
  const delta = r2(last - prev);
  const dir: "up" | "down" | "flat" = Math.abs(delta) < 1e-9 ? "flat" : delta > 0 ? "up" : "down";
  return { last, prev, delta, pct: prev !== 0 ? r1((delta / Math.abs(prev)) * 100) : null, avg4, vsAvg: avg4 !== null && avg4 !== 0 ? r1(((last - avg4) / Math.abs(avg4)) * 100) : null, dir, good: better === null || dir === "flat" ? null : (dir === "up") === (better === "up") };
}

const AREAS: { key: string; label: string; href: string; build: (weeks: string[]) => Promise<AreaOut> }[] = [
  { key: "sales", label: "Sales", href: "/sales", async build(weeks) {
      const book = await query("SELECT COALESCE(SUM((l.qty_ordered - l.qty_shipped) * l.unit_price),0) AS v FROM sales_order_lines l JOIN sales_orders so ON so.id = l.sales_order_id WHERE so.status NOT IN ('cancelled','closed','invoiced','shipped')");
      const ot = await rowsOf("otif"); const orders = ot.reduce((a, r) => a + r.orders, 0), both = ot.reduce((a, r) => a + r.both, 0);
      const intake = await query("SELECT to_char(so.ordered_at,'YYYY-MM-DD') AS day, SUM(l.qty_ordered * l.unit_price) AS v FROM sales_orders so JOIN sales_order_lines l ON l.sales_order_id = so.id WHERE so.ordered_at >= $1::date AND so.status <> 'cancelled' GROUP BY 1", [since(weeks)]);
      const risk = await jobsAtRiskData(3);
      return { headline: { label: "Open order book", value: r2(Number(book[0].v)), unit: "R" }, metrics: [{ key: "otif_pct", label: "On time and in full", value: orders ? Math.round((both / orders) * 100) : null, unit: "%" }],
        series: { label: "Order intake per week (R)", values: bucket(weeks, intake) }, exceptions: risk.rows.filter((r: any) => r.risk === "late").slice(0, 3).map((r: any) => ({ text: r.orderNo + " is predicted " + r.daysLate + " days late: " + r.causeLabel, href: "/om/jobs/" + r.orderId })) }; } },
  { key: "styles", label: "Styles", href: "/styles", async build(weeks) {
      const dev = await query("SELECT COUNT(*)::int AS n FROM styles WHERE status IN ('development','sampling')");
      const created = await query("SELECT to_char(created_at,'YYYY-MM-DD') AS day, 1 AS v FROM styles WHERE created_at >= $1::date", [since(weeks)]);
      const boms = await query("SELECT s.style_no FROM styles s JOIN style_boms b ON b.style_id = s.id WHERE b.status <> 'approved' AND s.status <> 'dropped' GROUP BY s.style_no ORDER BY s.style_no LIMIT 3");
      return { headline: { label: "Styles in development", value: dev[0].n, unit: "" }, metrics: [], series: { label: "Styles created per week", values: bucket(weeks, created) }, exceptions: boms.map((b) => ({ text: b.style_no + " has a bill of materials that is not approved", href: "/styles" })) }; } },
  { key: "purchasing", label: "Purchasing", href: "/purchasing", async build(weeks) {
      const late = await query("SELECT p.po_no, v.name, (CURRENT_DATE - p.due) AS days FROM purchase_orders p LEFT JOIN vendors v ON v.id = p.vendor_id WHERE p.status IN ('issued','part_received') AND p.due < CURRENT_DATE ORDER BY p.due");
      const raised = await query("SELECT to_char(po_date,'YYYY-MM-DD') AS day, 1 AS v FROM purchase_orders WHERE po_date >= $1::date AND status <> 'cancelled'", [since(weeks)]);
      return { headline: { label: "Purchase orders late", value: late.length, unit: "" }, metrics: [], series: { label: "Orders raised per week", values: bucket(weeks, raised) }, exceptions: late.sort((a, b) => b.days - a.days).slice(0, 3).map((p) => ({ text: p.po_no + " from " + p.name + " is " + p.days + " days late", href: "/purchasing" })) }; } },
  { key: "materials", label: "Materials", href: "/mms", async build(weeks) {
      const val = await stockValuationData();
      const rec = await rowsOf("ledger_recon"); const ledger = Number((await query("SELECT COALESCE(SUM(ABS(t.qty)),0) AS n FROM stock_txns t WHERE t.roll_id <> ''"))[0].n);
      const diff = rec.reduce((a, r) => a + Math.abs(r.diff), 0);
      const grv = await query("SELECT to_char(at,'YYYY-MM-DD') AS day, 1 AS v FROM stock_txns WHERE kind = 'GRV_IN' AND at >= $1::date", [since(weeks)]);
      const below = await rowsOf("stock_on_hand");
      return { headline: { label: "Stock value", value: val.total, unit: "R" }, metrics: [{ key: "ledger_difference_pct", label: "Ledger against roll balances", value: ledger > 0 ? r2((diff / ledger) * 100) : 0, unit: "%" }],
        series: { label: "Receipts posted per week", values: bucket(weeks, grv) }, exceptions: below.filter((r) => r.below === "Yes").slice(0, 3).map((r) => ({ text: r.name + " is below its minimum (" + r.qty + " on hand)", href: "/mms" })) }; } },
  { key: "trims", label: "Trims", href: "/trims", async build(weeks) {
      const sh = await rowsOf("trim_shortages", { days: "7" });
      const iss = await query("SELECT to_char(t.at,'YYYY-MM-DD') AS day, 1 AS v FROM stock_txns t JOIN items i ON i.id = t.item_id WHERE i.kind = 'trim' AND t.kind = 'ISSUE' AND t.at >= $1::date", [since(weeks)]);
      return { headline: { label: "Trims short for jobs due in 7 days", value: sh.length, unit: "" }, metrics: [], series: { label: "Trim issues per week", values: bucket(weeks, iss) }, exceptions: sh.slice(0, 3).map((s) => ({ text: s.job + ": short of " + s.item + " by " + s.short, href: "/trims" })) }; } },
  { key: "cutting", label: "Cutting", href: "/cutting", async build(weeks) {
      const ut = (await rowsOf("fabric_utilisation")).filter((r) => r.utilisation !== null);
      const rec = await query("SELECT to_char(at,'YYYY-MM-DD') AS day, cost AS v FROM recuts WHERE at >= $1::date", [since(weeks)]);
      const tot = Number((await query("SELECT COALESCE(SUM(cost),0) AS v FROM recuts"))[0].v);
      return { headline: { label: "Recut cost", value: r2(tot), unit: "R" }, metrics: [{ key: "fabric_utilisation_pct", label: "Average fabric utilisation", value: ut.length ? r1(ut.reduce((a, r) => a + r.utilisation, 0) / ut.length) : null, unit: "%" }],
        series: { label: "Recut cost per week (R)", values: bucket(weeks, rec) }, exceptions: ut.sort((a, b) => a.utilisation - b.utilisation).slice(0, 3).map((r) => ({ text: r.cutNo + " (" + r.job + ") used " + r.perUnit + " m a unit against " + r.allowed + " allowed", href: "/cutting" })) }; } },
  { key: "production", label: "Production", href: "/robot", async build(weeks) {
      const from = new Date(Date.now() + 2 * 3600e3 - 7 * 86400e3).toISOString().slice(0, 10);
      const e = await query("SELECT COALESCE(SUM(earned_minutes),0) AS e, COALESCE(SUM(present_minutes),0) AS p, COALESCE(SUM(off_standard_minutes),0) AS o, COALESCE(SUM(rostered),0) AS r, COALESCE(SUM(absent),0) AS a FROM robot_dash_daily WHERE line_id <> '_factory' AND total > 0 AND day >= $1", [from]);
      const on = Number(e[0].p) - Number(e[0].o) > 0 ? r1((Number(e[0].e) / (Number(e[0].p) - Number(e[0].o))) * 100) : null;
      const wk = await query("SELECT day, earned_minutes AS e, present_minutes - off_standard_minutes AS p FROM robot_dash_daily WHERE line_id <> '_factory' AND total > 0 AND day >= $1", [since(weeks)]);
      const se = new Map<string, [number, number]>(); for (const r of wk) { const w = weekOf(r.day); const c = se.get(w) || [0, 0]; se.set(w, [c[0] + Number(r.e), c[1] + Number(r.p)]); }
      const lines = await rowsOf("efficiency_by_line", { from });
      const top = await rowsOf("lost_time_tree", { from });
      const byReason = new Map<string, number>(); for (const r of top) byReason.set(r.reason, (byReason.get(r.reason) || 0) + r.minutes);
      const tr = Array.from(byReason.entries()).sort((a, b) => b[1] - a[1])[0];
      const ex: Ex[] = lines.filter((l) => l.onStd !== null).sort((a, b) => a.onStd - b.onStd).slice(0, 2).map((l) => ({ text: l.line + " ran at " + l.onStd + "% on standard minutes this week", href: "/robot" }));
      if (tr) ex.push({ text: "Most lost time: " + tr[0] + " (" + Math.round(tr[1]) + " operator minutes this week)", href: "/robot" });
      return { headline: { label: "Efficiency on standard minutes, last 7 days", value: on, unit: "%" }, metrics: [{ key: "efficiency_on_standard_pct", label: "Efficiency on standard", value: on, unit: "%" }, { key: "absenteeism_pct", label: "Absenteeism", value: Number(e[0].r) > 0 ? r1((Number(e[0].a) / Number(e[0].r)) * 100) : null, unit: "%" }],
        series: { label: "Efficiency on standard, % per week", values: weeks.map((w) => { const c = se.get(w); return c && c[1] > 0 ? r1((c[0] / c[1]) * 100) : 0; }) }, exceptions: ex.slice(0, 3) }; } },
  { key: "quality", label: "Quality", href: "/quality", async build(weeks) {
      const rows = await query("SELECT day, quality FROM robot_losses WHERE day >= $1 AND quality IS NOT NULL", [since(weeks)]);
      let ch = 0, df = 0, rj = 0; const w = new Map<string, [number, number]>(); const cut = new Date(Date.now() + 2 * 3600e3 - 14 * 86400e3).toISOString().slice(0, 10);
      for (const r of rows) { const q = r.quality || {}; const c = Number(q.checked || 0); if (!c) continue; const d = (Object.values(q.defects || {}) as any[]).reduce((a: number, n: any) => a + Number(n || 0), 0); const wk = weekOf(r.day); const x = w.get(wk) || [0, 0]; w.set(wk, [x[0] + c, x[1] + d]); if (r.day >= cut) { ch += c; df += d; rj += Number(q.rejected || 0); } }
      const nc = await query("SELECT order_no, problem, due FROM quality_actions WHERE status = 'open' ORDER BY due NULLS LAST LIMIT 3");
      const openN = Number((await query("SELECT COUNT(*)::int AS n FROM quality_actions WHERE status = 'open'"))[0].n);
      return { headline: { label: "Defects per hundred units, last 14 days", value: ch ? r1((df / ch) * 100) : null, unit: "" }, metrics: [{ key: "dhu", label: "DHU", value: ch ? r1((df / ch) * 100) : null, unit: "" }, { key: "reject_pct", label: "Reject %", value: ch ? r2((rj / ch) * 100) : null, unit: "%" }, { key: "open_ncs", label: "Open non-conformances", value: openN, unit: "" }],
        series: { label: "DHU per week", values: weeks.map((x) => { const c = w.get(x); return c && c[0] > 0 ? r1((c[1] / c[0]) * 100) : 0; }) }, exceptions: nc.map((n) => ({ text: (n.order_no || "A job") + ": " + String(n.problem).slice(0, 80) + (n.due ? " (due " + n.due + ")" : ""), href: "/quality" })) }; } },
  { key: "maintenance", label: "Maintenance", href: "/maintenance", async build(weeks) {
      const from = new Date(Date.now() + 2 * 3600e3 - 30 * 86400e3).toISOString().slice(0, 10);
      const dt = await query("SELECT COALESCE(SUM(minutes * operators_affected),0) AS m FROM robot_downtime WHERE breakdown_id IS NOT NULL AND day >= $1", [from]);
      const pres = await query("SELECT COALESCE(SUM(present_minutes),0) AS p FROM robot_dash_daily WHERE line_id <> '_factory' AND day >= $1", [from]);
      const mins = Number((await query("SELECT COALESCE(SUM(minutes_down),0) AS m FROM breakdowns WHERE reported_at >= $1::date", [from]))[0].m);
      const wk = await query("SELECT to_char(reported_at,'YYYY-MM-DD') AS day, minutes_down AS v FROM breakdowns WHERE reported_at >= $1::date", [since(weeks)]);
      const worst = await rowsOf("downtime_by_machine");
      return { headline: { label: "Machine minutes down, last 30 days", value: Math.round(mins), unit: "" }, metrics: [{ key: "downtime_pct", label: "Operator time lost to breakdowns", value: Number(pres[0].p) > 0 ? r2((Number(dt[0].m) / Number(pres[0].p)) * 100) : null, unit: "%" }],
        series: { label: "Minutes down per week", values: bucket(weeks, wk) }, exceptions: worst.slice(0, 3).map((m) => ({ text: m.asset + " (" + m.type + "): " + m.breakdowns + " breakdowns, " + m.minutes + " minutes down", href: "/maintenance" })) }; } },
  { key: "fg", label: "Finished goods", href: "/fg", async build(weeks) {
      const fg = await rowsOf("fg_stock"); const value = fg.reduce((a, r) => a + (r.value || 0), 0);
      const rec = await query("SELECT to_char(r.at,'YYYY-MM-DD') AS day, (l.qty_firsts + l.qty_seconds) AS v FROM fg_receipts r JOIN fg_receipt_lines l ON l.receipt_id = r.id WHERE r.at >= $1::date", [since(weeks)]);
      const ats = (await rowsOf("ats")).filter((r) => r.shortfall > 0).sort((a, b) => b.shortfall - a.shortfall);
      return { headline: { label: "Finished goods at cost", value: r2(value), unit: "R" }, metrics: [], series: { label: "Units received per week", values: bucket(weeks, rec) }, exceptions: ats.slice(0, 3).map((r) => ({ text: r.so + " (" + r.customer + "): " + r.sku + " is short by " + r.shortfall, href: "/fg" })) }; } },
  { key: "despatch", label: "Despatch", href: "/fg/shipments", async build(weeks) {
      const sh = await query("SELECT to_char(shipped_at,'YYYY-MM-DD') AS day, 1 AS v FROM shipments WHERE shipped_at >= $1::date", [since(weeks)]);
      const wk = new Date(Date.now() + 2 * 3600e3 - 7 * 86400e3).toISOString().slice(0, 10);
      const dc = await query("SELECT order_no, qty, reason FROM dc_rejects ORDER BY day DESC, id DESC LIMIT 3");
      return { headline: { label: "Shipments in the last 7 days", value: sh.filter((r) => r.day >= wk).length, unit: "" }, metrics: [], series: { label: "Shipments per week", values: bucket(weeks, sh) }, exceptions: dc.map((d) => ({ text: "DC rejected " + d.qty + " from " + d.order_no + ": " + d.reason, href: "/om" })) }; } },
  { key: "finance", label: "Finance", href: "/finance", async build(weeks) {
      const ar = await rowsOf("ar_aged"); const total = ar.reduce((a, r) => a + r.balance, 0), over = ar.filter((r) => r.daysOverdue > 60).reduce((a, r) => a + r.balance, 0);
      const inv = await query("SELECT to_char(date,'YYYY-MM-DD') AS day, subtotal * fx_rate AS v FROM invoices WHERE direction = 'out' AND kind = 'customer' AND status NOT IN ('void','draft') AND date >= $1::date", [since(weeks)]);
      const bills = await rowsOf("unmatched_bills");
      return { headline: { label: "Receivables more than 60 days late", value: r2(over), unit: "R" }, metrics: [{ key: "ar_over_60_pct", label: "Receivables over 60 days late", value: total > 0 ? r1((over / total) * 100) : 0, unit: "%" }, { key: "unmatched", label: "Bills held or waiting", value: bills.length, unit: "" }],
        series: { label: "Invoiced per week (R, ex VAT)", values: bucket(weeks, inv) }, exceptions: bills.filter((b) => b.status === "disputed").slice(0, 3).map((b) => ({ text: b.bill + " from " + b.supplier + " is held: " + b.reason, href: "/finance/match" })) }; } },
];

// The twelve areas are worked out at the same time (they do not depend on each other), and the answer is kept for 30 seconds, because the health page, Today for management and
// the weekly pack all ask for it within one page view. (Round R4 replaces this with figures stored once a night.)
export function healthCheck() { return snapshot("health", healthCheckFresh); }
export function clearHealthCache() { return clearSnapshots("health"); }

async function healthCheckFresh() {
  const weeks = lastWeeks(13);
  const th = (await query("SELECT area, metric, amber, red, direction FROM health_thresholds")).map((t) => ({ area: t.area, metric: t.metric, amber: Number(t.amber), red: Number(t.red), direction: t.direction as "up" | "down" }));
  // One area failing must not blank the page, Today or the assistant: it becomes a grey card that says what went wrong, and the rest are shown as normal.
  const built = await Promise.all(AREAS.map(async (a): Promise<AreaOut> => {
    try { return await a.build(weeks); }
    catch (e: any) {
      console.error("[health] area " + a.key + " failed:", e && e.message);
      return { headline: { label: a.label, value: null, unit: "" }, metrics: [], series: { label: "Not available", values: weeks.map(() => 0) }, exceptions: [{ text: "This area could not be worked out just now. Try again in a minute.", href: a.href }] };
    }
  }));
  const areas = [];
  for (const [i, a] of AREAS.entries()) {
    const b = built[i];
    const metrics = b.metrics.map((m) => { const t = th.find((x) => x.area === a.key && x.metric === m.key); return { ...m, amber: t ? t.amber : null, red: t ? t.red : null, direction: t ? t.direction : null, rag: rag(m.value, t) }; });
    areas.push({ key: a.key, label: a.label, href: a.href, rag: metrics.reduce((c, m) => worse(c, m.rag), "none" as string), headline: b.headline, metrics, series: { ...b.series, weeks }, trend: trendOf(b.series.values, BETTER[a.key] ?? null), exceptions: b.exceptions });
  }
  return { asOf: saToday(), weeks, areas, counts: { red: areas.filter((a) => a.rag === "red").length, amber: areas.filter((a) => a.rag === "amber").length, green: areas.filter((a) => a.rag === "green").length, none: areas.filter((a) => a.rag === "none").length } };
}
