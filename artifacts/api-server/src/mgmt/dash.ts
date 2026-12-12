import { query } from "../lib/pg";
import { snapshot, clearSnapshots } from "../lib/snapshot";
import { saToday } from "../purchasing/util";
import { healthCheck, weekOf, lastWeeks } from "./health";
import { jobsAtRiskData } from "../om/prediction";
import { runReport, byKey } from "../reports/index";

// The dashboard at the top of each module and under each role on Today: a few numbers with the change against last week, a chart that is big enough to read, and the exceptions that
// need action, each linking to what fixes it. Built from the health check's areas (so a number here is the number there) plus a few extras, and kept for 60 seconds.
// Round R4 replaces the live calculation under all of this with figures stored once a night.
const r1 = (x: number) => Math.round(x * 10) / 10;
export type Kpi = { key: string; label: string; value: number | null; unit: string; rag?: string; amber?: number | null; red?: number | null; trend?: { delta: number; pct: number | null; dir: "up" | "down" | "flat"; good: boolean | null } | null };
export type Chart = { key: string; title: string; kind: "line" | "bar"; unit: string; weeks: string[]; values: number[]; target?: { amber: number | null; red: number | null; direction: string | null } | null };
export type Dash = { key: string; label: string; href: string; asOf: string; kpis: Kpi[]; charts: Chart[]; exceptions: { text: string; href: string }[]; trend?: any };

// which health areas make up each module's dashboard
const AREAS_OF: Record<string, string[]> = { sales: ["sales"], styles: ["styles"], purchasing: ["purchasing"], mms: ["materials"], trims: ["trims"], cutting: ["cutting"], robot: ["production"], quality: ["quality"], maintenance: ["maintenance"], fg: ["fg", "despatch"], finance: ["finance"] };
const LABEL: Record<string, string> = { sales: "Sales", styles: "Styles", purchasing: "Purchasing", mms: "Fabric store", trims: "Trims", cutting: "Cutting", robot: "Production", quality: "Quality", maintenance: "Maintenance", fg: "Product stock", finance: "Invoicing", om: "Order Management", people: "People" };
const HREF: Record<string, string> = { sales: "/sales", styles: "/styles", purchasing: "/purchasing", mms: "/mms", trims: "/trims", cutting: "/cutting", robot: "/robot", quality: "/quality", maintenance: "/maintenance", fg: "/fg", finance: "/finance", om: "/om", people: "/people" };
export const DASH_KEYS = Object.keys(LABEL);

export function clearDashCache() { return clearSnapshots("dash:"); }
export async function dashboardFor(key: string): Promise<Dash | null> {
  if (!LABEL[key]) return null;
  return (await snapshot("dash:" + key, () => build(key))) as Dash | null;
}

async function build(key: string): Promise<Dash | null> {
  if (!LABEL[key]) return null;
  const weeks = lastWeeks(13);
  const base: Dash = { key, label: LABEL[key], href: HREF[key], asOf: saToday(), kpis: [], charts: [], exceptions: [] };
  if (AREAS_OF[key]) {
    const h = await healthCheck();
    for (const ak of AREAS_OF[key]) {
      const a = h.areas.find((x: any) => x.key === ak);
      if (!a) continue;
      base.kpis.push({ key: ak + ".headline", label: a.headline.label, value: a.headline.value, unit: a.headline.unit, rag: "none", trend: a.trend });
      for (const m of a.metrics) base.kpis.push({ key: ak + "." + m.key, label: m.label, value: m.value, unit: m.unit, rag: m.rag, amber: m.amber, red: m.red });
      const metric = a.metrics.find((m: any) => m.amber !== null);
      base.charts.push({ key: ak, title: a.series.label, kind: "line", unit: a.headline.unit === "R" ? "R" : "", weeks: a.series.weeks, values: a.series.values, target: metric ? { amber: metric.amber, red: metric.red, direction: metric.direction } : null });
      base.exceptions.push(...a.exceptions);
    }
    return base;
  }
  if (key === "om") {
    const [risk, ot, od] = await Promise.all([jobsAtRiskData(3), runReport(byKey("otif")!, { filters: {}, all: true }), runReport(byKey("overdue_tasks")!, { filters: {}, all: true })]);
    const orders = ot.rows.reduce((a: number, r: any) => a + r.orders, 0), both = ot.rows.reduce((a: number, r: any) => a + r.both, 0);
    const weekly = await query("SELECT dispatched_date AS day, CASE WHEN delivery_date ~ '^\\d{4}-\\d{2}-\\d{2}$' AND dispatched_date <= delivery_date THEN 1 ELSE 0 END AS v FROM orders WHERE dispatched_date ~ '^\\d{4}-\\d{2}-\\d{2}$' AND dispatched_date >= $1", [weeks[0]]);
    const tot = new Map<string, [number, number]>(); for (const r of weekly) { const w = weekOf(String(r.day)); const c = tot.get(w) || [0, 0]; tot.set(w, [c[0] + Number(r.v), c[1] + 1]); }
    base.kpis = [{ key: "late", label: "Jobs predicted late", value: risk.late, unit: "", rag: risk.late > 0 ? "red" : "green" }, { key: "atrisk", label: "Jobs at risk", value: risk.atRisk, unit: "", rag: risk.atRisk > 3 ? "amber" : "green" },
      { key: "overdue", label: "Overdue critical path steps", value: od.total, unit: "", rag: od.total > 10 ? "red" : od.total > 0 ? "amber" : "green" }, { key: "otif", label: "On time and in full", value: orders ? Math.round((both / orders) * 100) : null, unit: "%", rag: "none" }];
    base.charts = [{ key: "ontime", title: "Jobs dispatched on time, % per week", kind: "line", unit: "%", weeks, values: weeks.map((w) => { const c = tot.get(w); return c && c[1] > 0 ? Math.round((c[0] / c[1]) * 100) : 0; }), target: null }];
    base.exceptions = risk.rows.filter((r: any) => r.risk === "late").slice(0, 4).map((r: any) => ({ text: r.orderNo + " is predicted " + r.daysLate + " days late: " + r.causeLabel, href: "/om/jobs/" + r.orderId }));
    return base;
  }
  if (key === "people") {
    const rows = await query("SELECT day, COALESCE(SUM(rostered),0) AS r, COALESCE(SUM(absent),0) AS a FROM robot_dash_daily WHERE line_id <> '_factory' AND day >= $1 GROUP BY day", [weeks[0]]);
    const w = new Map<string, [number, number]>(); for (const r of rows) { const k = weekOf(String(r.day)); const c = w.get(k) || [0, 0]; w.set(k, [c[0] + Number(r.r), c[1] + Number(r.a)]); }
    const values = weeks.map((x) => { const c = w.get(x); return c && c[0] > 0 ? r1((c[1] / c[0]) * 100) : 0; });
    const nonZero = values.filter((v) => v > 0);
    base.kpis = [{ key: "abs", label: "Absenteeism this week", value: values[values.length - 1] || null, unit: "%", rag: "none", trend: { delta: r1((values[values.length - 1] || 0) - (values[values.length - 2] || 0)), pct: null, dir: (values[values.length - 1] || 0) > (values[values.length - 2] || 0) ? "up" : "down", good: (values[values.length - 1] || 0) <= (values[values.length - 2] || 0) } },
      { key: "avg", label: "Absenteeism, average of the weeks measured", value: nonZero.length ? r1(nonZero.reduce((a, b) => a + b, 0) / nonZero.length) : null, unit: "%", rag: "none" }];
    base.charts = [{ key: "abs", title: "Absenteeism, % of rostered people per week", kind: "line", unit: "%", weeks, values, target: null }];
    return base;
  }
  return base;
}
