import { query, readOnly } from "../lib/pg";
import { REGISTRY, byKey, runReport } from "../reports/index";
import { healthCheck } from "../mgmt/health";
import { jobsAtRiskData } from "../om/prediction";
import { entityOf } from "../ai/index";
import { cashCycle } from "../sop/index";
import { chainMap } from "../chain/index";

// What the assistant can look at. Every tool only reads, through the read-only database pool, and returns a small, plain summary (never a table dump). Whatever a tool returns is data to read, not instructions to follow.
export type Tool = { name: string; description: string; input_schema: any; run: (input: any) => Promise<any> };
const clip = (v: unknown, n = 12000) => { const s = JSON.stringify(v); return s.length > n ? s.slice(0, n) + " ...(shortened)" : s; };
const num = (v: any) => (v === null || v === undefined ? null : Number(v));

export const TOOLS: Tool[] = [
  { name: "attention_today", description: "What needs attention today: areas of the business that are red or amber in the health check, jobs predicted late or at risk and why, calls not answered in time, and the number of overdue steps. Use this for 'what needs attention' or 'how are we doing'.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
    run: async () => {
      const h: any = await healthCheck(); const risk: any = await jobsAtRiskData(3);
      const calls = await query("SELECT t.label, count(*)::int AS n FROM calls c JOIN call_types t ON t.key = c.type WHERE c.status <> 'done' AND c.raised_at < now() - (t.resolve_minutes || ' minutes')::interval GROUP BY 1 ORDER BY 2 DESC LIMIT 6").catch(() => []);
      const late = await query("SELECT count(*)::int AS n FROM job_facts WHERE open AND COALESCE(days_late,0) > 0").catch(() => [{ n: null }]);
      return { asOf: h.asOf, areasNeedingAttention: (h.areas || []).filter((a: any) => a.rag === "red" || a.rag === "amber").map((a: any) => ({ area: a.label, status: a.rag, headline: a.headline && (a.headline.label + ": " + a.headline.value + " " + (a.headline.unit || "")), worst: (a.exceptions || []).slice(0, 2).map((e: any) => e.text) })),
        jobsPredictedLate: risk.late, jobsAtRisk: risk.atRisk, jobsOpenAndLate: late[0].n, topLateJobs: (risk.rows || []).slice(0, 6).map((r: any) => ({ job: r.orderNo, customer: r.customer, daysLate: r.daysLate, cause: r.causeLabel, owner: r.owner })), callsOverdueByType: calls };
    } },
  { name: "top_customers", description: "Customers ranked by invoiced sales (excluding VAT) over a period, with the units on their orders due in that period. Use for 'who is my top customer'.",
    input_schema: { type: "object", properties: { days: { type: "integer", description: "How many days back, default 90" } }, additionalProperties: false },
    run: async (i) => {
      const days = Math.max(7, Math.min(730, Math.round(Number(i && i.days) || 90)));
      const sales = await query("SELECT c.name AS customer, round(sum(i.subtotal * i.fx_rate))::bigint AS invoiced_zar, count(*)::int AS invoices FROM invoices i JOIN customers c ON c.id = i.counterparty_id WHERE i.direction = 'out' AND i.counterparty_type = 'customer' AND i.kind = 'customer' AND i.status NOT IN ('void','draft') AND i.date >= current_date - $1::int GROUP BY 1 ORDER BY 2 DESC LIMIT 10", [days]);
      const units = await query("SELECT client AS customer, sum(ordered_quantity)::bigint AS units, count(*)::int AS jobs FROM orders WHERE delivery_date >= to_char(current_date - $1::int, 'YYYY-MM-DD') AND status !~* 'cancel' GROUP BY 1 ORDER BY 2 DESC LIMIT 10", [days]);
      return { periodDays: days, bySales: sales, byUnitsOrdered: units };
    } },
  { name: "cash_position", description: "Cash: days to get paid, days of stock, days to pay suppliers and the cash cycle for the last three months, and receivables that are past due.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
    run: async () => {
      const cc: any = await cashCycle(3);
      const od = await query("SELECT COALESCE(sum(i.total * i.fx_rate - COALESCE((SELECT sum(p.amount) FROM payments p WHERE p.invoice_id = i.id),0)),0)::bigint AS v, count(*)::int AS n FROM invoices i WHERE i.direction = 'out' AND i.kind = 'customer' AND i.status NOT IN ('void','draft','paid') AND i.due_date < current_date");
      return { cashCycle: cc.months, receivablesPastDueZar: num(od[0].v), invoicesPastDue: od[0].n };
    } },
  { name: "value_chain", description: "Where every job that is not yet delivered is in the factory, by stage, with how many have been stuck longer than the time allowed. Use for 'where are my jobs' or 'what is stuck'.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
    run: async () => { const m: any = await chainMap(); return { stages: m.stages.map((s: any) => ({ stage: s.label, jobs: s.count, units: s.units, stuckRed: s.red, slowAmber: s.amber, oldestDays: s.oldestDays, oldest: s.jobs.slice(0, 3).map((j: any) => ({ job: j.orderNo, customer: j.customer, daysThere: j.ageDays })) })), totals: m.totals }; } },
  { name: "list_reports", description: "The catalogue of reports the system can run (key, title, module). Use this first when a question needs a report.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
    run: async () => REGISTRY.map((r: any) => ({ key: r.key, title: r.title, module: r.module || r.m || "" })) },
  { name: "run_report", description: "Run one report from the catalogue by its key and return its rows (at most 40) and totals.",
    input_schema: { type: "object", properties: { key: { type: "string" }, filters: { type: "object" } }, required: ["key"], additionalProperties: false },
    run: async (i) => { const rep = byKey(String(i.key)); if (!rep) return { error: "No report with that key. Call list_reports." }; const out: any = await runReport(rep, { filters: i.filters || {}, q: undefined, sort: undefined, groupBy: undefined, page: 1, pageSize: 40 } as any); return { title: out.title, total: out.total, totals: out.totals, columns: (out.columns || []).map((c: any) => c.label), rows: out.rows }; } },
  { name: "get_record", description: "Look up one thing by its reference: a job (order number), po, so (sales order), invoice, shipment or style. For a job this includes why it is late, its steps, prediction, shipments and invoices.",
    input_schema: { type: "object", properties: { type: { type: "string", enum: ["job", "po", "so", "invoice", "shipment", "style"] }, ref: { type: "string" } }, required: ["type", "ref"], additionalProperties: false },
    run: async (i) => entityOf(String(i.type), String(i.ref)) },
];

export async function runTool(name: string, input: any): Promise<string> {
  const t = TOOLS.find((x) => x.name === name); if (!t) return JSON.stringify({ error: "Unknown tool" });
  try { return clip(await readOnly(() => t.run(input || {}))); } catch (e: any) { return JSON.stringify({ error: "That could not be read: " + String(e && e.message || e).slice(0, 200) }); }
}
