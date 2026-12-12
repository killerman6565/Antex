import { Router, type IRouter } from "express";
import { timingSafeEqual } from "node:crypto";
import { query, readOnly } from "../lib/pg";
import { audit } from "../lib/audit";
import { REGISTRY, byKey, runReport } from "../reports/index";
import { afterCost } from "../finance/aftercost";
import { jobsAtRiskData } from "../om/prediction";
import { schedules } from "../om/cpSync";
import { text, fail, bad, missing } from "../purchasing/util";

// A read-only endpoint for an AI assistant (or any script) to ask what the system knows: the catalogue of reports, run one, or fetch one thing by its reference. Reasons are in
// the data, so "why was job X late" has an answer. Guarded by a bearer token in AI_API_TOKEN (switched off when it is not set), not by sign-in. Everything runs through the
// read-only database pool, so it cannot change data. An MCP wrapper is a follow-on.
const router: IRouter = Router();

router.use((req, res, next) => {
  const want = process.env.AI_API_TOKEN || "";
  if (!want || want.length < 16) { res.status(503).json({ error: "The AI endpoint is switched off. Set AI_API_TOKEN (at least 16 characters) to turn it on." }); return; }
  const got = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(got), b = Buffer.from(want);
  if (a.length !== b.length || !timingSafeEqual(a, b)) { res.status(401).json({ error: "A valid bearer token is needed." }); return; }
  readOnly(async () => { next(); }).catch(() => undefined);
});

const ENTITIES = [
  { type: "job", by: "job number (order_no)", example: "HW-26-1049", gives: "the job, its steps with late reasons and owners, date changes with reasons, the prediction and its cause, sales orders, shipments, invoices and after-costing" },
  { type: "po", by: "PO or PPO number", example: "PO-00002", gives: "the order, its lines and what was received and invoiced" },
  { type: "so", by: "sales order number", example: "SO-00001", gives: "the order, its lines, picks and shipments" },
  { type: "invoice", by: "invoice or bill number", example: "INV-00001", gives: "the invoice, its lines, payments and credit notes, and why a bill was held" },
  { type: "shipment", by: "shipment number", example: "SH-00001", gives: "the shipment, its cartons and the sales orders" },
  { type: "style", by: "style number", example: "Hi-Vis Bomber", gives: "the style, its colours and its jobs" },
];

router.get("/catalogue", async (_req, res) => {
  try { res.json({ about: "Read-only. POST /api/ai/report/:key runs a report; GET /api/ai/entity/:type/:ref fetches one thing.", reports: REGISTRY.map((r) => ({ key: r.key, title: r.title, module: r.module, group: r.group, description: r.description, columns: r.columns.map((c) => ({ key: c.key, label: c.label, type: c.type || "text" })), filters: r.filters })), entities: ENTITIES }); } catch (e) { fail(res, e); }
});
// Proof that the pool refuses writes: a CREATE inside it must fail.
router.get("/health", async (_req, res) => {
  let readOnlyHolds = false;
  try { await query("CREATE TEMP TABLE ai_write_probe (x int)"); } catch (e: any) { readOnlyHolds = /read-only/i.test(String(e.message)); }
  res.json({ ok: true, readOnly: readOnlyHolds, reports: REGISTRY.length });
});

router.post("/report/:key", async (req, res) => {
  try {
    const rep = byKey(String(req.params.key));
    if (!rep) throw missing("Report");
    const b = req.body || {};
    const limit = Math.max(1, Math.min(1000, Number(b.limit) || 200));
    const out = await runReport(rep, { filters: b.filters || {}, q: b.q, sort: b.sort, groupBy: b.groupBy, page: 1, pageSize: limit });
    await audit(req, "ai_read", "report", rep.key, null, { rows: out.rows.length });
    res.json({ key: out.key, title: out.title, columns: out.columns, total: out.total, returned: out.rows.length, totals: out.totals, groups: out.groups, rows: out.rows });
  } catch (e) { fail(res, e); }
});

router.get("/entity/:type/:ref", async (req, res) => {
  try {
    const type = String(req.params.type), ref = text(req.params.ref, 80);
    const out = await entityOf(type, ref);
    await audit(req, "ai_read", type, ref);
    res.json(out);
  } catch (e) { fail(res, e); }
});

export async function entityOf(type: string, ref: string): Promise<any> {
  if (type === "job") return jobEntity(ref);
  if (type === "po") return poEntity(ref);
  if (type === "so") return soEntity(ref);
  if (type === "invoice") return invoiceEntity(ref);
  if (type === "shipment") return shipmentEntity(ref);
  if (type === "style") return styleEntity(ref);
  throw bad("Unknown type. The types are " + ENTITIES.map((e) => e.type).join(", ") + ".");
}
async function jobEntity(ref: string) {
  const o = (await query("SELECT * FROM orders WHERE order_no = $1 OR id::text = $1 ORDER BY (order_no = $1) DESC LIMIT 1", [ref]))[0];
  if (!o) throw missing("Job");
  const id = String(o.id);
  const steps = (await schedules()).filter((s) => s.orderId === id);
  const details = await query("SELECT d.step_key, d.late_reason, d.late_notes, d.assigned_to, s.name FROM cp_step_details d LEFT JOIN cp_steps s ON s.key = d.step_key WHERE d.order_id = $1 AND COALESCE(d.late_reason,'') <> ''", [id]);
  const changes = await query("SELECT to_char(c.changed_at,'YYYY-MM-DD') AS at, c.old_date, c.new_date, c.reason, c.notes, c.changed_by, c.internal FROM order_date_changes c WHERE c.order_id = $1 ORDER BY c.id", [id]);
  const risk = (await jobsAtRiskData(3)).rows.find((r: any) => String(r.orderId) === id) || null;
  const pred = (await query("SELECT predicted, method, confidence, cause, days_late FROM prediction_log WHERE order_id = $1 ORDER BY id DESC LIMIT 1", [o.id]))[0] || null;
  const sos = await query("SELECT so_no, status, customer_po FROM sales_orders WHERE order_id = $1", [o.id]);
  const ships = await query("SELECT DISTINCT s.ship_no, s.status, to_char(s.shipped_at,'YYYY-MM-DD') AS shipped FROM shipments s JOIN sales_orders so ON s.sales_order_ids @> to_jsonb(so.id) WHERE so.order_id = $1", [o.id]);
  const invs = await query("SELECT DISTINCT i.inv_no, i.status, i.total FROM invoices i WHERE i.order_id = $1 OR i.shipment_id IN (SELECT c.shipment_id FROM cartons c JOIN fg_picks p ON p.id = c.pick_id JOIN sales_orders so ON so.id = p.sales_order_id WHERE so.order_id = $1)", [o.id]);
  const late = steps.filter((s) => !s.actualDate && s.daysOverdue > 0);
  return {
    type: "job", job: { id: o.id, jobNo: o.order_no, customer: o.client, style: o.style_name, status: o.status, jobStatus: o.job_status, deliveryDate: o.delivery_date, projectedDate: o.projected_date, dispatchedDate: o.dispatched_date, ordered: o.ordered_quantity, cut: o.cut_quantity, dispatched: o.dispatched_quantity, lateReason: o.late_reason },
    whyLate: {
      overdueSteps: late.map((s) => ({ step: s.stepName, target: s.targetDate, daysOverdue: s.daysOverdue, owner: s.assignedTo || s.ownerRole })),
      reasonsGiven: details.map((d) => ({ step: d.name || d.step_key, reason: d.late_reason, notes: d.late_notes, assignedTo: d.assigned_to })),
      deliveryDateChanges: changes.map((c) => ({ on: c.at, from: c.old_date, to: c.new_date, reason: c.reason, notes: c.notes, by: c.changed_by, internal: c.internal })),
      prediction: risk ? { predicted: risk.predicted, daysLate: risk.daysLate, cause: risk.causeLabel, owner: risk.owner, method: risk.method, note: risk.note } : pred ? { predicted: pred.predicted, daysLate: pred.days_late, cause: pred.cause, method: pred.method } : null,
    },
    salesOrders: sos, shipments: ships, invoices: invs, afterCosting: await afterCost(Number(o.id)).then((a) => ({ costedFrom: a.costedFrom, costed: a.costedCaptured, actual: a.actualTotal, variance: a.variance, buckets: a.buckets.map((b) => ({ bucket: b.label, costed: b.costed, actual: b.actual, variance: b.variance, cause: b.cause })) })).catch(() => null),
  };
}
async function poEntity(ref: string) {
  const p = (await query("SELECT p.*, v.name AS vendor FROM purchase_orders p LEFT JOIN vendors v ON v.id = p.vendor_id WHERE p.po_no = $1", [ref]))[0];
  if (!p) throw missing("Order");
  const lines = await query("SELECT l.line_no, l.description, l.colour, l.size, l.qty_ordered, l.qty_received, l.qty_invoiced, l.unit_price, to_char(l.due,'YYYY-MM-DD') AS due FROM purchase_order_lines l WHERE l.po_id = $1 ORDER BY l.line_no", [p.id]);
  return { type: "po", po: { poNo: p.po_no, kind: p.kind, vendor: p.vendor, status: p.status, due: p.due, extendedDue: p.ext_due, approvedBy: p.approved_by }, lines };
}
async function soEntity(ref: string) {
  const o = (await query("SELECT so.*, c.name AS customer, j.order_no AS job FROM sales_orders so LEFT JOIN customers c ON c.id = so.customer_id LEFT JOIN orders j ON j.id = so.order_id WHERE so.so_no = $1", [ref]))[0];
  if (!o) throw missing("Sales order");
  const lines = await query("SELECT k.sku_code, l.qty_ordered, l.qty_allocated, l.qty_picked, l.qty_shipped, l.qty_invoiced, l.unit_price FROM sales_order_lines l JOIN skus k ON k.id = l.sku_id WHERE l.sales_order_id = $1 ORDER BY k.sku_code", [o.id]);
  return { type: "so", order: { soNo: o.so_no, customer: o.customer, customerPo: o.customer_po, job: o.job, status: o.status, requiredBy: o.required_by }, lines };
}
async function invoiceEntity(ref: string) {
  const i = (await query("SELECT i.*, COALESCE(c.name, v.name) AS party, rc.name AS dispute FROM invoices i LEFT JOIN customers c ON (i.counterparty_type = 'customer' AND c.id = i.counterparty_id) LEFT JOIN vendors v ON (i.counterparty_type = 'vendor' AND v.id = i.counterparty_id) LEFT JOIN reason_codes rc ON rc.id = i.dispute_reason_id WHERE i.inv_no = $1", [ref]))[0];
  if (!i) throw missing("Invoice");
  const lines = await query("SELECT description, qty, unit_price, vat_code, amount, exp_qty, exp_price, match_note FROM invoice_lines WHERE invoice_id = $1 ORDER BY line_no", [i.id]);
  const pays = await query("SELECT pay_no, to_char(date,'YYYY-MM-DD') AS date, amount, method FROM payments WHERE invoice_id = $1 ORDER BY id", [i.id]);
  return { type: "invoice", invoice: { invNo: i.inv_no, direction: i.direction, kind: i.kind, party: i.party, status: i.status, date: i.date, due: i.due_date, total: i.total, reference: i.reference, whyHeld: i.dispute || "", heldDetail: i.dispute_note }, lines, payments: pays };
}
async function shipmentEntity(ref: string) {
  const s = (await query("SELECT s.*, c.name AS customer FROM shipments s LEFT JOIN customers c ON c.id = s.customer_id WHERE s.ship_no = $1", [ref]))[0];
  if (!s) throw missing("Shipment");
  const cartons = await query("SELECT c.carton_no, c.weight_kg, (SELECT COALESCE(SUM(qty),0)::int FROM carton_lines WHERE carton_id = c.id) AS units FROM cartons c WHERE c.shipment_id = $1 ORDER BY c.id", [s.id]);
  return { type: "shipment", shipment: { shipNo: s.ship_no, customer: s.customer, status: s.status, carrier: s.carrier, dcBooking: s.dc_booking_ref, shippedAt: s.shipped_at, signedBy: s.signed_by, pod: s.pod_ref }, cartons };
}
async function styleEntity(ref: string) {
  const s = (await query("SELECT s.*, c.name AS customer FROM styles s LEFT JOIN customers c ON c.id = s.customer_id WHERE lower(s.style_no) = lower($1) OR lower(s.name) = lower($1) LIMIT 1", [ref]))[0];
  if (!s) throw missing("Style");
  const colours = await query("SELECT code, name FROM style_colourways WHERE style_id = $1 ORDER BY position", [s.id]);
  const jobs = await query("SELECT order_no, status, ordered_quantity, delivery_date FROM orders WHERE style_id = $1 ORDER BY id DESC LIMIT 20", [s.id]);
  return { type: "style", style: { styleNo: s.style_no, name: s.name, customer: s.customer, status: s.status, smv: s.smv }, colours, jobs };
}

export default router;
