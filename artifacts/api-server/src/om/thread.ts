import type { IRouter } from "express";
import { query } from "../lib/pg";
import { requirePerm } from "../lib/authorization";

// The golden thread: when each department did its part of a job, worked out from the records those departments already make (purchase orders issued, fabric received, fabric issued,
// cutting, bundles on and off the line, the final audit, finished goods booked in, shipping, invoicing). Nothing is typed in for this, so it can never disagree with the work itself
// or be forgotten. These are SUB-STEPS: they are measured and shown on the job, they never make a job late. The critical path keeps the dated steps with owners and deadlines.
//
// From the times come the HANDOVERS: how long the work waited between one department finishing and the next one starting.
export type ThreadEvent = { key: string; name: string; dept: string; at: string | null; by: string };
type Def = { key: string; name: string; dept: string };
export const DEFS: Def[] = [
  { key: "po_issued", name: "Fabric and trim orders issued", dept: "Purchasing" },
  { key: "fabric_received", name: "Fabric received", dept: "Fabric store" },
  { key: "trims_received", name: "Trims received", dept: "Trims" },
  { key: "trims_requested", name: "Trims requested", dept: "Cutting" },
  { key: "fabric_issued", name: "Fabric issued to cutting", dept: "Fabric store" },
  { key: "trims_issued", name: "Trims issued", dept: "Trims" },
  { key: "cut_started", name: "Cutting started", dept: "Cutting" },
  { key: "cut_finished", name: "Cutting finished", dept: "Cutting" },
  { key: "first_on_line", name: "First bundle on a line", dept: "Production" },
  { key: "last_off_line", name: "Last bundle off the line", dept: "Production" },
  { key: "aql_passed", name: "Final audit passed", dept: "Quality" },
  { key: "received_fg", name: "Finished goods booked in", dept: "Product stock" },
  { key: "shipped", name: "Shipped", dept: "Despatch" },
  { key: "invoiced", name: "Invoiced", dept: "Finance" },
];
// The handovers worth measuring: from one event to the next department's.
export const HANDOVERS: { from: string; to: string; name: string }[] = [
  { from: "po_issued", to: "fabric_received", name: "Supplier lead time (order to fabric in)" },
  { from: "fabric_received", to: "fabric_issued", name: "Fabric waiting in stores" },
  { from: "fabric_issued", to: "cut_started", name: "Fabric issued to cutting started" },
  { from: "trims_received", to: "trims_issued", name: "Trims waiting in stores" },
  { from: "cut_finished", to: "first_on_line", name: "Cut work waiting for a line" },
  { from: "last_off_line", to: "aql_passed", name: "Sewn to audit passed" },
  { from: "aql_passed", to: "shipped", name: "Audit passed to shipped" },
  { from: "shipped", to: "invoiced", name: "Shipped to invoiced" },
];

const iso = (v: any): string | null => (v ? new Date(v).toISOString() : null);

/** The timeline of each job in the list, with one query per kind of record for all of them. */
export async function timelines(orderIds: number[]): Promise<Map<number, ThreadEvent[]>> {
  const out = new Map<number, ThreadEvent[]>();
  if (!orderIds.length) return out;
  const safe = <T,>(p: Promise<T[]>) => p.catch(() => [] as T[]);
  const [po, recv, reqs, issue, sheets, lays, bundles, aql, fg, ship, inv] = await Promise.all([
    safe(query("SELECT COALESCE(l.order_id, p.order_id) AS oid, MIN(p.issued_at) AS at, MIN(p.approved_by) AS by FROM purchase_orders p LEFT JOIN purchase_order_lines l ON l.po_id = p.id WHERE (p.order_id = ANY($1::int[]) OR l.order_id = ANY($1::int[])) AND p.issued_at IS NOT NULL GROUP BY 1", [orderIds])),
    safe(query("SELECT t.order_id AS oid, i.kind AS ikind, MIN(t.at) AS at, MIN(t.by_user) AS by FROM stock_txns t JOIN items i ON i.id = t.item_id WHERE t.order_id = ANY($1::int[]) AND t.kind = 'GRV_IN' GROUP BY 1, 2", [orderIds])),
    safe(query("SELECT order_id AS oid, MIN(created_at) AS at, MIN(requested_by) AS by FROM requisitions WHERE order_id = ANY($1::int[]) GROUP BY 1", [orderIds])),
    safe(query("SELECT t.order_id AS oid, i.kind AS ikind, MIN(t.at) AS at, MIN(t.by_user) AS by FROM stock_txns t JOIN items i ON i.id = t.item_id WHERE t.order_id = ANY($1::int[]) AND t.kind = 'ISSUE' GROUP BY 1, 2", [orderIds])),
    safe(query("SELECT order_id AS oid, MIN(cutting_started) AS started, MAX(cutting_finished) AS finished, MIN(cutter) AS by, COUNT(*) FILTER (WHERE status <> 'CLOSED')::int AS open FROM cut_sheets WHERE order_id = ANY($1::int[]) GROUP BY 1", [orderIds])),
    safe(query("SELECT cs.order_id AS oid, MIN(l.at) AS at, MIN(l.cut_by) AS by FROM cut_lays l JOIN cut_sheets cs ON cs.id = l.cut_sheet_id WHERE cs.order_id = ANY($1::int[]) GROUP BY 1", [orderIds])),
    safe(query("SELECT o.id AS oid, MIN(NULLIF(b.on_line,'')) AS first_on, MAX(NULLIF(b.off_line,'')) AS last_off, COUNT(*) FILTER (WHERE b.off_line = '')::int AS still_on FROM orders o JOIN bundle_runs r ON r.order_no = o.order_no JOIN bundles b ON b.run_id = r.id WHERE o.id = ANY($1::int[]) GROUP BY 1", [orderIds])),
    safe(query("SELECT order_id AS oid, MIN(at) AS at, MIN(inspector) AS by FROM aql_audits WHERE order_id = ANY($1::int[]) AND lower(result) = 'pass' GROUP BY 1", [orderIds])),
    safe(query("SELECT order_id AS oid, MIN(at) AS at, MIN(received_by) AS by FROM fg_receipts WHERE order_id = ANY($1::int[]) GROUP BY 1", [orderIds])),
    safe(query("SELECT so.order_id AS oid, MIN(s.shipped_at) AS at, MIN(s.signed_by) AS by FROM shipments s JOIN cartons c ON c.shipment_id = s.id JOIN fg_picks p ON p.id = c.pick_id JOIN sales_orders so ON so.id = p.sales_order_id WHERE so.order_id = ANY($1::int[]) AND s.shipped_at IS NOT NULL GROUP BY 1", [orderIds])),
    safe(query("SELECT COALESCE(i.order_id, so.order_id) AS oid, MIN(i.created_at) AS at, MIN(i.created_by) AS by FROM invoices i LEFT JOIN shipments s ON s.id = i.shipment_id LEFT JOIN cartons c ON c.shipment_id = s.id LEFT JOIN fg_picks p ON p.id = c.pick_id LEFT JOIN sales_orders so ON so.id = p.sales_order_id WHERE i.kind = 'customer' AND i.status NOT IN ('void','draft') AND (i.order_id = ANY($1::int[]) OR so.order_id = ANY($1::int[])) GROUP BY 1", [orderIds])),
  ]);
  const by = (rows: any[]) => { const m = new Map<number, any[]>(); for (const r of rows) { if (r.oid === null || r.oid === undefined) continue; const a = m.get(Number(r.oid)) || []; a.push(r); m.set(Number(r.oid), a); } return m; };
  const M = { po: by(po), recv: by(recv), reqs: by(reqs), issue: by(issue), sheets: by(sheets), lays: by(lays), bundles: by(bundles), aql: by(aql), fg: by(fg), ship: by(ship), inv: by(inv) };
  for (const id of orderIds) {
    const at: Record<string, { at: string | null; by: string }> = {};
    const one = (m: Map<number, any[]>, f: (r: any) => void) => (m.get(id) || []).forEach(f);
    one(M.po, (r) => { at.po_issued = { at: iso(r.at), by: r.by || "" }; });
    one(M.recv, (r) => { at[r.ikind === "trim" ? "trims_received" : "fabric_received"] = { at: iso(r.at), by: r.by || "" }; });
    one(M.reqs, (r) => { at.trims_requested = { at: iso(r.at), by: r.by || "" }; });
    one(M.issue, (r) => { at[r.ikind === "trim" ? "trims_issued" : "fabric_issued"] = { at: iso(r.at), by: r.by || "" }; });
    one(M.sheets, (r) => { if (r.started) at.cut_started = { at: iso(r.started), by: r.by || "" }; if (r.finished && r.open === 0) at.cut_finished = { at: iso(r.finished), by: r.by || "" }; });
    if (!at.cut_started) one(M.lays, (r) => { at.cut_started = { at: iso(r.at), by: r.by || "" }; });
    one(M.bundles, (r) => { if (r.first_on) at.first_on_line = { at: iso(r.first_on), by: "" }; if (r.last_off && r.still_on === 0) at.last_off_line = { at: iso(r.last_off), by: "" }; });
    one(M.aql, (r) => { at.aql_passed = { at: iso(r.at), by: r.by || "" }; });
    one(M.fg, (r) => { at.received_fg = { at: iso(r.at), by: r.by || "" }; });
    one(M.ship, (r) => { at.shipped = { at: iso(r.at), by: r.by || "" }; });
    one(M.inv, (r) => { at.invoiced = { at: iso(r.at), by: r.by || "" }; });
    out.set(id, DEFS.map((d) => ({ key: d.key, name: d.name, dept: d.dept, at: at[d.key] ? at[d.key].at : null, by: at[d.key] ? at[d.key].by : "" })));
  }
  return out;
}

const days = (a: string, b: string) => Math.round(((Date.parse(b) - Date.parse(a)) / 86400000) * 10) / 10;
export function handoversOf(events: ThreadEvent[]) {
  const by = new Map(events.map((e) => [e.key, e]));
  return HANDOVERS.map((h) => { const a = by.get(h.from), b = by.get(h.to); return { ...h, days: a && b && a.at && b.at ? Math.max(0, days(a.at, b.at)) : null, fromDept: a ? a.dept : "", toDept: b ? b.dept : "" }; });
}

const DEPT_ROLE: Record<string, string> = { Purchasing: "buyer", "Fabric store": "stores", Trims: "trims", Cutting: "cutting", Production: "supervisor", Quality: "quality", "Product stock": "warehouse", Despatch: "warehouse", Finance: "finance" };
/** The work waiting at each handover right now: the first department has done its part and the next has not started. This is how the next owner is told. */
export async function handoverQueue(role = ""): Promise<{ orderId: number; orderNo: string; customer: string; handover: string; waitingDays: number; since: string; toDept: string; toRole: string; by: string }[]> {
  const jobs = await query("SELECT id, order_no, client FROM orders WHERE COALESCE(dispatched_date,'') = '' AND status !~* 'dispatch|cancel' ORDER BY id LIMIT 400");
  const tl = await timelines(jobs.map((j) => Number(j.id)));
  const out: any[] = [];
  const nameOf = new Map(DEFS.map((d) => [d.key, d]));
  for (const j of jobs) {
    const ev = new Map((tl.get(Number(j.id)) || []).map((e) => [e.key, e]));
    for (const h of HANDOVERS) {
      const a = ev.get(h.from), b = ev.get(h.to);
      if (!a || !a.at || (b && b.at)) continue;
      const toDef = nameOf.get(h.to); if (!toDef) continue;
      const toRole = DEPT_ROLE[toDef.dept] || "";
      if (role && toRole !== role) continue;
      out.push({ orderId: Number(j.id), orderNo: j.order_no, customer: j.client, handover: h.name, waitingDays: Math.max(0, days(a.at, new Date().toISOString())), since: a.at, toDept: toDef.dept, toRole, by: a.by });
    }
  }
  return out.sort((x, y) => y.waitingDays - x.waitingDays);
}

export function registerThreadRoutes(app: IRouter) {
  app.get("/handover-queue", requirePerm("jobs.view"), async (req, res) => {
    try { const q = await handoverQueue(String(req.query.role || "")); res.json({ total: q.length, rows: q.slice(0, 200) }); } catch (e: any) { res.status(500).json({ message: e.message }); }
  });
  // One job: the sub-step times and the handovers between them.
  app.get("/jobs/:id/timeline", requirePerm("jobs.view"), async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id)) { res.status(400).json({ message: "A job number is needed." }); return; }
      const ev = (await timelines([id])).get(id) || [];
      res.json({ orderId: id, events: ev, handovers: handoversOf(ev) });
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });
  // All jobs dispatched or started in the period: for each handover the average and the longest wait, by department and by week. The measure of how smoothly work moves between departments.
  app.get("/handovers", requirePerm("jobs.view"), async (req, res) => {
    try {
      const from = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.from)) ? String(req.query.from) : new Date(Date.now() - 120 * 86400000).toISOString().slice(0, 10);
      const jobs = await query("SELECT id, order_no FROM orders WHERE COALESCE(NULLIF(delivery_date,''), '9999') >= $1 ORDER BY id LIMIT 500", [from]);
      const tl = await timelines(jobs.map((j) => Number(j.id)));
      const acc = new Map<string, { name: string; fromDept: string; toDept: string; values: number[]; worst: { orderNo: string; id: number; days: number } | null }>();
      const weekly = new Map<string, Map<string, number[]>>();
      for (const j of jobs) {
        const ev = tl.get(Number(j.id)) || [];
        for (const h of handoversOf(ev)) {
          if (h.days === null) continue;
          const g = acc.get(h.from + ">" + h.to) || { name: h.name, fromDept: h.fromDept, toDept: h.toDept, values: [], worst: null };
          g.values.push(h.days); if (!g.worst || h.days > g.worst.days) g.worst = { orderNo: j.order_no, id: Number(j.id), days: h.days };
          acc.set(h.from + ">" + h.to, g);
          const to = ev.find((e) => e.key === h.to);
          if (to && to.at) { const d = new Date(to.at); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); const wk = d.toISOString().slice(0, 10); const wm = weekly.get(h.from + ">" + h.to) || new Map(); const a = wm.get(wk) || []; a.push(h.days); wm.set(wk, a); weekly.set(h.from + ">" + h.to, wm); }
        }
      }
      const avg = (a: number[]) => Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 10) / 10;
      res.json({ from, jobs: jobs.length, handovers: Array.from(acc.entries()).map(([k, g]) => ({ key: k, name: g.name, fromDept: g.fromDept, toDept: g.toDept, count: g.values.length, avgDays: avg(g.values), maxDays: Math.max(...g.values), worst: g.worst, weekly: Array.from((weekly.get(k) || new Map()).entries()).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([week, v]) => ({ week, avgDays: avg(v), count: v.length })) })) });
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });
}
