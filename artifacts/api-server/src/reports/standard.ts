import { query } from "../lib/pg";
import { schedules } from "../om/cpSync";
import { requirementsFor, requirementsForMany } from "../purchasing/requirements";
import { cmtPosition } from "../finance/cmt";
import { afterCost, afterCostMany } from "../finance/aftercost";
import { stockValuationData } from "../stock/index";
import { jobsAtRiskData, predictionAccuracyData } from "../om/prediction";
import type { Report } from "./types";
import { FROM_TO } from "./types";
import { isDay, saToday } from "../purchasing/util";

const r2 = (x: number) => Math.round(x * 100) / 100;
const dflt = (f: Record<string, string>, k: string, d: string) => (isDay(f[k]) ? f[k] : d);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);

// Open invoice rows with their age, shared by the receivables and payables reports.
async function agedRows(direction: "out" | "in", asOf: string) {
  const rows = await query(`SELECT i.inv_no, i.reference, to_char(i.date,'YYYY-MM-DD') AS date, to_char(i.due_date,'YYYY-MM-DD') AS due, i.status, i.total * i.fx_rate AS total,
      COALESCE(c.name, v.name, '') AS name, (i.total - COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = i.id),0) - COALESCE((SELECT SUM(cn.total) FROM invoices cn WHERE cn.against_id = i.id AND cn.status <> 'void'),0)) * i.fx_rate AS balance
    FROM invoices i LEFT JOIN customers c ON (i.counterparty_type = 'customer' AND c.id = i.counterparty_id) LEFT JOIN vendors v ON (i.counterparty_type = 'vendor' AND v.id = i.counterparty_id)
    WHERE i.direction = $1 AND i.status NOT IN ('void','draft') AND i.kind IN ('customer','vendor','contractor') ORDER BY name, i.date`, [direction]);
  return rows.filter((r) => r.balance > 0.005).map((r) => {
    const over = daysBetween(r.due || r.date, asOf);
    const bucket = over <= 0 ? "current" : over <= 30 ? "d1_30" : over <= 60 ? "d31_60" : over <= 90 ? "d61_90" : "d90p";
    const row: any = { name: r.name, invNo: r.inv_no, reference: r.reference, date: r.date, due: r.due, status: r.status, daysOverdue: Math.max(0, over), total: r2(r.total), balance: r2(r.balance), current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90p: 0 };
    row[bucket] = r2(r.balance);
    return row;
  });
}
const AGE_COLS = [{ key: "name", label: "Name" }, { key: "invNo", label: "Invoice" }, { key: "reference", label: "Reference" }, { key: "date", label: "Date", type: "date" as const }, { key: "due", label: "Due", type: "date" as const }, { key: "status", label: "Status" }, { key: "balance", label: "Balance", type: "money" as const, sum: true },
  { key: "current", label: "Not yet due", type: "money" as const, sum: true }, { key: "d1_30", label: "1 to 30", type: "money" as const, sum: true }, { key: "d31_60", label: "31 to 60", type: "money" as const, sum: true }, { key: "d61_90", label: "61 to 90", type: "money" as const, sum: true }, { key: "d90p", label: "Over 90", type: "money" as const, sum: true }];

export const STANDARD: Report[] = [
  {
    key: "job_master", title: "Job master tracking", module: "jobs", group: "standard", perm: "jobs.view", description: "One row per job and colour with every column of the planning workbook: dates, quantities, prices, shipping, the first overdue task and the standard minutes.",
    columns: [
      { key: "job", label: "Job" }, { key: "style", label: "Style" }, { key: "jobDescription", label: "Job Description" }, { key: "status", label: "Status" }, { key: "fabricPoDate", label: "Fabric PODate", type: "date" }, { key: "prodDate", label: "ProdDate", type: "date" }, { key: "onlineDate", label: "OnlineDate", type: "date" }, { key: "offlineDate", label: "Offline Date", type: "date" },
      { key: "projDelDate", label: "ProjDelDate", type: "date" }, { key: "deliveryDate", label: "DeliveryDate", type: "date" }, { key: "season", label: "Season" }, { key: "department", label: "Department" }, { key: "division", label: "Division" }, { key: "product", label: "Product" }, { key: "colour", label: "Colour" }, { key: "productDescription", label: "Product Description" },
      { key: "costPrice", label: "Cost Price", type: "money" }, { key: "sellingPrice", label: "Selling Price", type: "money" }, { key: "productionQty", label: "Production Qty", type: "number", sum: true }, { key: "ppoQty", label: "PPO Qty", type: "number", sum: true }, { key: "bufferQty", label: "Buffer Qty", type: "number", sum: true }, { key: "salesQty", label: "Sales Qty", type: "number", sum: true },
      { key: "orderedQty", label: "Ordered Qty", type: "number", sum: true }, { key: "allocatedQty", label: "Allocated Qty", type: "number", sum: true }, { key: "pickedQty", label: "Picked Qty", type: "number", sum: true }, { key: "workstudy", label: "Workstudy", type: "number" }, { key: "specification", label: "Specification" },
      { key: "vessel", label: "Vessel Name" }, { key: "etd", label: "ETD", type: "date" }, { key: "eta", label: "ETA", type: "date" }, { key: "overdueTask", label: "Overdue Task" }, { key: "assigned", label: "Assigned" }, { key: "minutes", label: "Minutes", type: "number", sum: true }, { key: "cmtUnitCost", label: "CMTUnitCost", type: "money" },
    ],
    filters: [{ key: "status", label: "Status", type: "text" }, { key: "customer", label: "Customer", type: "text" }],
    defaultSort: { key: "deliveryDate", dir: "asc" },
    async run(f) {
      const base = await query(`SELECT o.id, o.order_no, o.style_name, o.description, o.status, o.client, o.delivery_date, o.projected_date, o.production_start_date, o.style_id, o.season_id, o.division_id, o.department_id,
          c.id AS cw_row, c.colour, c.colourway_id, COALESCE(u.ordered,0) AS ordered, COALESCE(u.cut,0) AS cut, u.sp, u.cp
        FROM orders o JOIN order_colourways c ON c.order_id = o.id LEFT JOIN (SELECT order_colourway_id, SUM(ordered)::int AS ordered, SUM(cut)::int AS cut, AVG(selling_price) AS sp, AVG(cost_price) AS cp FROM order_units GROUP BY order_colourway_id) u ON u.order_colourway_id = c.id
        WHERE ($1 = '' OR o.status ILIKE '%' || $1 || '%') AND ($2 = '' OR o.client ILIKE '%' || $2 || '%') ORDER BY o.id, c.position, c.id`, [f.status || "", f.customer || ""]);
      const name = async (t: string) => new Map((await query(`SELECT id, name FROM ${t}`)).map((x) => [String(x.id), x.name as string]));
      const seasons = await name("seasons"), divs = await name("divisions"), deps = await name("departments");
      const styles = new Map((await query("SELECT id, smv, spec FROM styles")).map((s) => [String(s.id), s]));
      const acts = await query("SELECT order_id, step_key, actual_date FROM critical_path_actuals_v2 WHERE step_key IN ('fabpo','s17a','s17')");
      // Lookups are built once, keyed by job, so each row below does not scan the whole list again.
      const actBy = new Map<string, any>(); for (const a of acts) { const k = a.order_id + "|" + a.step_key; if (!actBy.has(k)) actBy.set(k, a); }
      const act = (oid: string, k: string) => (actBy.get(oid + "|" + k) || {}).actual_date || "";
      const byOrder = (rows: any[]) => { const m = new Map<string, any[]>(); for (const x of rows) { const k = String(x.order_id); const a = m.get(k); if (a) a.push(x); else m.set(k, [x]); } return m; };
      const so = await query("SELECT s.order_id, l.qty_ordered, l.qty_allocated, l.qty_picked, k.colourway_id FROM sales_order_lines l JOIN sales_orders s ON s.id = l.sales_order_id LEFT JOIN skus k ON k.id = l.sku_id WHERE s.order_id IS NOT NULL AND s.status <> 'cancelled'");
      const ppo = await query("SELECT l.order_id, l.qty_ordered, k.colourway_id FROM purchase_order_lines l JOIN purchase_orders p ON p.id = l.po_id LEFT JOIN skus k ON k.id = NULLIF(l.sku_id,'') WHERE p.kind = 'product' AND p.status <> 'cancelled' AND l.order_id IS NOT NULL");
      const ship = await query("SELECT DISTINCT ON (so.order_id) so.order_id, s.vessel, to_char(s.etd,'YYYY-MM-DD') AS etd, to_char(s.eta,'YYYY-MM-DD') AS eta FROM shipments s JOIN sales_orders so ON s.sales_order_ids @> to_jsonb(so.id) WHERE so.order_id IS NOT NULL ORDER BY so.order_id, s.id DESC");
      const cmt = await query("SELECT DISTINCT ON (order_id) order_id, rate_per_unit FROM cmt_operations WHERE status <> 'cancelled' ORDER BY order_id, id");
      const soBy = byOrder(so), ppoBy = byOrder(ppo);
      const shipBy = new Map<string, any>(); for (const x of ship) { const k = String(x.order_id); if (!shipBy.has(k)) shipBy.set(k, x); }
      const cmtBy = new Map<string, any>(); for (const x of cmt) { const k = String(x.order_id); if (!cmtBy.has(k)) cmtBy.set(k, x); }
      const overdueBy = new Map<string, any>();
      for (const r of await schedules()) { if (r.actualDate || !(r.daysOverdue > 0)) continue; const cur = overdueBy.get(r.orderId); if (!cur || r.daysOverdue > cur.daysOverdue) overdueBy.set(r.orderId, r); }
      const firstOverdue = (oid: string) => overdueBy.get(oid);
      const seen = new Set<string>();
      return base.map((b) => {
        const oid = String(b.id), st: any = styles.get(String(b.style_id)) || {};
        const first = !seen.has(oid); seen.add(oid);
        // a line with no colour belongs to the job, so it is shown once (on the job's first colour), not on every colour
        const mine = (rows: any[]) => rows.filter((x) => (x.colourway_id ? x.colourway_id === b.colourway_id : first));
        const sales = mine(soBy.get(oid) || []), pp = mine(ppoBy.get(oid) || []), sh = shipBy.get(oid), cm = cmtBy.get(oid), od = firstOverdue(oid);
        const salesQty = sales.reduce((a, x) => a + x.qty_ordered, 0), ppoQty = pp.reduce((a, x) => a + Number(x.qty_ordered), 0);
        return { job: b.order_no, style: b.style_name, jobDescription: b.description, status: b.status, fabricPoDate: act(oid, "fabpo"), prodDate: b.production_start_date || "", onlineDate: act(oid, "s17a"), offlineDate: act(oid, "s17"), projDelDate: b.projected_date || "", deliveryDate: b.delivery_date || "",
          season: seasons.get(String(b.season_id)) || "", department: deps.get(String(b.department_id)) || "", division: divs.get(String(b.division_id)) || "", product: b.style_name, colour: b.colour, productDescription: b.description, costPrice: b.cp === null ? null : r2(Number(b.cp)), sellingPrice: b.sp === null ? null : r2(Number(b.sp)),
          productionQty: b.cut, ppoQty, bufferQty: Math.max(0, ppoQty - salesQty), salesQty, orderedQty: b.ordered, allocatedQty: sales.reduce((a, x) => a + x.qty_allocated, 0), pickedQty: sales.reduce((a, x) => a + x.qty_picked, 0),
          workstudy: st.smv === null || st.smv === undefined ? null : Number(st.smv), specification: st.spec && JSON.stringify(st.spec) !== "{}" && st.spec !== "" ? "Yes" : "", vessel: sh ? sh.vessel : "", etd: sh ? sh.etd : "", eta: sh ? sh.eta : "", overdueTask: od ? od.stepName + " (" + od.daysOverdue + " days)" : "", assigned: od ? od.assignedTo || od.ownerRole : "",
          minutes: st.smv ? Math.round(Number(st.smv) * b.ordered) : 0, cmtUnitCost: cm ? Number(cm.rate_per_unit) : null };
      });
    },
  },
  {
    key: "overdue_tasks", title: "Overdue tasks by assignee", module: "jobs", group: "standard", perm: "jobs.view", description: "Every critical path step that is past its target date and not done, with the person it is assigned to (or the role that owns it).",
    columns: [{ key: "assignee", label: "Assignee" }, { key: "job", label: "Job" }, { key: "customer", label: "Customer" }, { key: "style", label: "Style" }, { key: "step", label: "Task" }, { key: "target", label: "Target", type: "date" }, { key: "daysOverdue", label: "Days overdue", type: "number" }, { key: "critical", label: "Critical" }],
    filters: [{ key: "assignee", label: "Assignee", type: "text" }], defaultSort: { key: "daysOverdue", dir: "desc" },
    async run(f) {
      const roles: Record<string, string> = {};
      return (await schedules()).filter((r) => !r.actualDate && r.daysOverdue > 0).map((r) => ({ assignee: r.assignedTo || (r.ownerRole ? (roles[r.ownerRole] || r.ownerRole) : "Not assigned"), job: r.orderNo, customer: r.client, style: r.style, step: r.stepName, target: r.targetDate, daysOverdue: r.daysOverdue, critical: r.critical ? "Yes" : "" })).filter((r) => !f.assignee || r.assignee.toLowerCase().includes(f.assignee.toLowerCase()));
    },
  },
  {
    key: "po_list", title: "Purchase orders", module: "purchasing", group: "standard", perm: "purchasing.view", description: "Material, trim and service purchase orders with what has been received.",
    columns: [{ key: "poNo", label: "PO" }, { key: "vendor", label: "Supplier" }, { key: "kind", label: "Kind" }, { key: "status", label: "Status" }, { key: "poDate", label: "PO date", type: "date" }, { key: "due", label: "Due", type: "date" }, { key: "lines", label: "Lines", type: "number", sum: true }, { key: "ordered", label: "Ordered", type: "number", sum: true }, { key: "received", label: "Received", type: "number", sum: true }, { key: "value", label: "Value", type: "money", sum: true }],
    filters: [{ key: "status", label: "Status", type: "select", options: ["not_approved", "issued", "part_received", "received", "closed", "cancelled"] }, ...FROM_TO], defaultSort: { key: "poDate", dir: "desc" },
    async run(f) { return po(f, false); },
  },
  {
    key: "ppo_list", title: "Production purchase orders", module: "purchasing", group: "standard", perm: "purchasing.view", description: "Orders for finished product placed on our own factory or a contractor.",
    columns: [{ key: "poNo", label: "PPO" }, { key: "vendor", label: "Placed on" }, { key: "kind", label: "Kind" }, { key: "status", label: "Status" }, { key: "poDate", label: "PO date", type: "date" }, { key: "due", label: "Due", type: "date" }, { key: "lines", label: "Lines", type: "number", sum: true }, { key: "ordered", label: "Ordered", type: "number", sum: true }, { key: "received", label: "Received", type: "number", sum: true }, { key: "value", label: "Value", type: "money", sum: true }],
    filters: [{ key: "status", label: "Status", type: "select", options: ["not_approved", "issued", "part_received", "received", "closed", "cancelled"] }, ...FROM_TO], defaultSort: { key: "poDate", dir: "desc" },
    async run(f) { return po(f, true); },
  },
  {
    key: "stock_on_hand", title: "Stock on hand", module: "materials", group: "standard", perm: "materials.view", description: "Fabric and trims on hand by item, from the stock ledger, with what they cost.",
    columns: [{ key: "code", label: "Code" }, { key: "name", label: "Item" }, { key: "kind", label: "Kind" }, { key: "colour", label: "Colour" }, { key: "uom", label: "Unit" }, { key: "qty", label: "On hand", type: "number", sum: true }, { key: "value", label: "Value", type: "money", sum: true }, { key: "minLevel", label: "Minimum", type: "number" }, { key: "below", label: "Below minimum" }],
    filters: [{ key: "kind", label: "Kind", type: "select", options: ["fabric", "trim"] }], defaultSort: { key: "name", dir: "asc" },
    async run(f) {
      const v = await stockValuationData();
      const mins = new Map((await query("SELECT id, colour, min_level FROM items")).map((i) => [i.id, i]));
      return v.rows.filter((r: any) => ["fabric", "trim"].includes(r.kind) && (!f.kind || r.kind === f.kind)).map((r: any) => { const it: any = mins.get(r.itemId) || {}; return { code: r.code, name: r.name, kind: r.kind, colour: it.colour || "", uom: r.uom, qty: Math.round(r.onHand * 1000) / 1000, value: r2(r.value), minLevel: it.min_level ?? null, below: it.min_level !== null && it.min_level !== undefined && Number(it.min_level) > 0 && r.onHand < Number(it.min_level) ? "Yes" : "" }; });
    },
  },
  {
    key: "stock_valuation", title: "Stock valuation", module: "materials", group: "standard", perm: "materials.view", description: "What the stock is worth at cost, by kind, from the stock ledger. Finished goods are valued at the SKU cost price.",
    columns: [{ key: "kind", label: "Kind" }, { key: "items", label: "Items", type: "number", sum: true }, { key: "qty", label: "Quantity", type: "number", sum: true }, { key: "value", label: "Value", type: "money", sum: true }], filters: [],
    async run() {
      const v = await stockValuationData();
      const by = new Map<string, { kind: string; items: number; qty: number; value: number }>();
      for (const r of v.rows as any[]) { const g = by.get(r.kind) || { kind: r.kind, items: 0, qty: 0, value: 0 }; g.items += 1; g.qty += r.onHand; g.value = r2(g.value + r.value); by.set(r.kind, g); }
      const fg = await query("SELECT COUNT(DISTINCT s.id)::int AS items, COALESCE(SUM(t.qty),0) AS qty, COALESCE(SUM(t.qty * COALESCE(s.cost_price,0)),0) AS value FROM stock_txns t JOIN skus s ON s.id = t.sku_id");
      return [...Array.from(by.values()).map((g) => ({ ...g, qty: Math.round(g.qty) })), { kind: "finished goods", items: fg[0].items, qty: Number(fg[0].qty), value: r2(Number(fg[0].value)) }];
    },
  },
  {
    key: "stock_movements", title: "Stock movements", module: "materials", group: "standard", perm: "materials.view", description: "Every posting on the stock ledger: receipts, issues, returns, adjustments, transfers.",
    columns: [{ key: "at", label: "When" }, { key: "kind", label: "Type" }, { key: "item", label: "Item / SKU" }, { key: "qty", label: "Qty", type: "number", sum: true }, { key: "value", label: "Value", type: "money", sum: true }, { key: "doc", label: "Document" }, { key: "by", label: "By" }, { key: "note", label: "Note" }],
    filters: [{ key: "kind", label: "Type", type: "text" }, ...FROM_TO], defaultSort: { key: "at", dir: "desc" },
    async run(f) {
      const rows = await query(`SELECT to_char(t.at,'YYYY-MM-DD HH24:MI') AS at, t.kind, COALESCE(NULLIF(i.name,''), s.sku_code, '') AS item, t.qty, t.value, t.doc_type, t.doc_id, t.by_user, t.note FROM stock_txns t LEFT JOIN items i ON i.id = t.item_id LEFT JOIN skus s ON s.id = NULLIF(t.sku_id,'') WHERE ($1 = '' OR t.kind ILIKE $1) AND t.at::date >= $2::date AND t.at::date <= $3::date ORDER BY t.id DESC LIMIT 3000`, [f.kind || "", dflt(f, "from", "2000-01-01"), dflt(f, "to", "2999-12-31")]);
      return rows.map((r) => ({ at: r.at, kind: r.kind, item: r.item, qty: Number(r.qty), value: r.value === null ? null : r2(Number(r.value)), doc: [r.doc_type, r.doc_id].filter(Boolean).join(" "), by: r.by_user, note: r.note }));
    },
  },
  {
    key: "ledger_recon", title: "Ledger reconciliation", module: "materials", group: "standard", perm: "materials.view", description: "Rolls whose balance does not equal the sum of their ledger postings. A healthy system lists none.",
    columns: [{ key: "roll", label: "Roll" }, { key: "type", label: "Type" }, { key: "remain", label: "Roll balance", type: "number" }, { key: "ledger", label: "Ledger", type: "number" }, { key: "diff", label: "Difference", type: "number", sum: true }], filters: [],
    async run() {
      const rows = await query("SELECT r.roll_id, r.type, r.remain, COALESCE((SELECT SUM(t.qty) FROM stock_txns t WHERE t.roll_id = r.roll_id),0) AS ledger FROM rolls r");
      return rows.map((r) => ({ roll: r.roll_id, type: r.type, remain: Number(r.remain), ledger: Math.round(Number(r.ledger) * 1000) / 1000, diff: Math.round((Number(r.remain) - Number(r.ledger)) * 1000) / 1000 })).filter((r) => Math.abs(r.diff) > 0.001);
    },
  },
  {
    key: "open_requisitions", title: "Open requisitions", module: "trims", group: "standard", perm: "trims.view", description: "Trim requisitions that are not closed yet, with what is still to be issued.",
    columns: [{ key: "reqNo", label: "Requisition" }, { key: "job", label: "Job" }, { key: "status", label: "Status" }, { key: "requestedBy", label: "Requested by" }, { key: "created", label: "Created", type: "date" }, { key: "lines", label: "Lines", type: "number", sum: true }, { key: "required", label: "Required", type: "number", sum: true }, { key: "issued", label: "Issued", type: "number", sum: true }],
    filters: [], defaultSort: { key: "created", dir: "asc" },
    async run() {
      const rows = await query("SELECT r.req_no, o.order_no, r.status, r.requested_by, to_char(r.created_at,'YYYY-MM-DD') AS created, COUNT(l.id)::int AS lines, COALESCE(SUM(l.qty_required),0) AS required, COALESCE(SUM(l.qty_issued),0) AS issued FROM requisitions r LEFT JOIN orders o ON o.id = r.order_id LEFT JOIN requisition_lines l ON l.requisition_id = r.id WHERE r.status NOT IN ('closed','cancelled') GROUP BY r.id, o.order_no ORDER BY r.created_at");
      return rows.map((r) => ({ reqNo: r.req_no, job: r.order_no || "", status: r.status, requestedBy: r.requested_by, created: r.created, lines: r.lines, required: Number(r.required), issued: Number(r.issued) }));
    },
  },
  {
    key: "trim_shortages", title: "Trims shortages", module: "trims", group: "standard", perm: "trims.view", description: "Trims the open jobs need that stock plus open orders do not cover, for jobs delivering within the number of days.",
    columns: [{ key: "job", label: "Job" }, { key: "customer", label: "Customer" }, { key: "delivery", label: "Delivery", type: "date" }, { key: "item", label: "Trim" }, { key: "required", label: "Required", type: "number" }, { key: "onHand", label: "On hand", type: "number" }, { key: "onOrder", label: "On order", type: "number" }, { key: "short", label: "Short", type: "number", sum: true }, { key: "notOnOrder", label: "Not on order" }],
    filters: [{ key: "days", label: "Delivering within (days)", type: "text" }], defaultSort: { key: "delivery", dir: "asc" },
    async run(f) {
      const days = Math.max(1, Math.min(365, Number(f.days) || 30));
      const limit = new Date(Date.now() + 2 * 3600 * 1000 + days * 86400000).toISOString().slice(0, 10);
      const jobs = await query("SELECT id FROM orders WHERE COALESCE(dispatched_date,'') = '' AND status NOT ILIKE '%cancel%' AND status NOT ILIKE '%dispatch%' AND COALESCE(delivery_date,'') <> '' AND delivery_date <= $1 ORDER BY delivery_date, id", [limit]);
      const out: any[] = [];
      const many = await requirementsForMany(jobs.map((j) => Number(j.id)));
      for (const j of jobs) { const rq: any = many.get(Number(j.id)); if (!rq) continue; for (const l of rq.lines) if (l.kind !== "fabric" && l.short > 0) out.push({ job: rq.job.orderNo, customer: rq.job.customer, delivery: rq.job.delivery, item: l.description, required: l.required, onHand: l.onHand, onOrder: l.onOrder, short: l.short, notOnOrder: l.onOrder <= 0 ? "Yes" : "" }); }
      return out;
    },
  },
  {
    key: "stock_at_contractors", title: "Stock at contractors", module: "finance", group: "standard", perm: "finance.view", description: "Cut work and trims sent to contractors and not yet back.",
    columns: [{ key: "contractor", label: "Contractor" }, { key: "operation", label: "Operation" }, { key: "job", label: "Job" }, { key: "what", label: "What" }, { key: "qty", label: "Still out", type: "number", sum: true }], filters: [],
    async run() {
      const ops = await query("SELECT o.id, o.op_no, v.name AS vendor, j.order_no FROM cmt_operations o LEFT JOIN vendors v ON v.id = o.vendor_id LEFT JOIN orders j ON j.id = o.order_id WHERE o.status IN ('issued','part_returned') ORDER BY v.name, o.id");
      const out: any[] = [];
      for (const o of ops) { const p = await cmtPosition(Number(o.id)); for (const s of p.rows) if (s.outstanding > 0) out.push({ contractor: o.vendor, operation: o.op_no, job: o.order_no, what: "Garments, size " + s.size, qty: s.outstanding }); }
      const mats = await query("SELECT v.name AS vendor, o.op_no, j.order_no, it.name, l.lot_no, SUM(CASE WHEN m.kind = 'issue' THEN mi.qty ELSE -mi.qty END) AS n FROM cmt_movement_items mi JOIN cmt_movements m ON m.id = mi.movement_id JOIN cmt_operations o ON o.id = m.cmt_op_id LEFT JOIN vendors v ON v.id = o.vendor_id LEFT JOIN orders j ON j.id = o.order_id LEFT JOIN items it ON it.id = mi.item_id LEFT JOIN material_lots l ON l.id = mi.lot_id GROUP BY v.name, o.op_no, j.order_no, it.name, l.lot_no HAVING SUM(CASE WHEN m.kind = 'issue' THEN mi.qty ELSE -mi.qty END) > 0");
      for (const m of mats) out.push({ contractor: m.vendor, operation: m.op_no, job: m.order_no, what: m.name + " lot " + m.lot_no, qty: Number(m.n) });
      return out;
    },
  },
  {
    key: "fg_stock", title: "Finished goods by SKU", module: "fg", group: "standard", perm: "fg.view", description: "Finished goods on hand by SKU: firsts, seconds, what is allocated and what is free to sell.",
    columns: [{ key: "sku", label: "SKU" }, { key: "style", label: "Style" }, { key: "colour", label: "Colour" }, { key: "size", label: "Size" }, { key: "firsts", label: "Firsts", type: "number", sum: true }, { key: "seconds", label: "Seconds", type: "number", sum: true }, { key: "allocated", label: "Allocated", type: "number", sum: true }, { key: "ats", label: "Free to sell", type: "number", sum: true }, { key: "value", label: "Value", type: "money", sum: true }],
    filters: [], defaultSort: { key: "sku", dir: "asc" },
    async run() {
      const rows = await query(`SELECT s.sku_code, st.style_no, COALESCE(cw.name, cw.code, '') AS colour, s.size, s.cost_price, COALESCE(SUM(t.qty) FILTER (WHERE t.grade = 'first'),0)::int AS firsts, COALESCE(SUM(t.qty) FILTER (WHERE t.grade = 'second'),0)::int AS seconds, (SELECT COALESCE(SUM(a.qty),0)::int FROM allocations a WHERE a.sku_id = s.id) AS allocated
        FROM skus s JOIN stock_txns t ON t.sku_id = s.id LEFT JOIN styles st ON st.id = s.style_id LEFT JOIN style_colourways cw ON cw.id = NULLIF(s.colourway_id,'') GROUP BY s.id, st.style_no, cw.name, cw.code HAVING COALESCE(SUM(t.qty),0) <> 0 ORDER BY s.sku_code`);
      return rows.map((r) => ({ sku: r.sku_code, style: r.style_no, colour: r.colour, size: r.size, firsts: r.firsts, seconds: r.seconds, allocated: r.allocated, ats: Math.max(0, r.firsts - r.allocated), value: r.cost_price === null ? null : r2((r.firsts + r.seconds) * Number(r.cost_price)) }));
    },
  },
  {
    key: "ats", title: "Available to sell, by SKU", module: "sales", group: "standard", perm: "sales.view", description: "Where sales orders ask for more than is free to sell: ordered and not yet shipped, against firsts on hand less allocations.",
    columns: [{ key: "sku", label: "SKU" }, { key: "customer", label: "Customer" }, { key: "so", label: "Sales order" }, { key: "open", label: "Open on orders", type: "number", sum: true }, { key: "ats", label: "Free to sell", type: "number" }, { key: "shortfall", label: "Shortfall", type: "number", sum: true }], filters: [], defaultSort: { key: "shortfall", dir: "desc" },
    async run() {
      const rows = await query(`SELECT k.sku_code, c.name AS customer, so.so_no, l.qty_ordered - l.qty_shipped AS open, l.qty_allocated,
          GREATEST(0, COALESCE((SELECT SUM(t.qty) FROM stock_txns t WHERE t.sku_id = k.id AND t.grade = 'first'),0) - COALESCE((SELECT SUM(a.qty) FROM allocations a WHERE a.sku_id = k.id),0)) AS ats
        FROM sales_order_lines l JOIN sales_orders so ON so.id = l.sales_order_id JOIN skus k ON k.id = l.sku_id LEFT JOIN customers c ON c.id = so.customer_id WHERE so.status NOT IN ('cancelled','closed','shipped','invoiced') AND l.qty_ordered > l.qty_shipped ORDER BY so.so_no, k.sku_code`);
      return rows.map((r) => ({ sku: r.sku_code, customer: r.customer, so: r.so_no, open: Number(r.open), ats: Number(r.ats), shortfall: Math.max(0, Number(r.open) - Number(r.qty_allocated) - Number(r.ats)) }));
    },
  },
  {
    key: "so_status", title: "Sales order status", module: "sales", group: "standard", perm: "sales.view", description: "Every sales order with what is allocated, picked, shipped and invoiced.",
    columns: [{ key: "so", label: "Order" }, { key: "customer", label: "Customer" }, { key: "po", label: "Customer PO" }, { key: "job", label: "Job" }, { key: "status", label: "Status" }, { key: "required", label: "Required", type: "date" }, { key: "ordered", label: "Ordered", type: "number", sum: true }, { key: "allocated", label: "Allocated", type: "number", sum: true }, { key: "picked", label: "Picked", type: "number", sum: true }, { key: "shipped", label: "Shipped", type: "number", sum: true }, { key: "invoiced", label: "Invoiced", type: "number", sum: true }, { key: "value", label: "Value", type: "money", sum: true }],
    filters: [{ key: "status", label: "Status", type: "text" }], defaultSort: { key: "so", dir: "desc" },
    async run(f) {
      const rows = await query(`SELECT so.so_no, c.name AS customer, so.customer_po, j.order_no, so.status, to_char(so.required_by,'YYYY-MM-DD') AS required, COALESCE(SUM(l.qty_ordered),0)::int AS ordered, COALESCE(SUM(l.qty_allocated),0)::int AS allocated, COALESCE(SUM(l.qty_picked),0)::int AS picked, COALESCE(SUM(l.qty_shipped),0)::int AS shipped, COALESCE(SUM(l.qty_invoiced),0)::int AS invoiced, COALESCE(SUM(l.qty_ordered * l.unit_price),0) AS value
        FROM sales_orders so LEFT JOIN customers c ON c.id = so.customer_id LEFT JOIN orders j ON j.id = so.order_id LEFT JOIN sales_order_lines l ON l.sales_order_id = so.id WHERE ($1 = '' OR so.status = $1) GROUP BY so.id, c.name, j.order_no ORDER BY so.id DESC`, [f.status || ""]);
      return rows.map((r) => ({ so: r.so_no, customer: r.customer, po: r.customer_po, job: r.order_no || "", status: r.status, required: r.required, ordered: r.ordered, allocated: r.allocated, picked: r.picked, shipped: r.shipped, invoiced: r.invoiced, value: r2(Number(r.value)) }));
    },
  },
  {
    key: "shipments", title: "Shipments", module: "fg", group: "standard", perm: "fg.view", description: "Every shipment with its carrier, cartons and units.",
    columns: [{ key: "ship", label: "Shipment" }, { key: "customer", label: "Customer" }, { key: "carrier", label: "Carrier" }, { key: "vehicle", label: "Vehicle" }, { key: "dc", label: "DC booking" }, { key: "status", label: "Status" }, { key: "shippedAt", label: "Shipped" }, { key: "cartons", label: "Cartons", type: "number", sum: true }, { key: "units", label: "Units", type: "number", sum: true }, { key: "pod", label: "POD" }],
    filters: [{ key: "status", label: "Status", type: "text" }, ...FROM_TO], defaultSort: { key: "ship", dir: "desc" },
    async run(f) {
      const rows = await query(`SELECT s.ship_no, c.name AS customer, s.carrier, s.vehicle_reg, s.dc_booking_ref, s.status, to_char(s.shipped_at,'YYYY-MM-DD HH24:MI') AS shipped, s.pod_ref, (SELECT COUNT(*)::int FROM cartons ct WHERE ct.shipment_id = s.id) AS cartons, (SELECT COALESCE(SUM(cl.qty),0)::int FROM carton_lines cl JOIN cartons ct ON ct.id = cl.carton_id WHERE ct.shipment_id = s.id) AS units
        FROM shipments s LEFT JOIN customers c ON c.id = s.customer_id WHERE ($1 = '' OR s.status = $1) AND s.created_at::date >= $2::date AND s.created_at::date <= $3::date ORDER BY s.id DESC`, [f.status || "", dflt(f, "from", "2000-01-01"), dflt(f, "to", "2999-12-31")]);
      return rows.map((r) => ({ ship: r.ship_no, customer: r.customer, carrier: r.carrier, vehicle: r.vehicle_reg, dc: r.dc_booking_ref, status: r.status, shippedAt: r.shipped || "", cartons: r.cartons, units: r.units, pod: r.pod_ref }));
    },
  },
  { key: "ar_aged", title: "Receivables aged", module: "finance", group: "standard", perm: "finance.view", description: "Unpaid customer invoices by days past the due date.", columns: AGE_COLS, filters: [{ key: "asOf", label: "As at", type: "date" }], defaultSort: { key: "daysOverdue", dir: "desc" }, async run(f) { return agedRows("out", dflt(f, "asOf", saToday())); } },
  { key: "ap_aged", title: "Payables aged", module: "finance", group: "standard", perm: "finance.view", description: "Unpaid supplier and contractor bills by days past the due date.", columns: AGE_COLS, filters: [{ key: "asOf", label: "As at", type: "date" }], defaultSort: { key: "daysOverdue", dir: "desc" }, async run(f) { return agedRows("in", dflt(f, "asOf", saToday())); } },
  {
    key: "unmatched_bills", title: "Unmatched and disputed bills", module: "finance", group: "standard", perm: "finance.view", description: "Supplier bills still waiting for approval: matched and not yet approved, or held as disputed with the reason.",
    columns: [{ key: "bill", label: "Bill" }, { key: "supplier", label: "Supplier" }, { key: "reference", label: "Their invoice" }, { key: "date", label: "Date", type: "date" }, { key: "status", label: "Status" }, { key: "reason", label: "Why held" }, { key: "note", label: "Detail" }, { key: "total", label: "Total", type: "money", sum: true }], filters: [], defaultSort: { key: "date", dir: "asc" },
    async run() {
      const rows = await query("SELECT i.inv_no, v.name, i.reference, to_char(i.date,'YYYY-MM-DD') AS date, i.status, rc.name AS reason, i.dispute_note, i.total FROM invoices i LEFT JOIN vendors v ON v.id = i.counterparty_id LEFT JOIN reason_codes rc ON rc.id = i.dispute_reason_id WHERE i.direction = 'in' AND i.kind IN ('vendor','contractor') AND i.status IN ('matched','disputed') ORDER BY i.date");
      return rows.map((r) => ({ bill: r.inv_no, supplier: r.name, reference: r.reference, date: r.date, status: r.status, reason: r.reason || "", note: r.dispute_note, total: r2(Number(r.total)) }));
    },
  },
  {
    key: "aftercost_variance", title: "After-costing variance", module: "finance", group: "standard", perm: "finance.view", description: "Each job with an actual cost: costed less actual, in total and by bucket (negative is over cost).",
    columns: [{ key: "job", label: "Job" }, { key: "customer", label: "Customer" }, { key: "style", label: "Style" }, { key: "source", label: "Costed from" }, { key: "costed", label: "Costed", type: "money", sum: true }, { key: "actual", label: "Actual", type: "money", sum: true }, { key: "variance", label: "Variance", type: "money", sum: true }, { key: "fabric", label: "Fabric", type: "money", sum: true }, { key: "trims", label: "Trims", type: "money", sum: true }, { key: "cmt", label: "CMT", type: "money", sum: true }, { key: "other", label: "Other", type: "money", sum: true }, { key: "rejects", label: "Rejects", type: "money", sum: true }, { key: "revenue", label: "Invoiced", type: "money", sum: true }, { key: "marginPct", label: "Margin", type: "pct" }],
    filters: [], defaultSort: { key: "variance", dir: "asc" },
    async run() {
      const jobs = await query("SELECT id FROM orders WHERE proposal_id IS NOT NULL OR style_id IS NOT NULL ORDER BY id");
      const out: any[] = [];
      const manyAc = await afterCostMany(jobs.map((j) => Number(j.id))); for (const j of jobs) { const a = manyAc.get(Number(j.id)); if (!a) continue; if (!a.buckets.some((b) => b.captured && (b.actual || 0) > 0)) continue; const v = (k: string) => (a.buckets.find((b) => b.bucket === k) || { variance: null }).variance; out.push({ job: a.orderNo, customer: a.customer, style: a.style, source: a.costedSource, costed: a.costedCaptured, actual: a.actualTotal, variance: a.variance, fabric: v("fabric"), trims: v("trims"), cmt: v("cmt"), other: v("other"), rejects: v("rejects"), revenue: a.revenue, marginPct: a.marginPct }); }
      return out;
    },
  },
  {
    key: "supplier_scorecard", title: "Supplier scorecard", module: "purchasing", group: "standard", perm: "purchasing.view", description: "Each supplier: orders, value, how much of what was ordered has arrived, and how many of its bills were disputed.",
    columns: [{ key: "supplier", label: "Supplier" }, { key: "kind", label: "Kind" }, { key: "pos", label: "Orders", type: "number", sum: true }, { key: "value", label: "Ordered value", type: "money", sum: true }, { key: "receivedPct", label: "Received", type: "pct" }, { key: "bills", label: "Bills", type: "number", sum: true }, { key: "disputed", label: "Disputed", type: "number", sum: true }, { key: "disputedPct", label: "Disputed %", type: "pct" }], filters: [], defaultSort: { key: "value", dir: "desc" },
    async run() {
      const rows = await query(`SELECT v.name, v.kind, COUNT(DISTINCT p.id)::int AS pos, COALESCE(SUM(l.qty_ordered * l.unit_price),0) AS value, COALESCE(SUM(l.qty_ordered),0) AS ordered, COALESCE(SUM(LEAST(l.qty_received, l.qty_ordered)),0) AS received,
          (SELECT COUNT(*)::int FROM invoices i WHERE i.counterparty_id = v.id AND i.direction = 'in' AND i.kind IN ('vendor','contractor') AND i.status <> 'void') AS bills,
          (SELECT COUNT(*)::int FROM invoices i WHERE i.counterparty_id = v.id AND i.direction = 'in' AND i.kind IN ('vendor','contractor') AND i.status <> 'void' AND (i.status = 'disputed' OR i.dispute_reason_id <> '')) AS disputed
        FROM vendors v LEFT JOIN purchase_orders p ON p.vendor_id = v.id AND p.status <> 'cancelled' LEFT JOIN purchase_order_lines l ON l.po_id = p.id WHERE v.kind <> 'CMT' GROUP BY v.id ORDER BY v.name`);
      return rows.map((r) => ({ supplier: r.name, kind: r.kind, pos: r.pos, value: r2(Number(r.value)), receivedPct: Number(r.ordered) > 0 ? Math.round((Number(r.received) / Number(r.ordered)) * 1000) / 10 : null, bills: r.bills, disputed: r.disputed, disputedPct: r.bills > 0 ? Math.round((r.disputed / r.bills) * 1000) / 10 : null }));
    },
  },
  {
    key: "contractor_scorecard", title: "Contractor scorecard", module: "finance", group: "standard", perm: "finance.view", description: "Each contractor: units sent, perfects and rejects back, the reject rate, what was billed, and the rate against our own minute rate.",
    columns: [{ key: "contractor", label: "Contractor" }, { key: "ops", label: "Operations", type: "number", sum: true }, { key: "sent", label: "Sent", type: "number", sum: true }, { key: "perfects", label: "Perfects back", type: "number", sum: true }, { key: "rejects", label: "Rejects", type: "number", sum: true }, { key: "rejectPct", label: "Reject %", type: "pct" }, { key: "billed", label: "Billed (ex VAT)", type: "money", sum: true }, { key: "disputedBills", label: "Disputed bills", type: "number", sum: true }], filters: [], defaultSort: { key: "billed", dir: "desc" },
    async run() {
      const ops = await query("SELECT o.id, o.vendor_id, v.name FROM cmt_operations o LEFT JOIN vendors v ON v.id = o.vendor_id WHERE o.status <> 'cancelled' ORDER BY v.name");
      const by = new Map<string, any>();
      for (const o of ops) { const p = await cmtPosition(Number(o.id)); const g = by.get(o.vendor_id) || { vendorId: o.vendor_id, contractor: o.name, ops: 0, sent: 0, perfects: 0, rejects: 0 }; g.ops += 1; g.sent += p.issued; g.perfects += p.perfects; g.rejects += p.rejects; by.set(o.vendor_id, g); }
      const out: any[] = [];
      for (const g of by.values()) {
        const b = await query("SELECT COALESCE(SUM(subtotal),0) AS v, COUNT(*) FILTER (WHERE status = 'disputed')::int AS d FROM invoices WHERE counterparty_id = $1 AND kind = 'contractor' AND status <> 'void'", [g.vendorId]);
        out.push({ contractor: g.contractor, ops: g.ops, sent: g.sent, perfects: g.perfects, rejects: g.rejects, rejectPct: g.perfects + g.rejects > 0 ? Math.round((g.rejects / (g.perfects + g.rejects)) * 1000) / 10 : null, billed: r2(Number(b[0].v)), disputedBills: b[0].d });
      }
      return out;
    },
  },
  {
    key: "otif", title: "On time and in full, by customer", module: "fg", group: "standard", perm: "fg.view", description: "Orders shipped, how many were shipped by the required date, how many were shipped in full, and both.",
    columns: [{ key: "customer", label: "Customer" }, { key: "orders", label: "Orders shipped", type: "number", sum: true }, { key: "onTime", label: "On time", type: "number", sum: true }, { key: "inFull", label: "In full", type: "number", sum: true }, { key: "both", label: "Both", type: "number", sum: true }, { key: "onTimePct", label: "On time %", type: "pct" }, { key: "inFullPct", label: "In full %", type: "pct" }, { key: "otifPct", label: "OTIF %", type: "pct" }], filters: [], defaultSort: { key: "customer", dir: "asc" },
    async run() {
      const rows = await query(`SELECT cu.name AS customer, count(*)::int AS orders,
          count(*) FILTER (WHERE (SELECT max(s.shipped_at)::date FROM shipments s WHERE s.sales_order_ids @> to_jsonb(so.id) AND s.status <> 'planned') <= so.required_by OR so.required_by IS NULL)::int AS on_time,
          count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM sales_order_lines l WHERE l.sales_order_id = so.id AND l.qty_shipped < l.qty_ordered))::int AS in_full,
          count(*) FILTER (WHERE ((SELECT max(s.shipped_at)::date FROM shipments s WHERE s.sales_order_ids @> to_jsonb(so.id) AND s.status <> 'planned') <= so.required_by OR so.required_by IS NULL) AND NOT EXISTS (SELECT 1 FROM sales_order_lines l WHERE l.sales_order_id = so.id AND l.qty_shipped < l.qty_ordered))::int AS both
        FROM sales_orders so JOIN customers cu ON cu.id = so.customer_id WHERE so.status IN ('shipped','invoiced','closed','part_shipped') GROUP BY cu.name ORDER BY cu.name`);
      const p = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);
      return rows.map((r) => ({ customer: r.customer, orders: r.orders, onTime: r.on_time, inFull: r.in_full, both: r.both, onTimePct: p(r.on_time, r.orders), inFullPct: p(r.in_full, r.orders), otifPct: p(r.both, r.orders) }));
    },
  },
  {
    key: "jobs_at_risk", title: "Jobs at risk", module: "jobs", group: "insight", perm: "jobs.view", description: "Open jobs predicted to be late or close to it, with the cause and who should act (the same list as Jobs at risk).",
    columns: [{ key: "job", label: "Job" }, { key: "customer", label: "Customer" }, { key: "style", label: "Style" }, { key: "delivery", label: "Delivery", type: "date" }, { key: "predicted", label: "Predicted", type: "date" }, { key: "daysLate", label: "Days late", type: "number" }, { key: "risk", label: "Risk" }, { key: "cause", label: "Cause" }, { key: "owner", label: "Owner" }, { key: "method", label: "Method" }], filters: [{ key: "margin", label: "At-risk margin (days)", type: "text" }], defaultSort: { key: "daysLate", dir: "desc" },
    async run(f) { const d = await jobsAtRiskData(f.margin); return d.rows.map((r: any) => ({ job: r.orderNo, customer: r.customer, style: r.style, delivery: r.delivery, predicted: r.predicted, daysLate: r.daysLate, risk: r.risk, cause: r.causeLabel, owner: r.owner, method: r.method })); },
  },
  {
    key: "prediction_accuracy", title: "Prediction accuracy", module: "jobs", group: "insight", perm: "jobs.view", description: "For jobs already dispatched: the prediction made at least a week before, against the real dispatch date.",
    columns: [{ key: "job", label: "Job" }, { key: "customer", label: "Customer" }, { key: "predicted", label: "Predicted", type: "date" }, { key: "dispatched", label: "Dispatched", type: "date" }, { key: "errorDays", label: "Error (days)", type: "number" }], filters: [], defaultSort: { key: "dispatched", dir: "desc" },
    async run() { const d = await predictionAccuracyData(); return d.rows.map((r: any) => ({ job: r.orderNo, customer: r.customer, predicted: r.predicted, dispatched: r.dispatched, errorDays: r.errorDays })); },
  },
];

async function po(f: Record<string, string>, product: boolean) {
  const rows = await query(`SELECT p.po_no, v.name AS vendor, p.kind, p.status, to_char(p.po_date,'YYYY-MM-DD') AS po_date, to_char(p.due,'YYYY-MM-DD') AS due, COUNT(l.id)::int AS lines, COALESCE(SUM(l.qty_ordered),0) AS ordered, COALESCE(SUM(l.qty_received),0) AS received, COALESCE(SUM(l.qty_ordered * l.unit_price),0) AS value
    FROM purchase_orders p LEFT JOIN vendors v ON v.id = p.vendor_id LEFT JOIN purchase_order_lines l ON l.po_id = p.id WHERE (p.kind = 'product') = $1 AND ($2 = '' OR p.status = $2) AND p.po_date >= $3::date AND p.po_date <= $4::date GROUP BY p.id, v.name ORDER BY p.id DESC`, [product, f.status || "", dflt(f, "from", "2000-01-01"), dflt(f, "to", "2999-12-31")]);
  return rows.map((r) => ({ poNo: r.po_no, vendor: r.vendor, kind: r.kind, status: r.status, poDate: r.po_date, due: r.due, lines: r.lines, ordered: Number(r.ordered), received: Number(r.received), value: r2(Number(r.value)) }));
}
