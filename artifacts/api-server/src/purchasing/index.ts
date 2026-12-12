import { Router, type IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { audit } from "../lib/audit";
import { nextDocNo } from "../lib/docNumbers";
import { vendorIdFor } from "../ref/resolve";
import { newId } from "../ref/store";
import { postTxn, itemIdByCode, itemIdForFabric } from "../stock/ledger";
import { receiveFabric, receiveLot, checkRolls, type ReceiptLine } from "./receive";
import { createAsn } from "./asn";
import { requirementsFor } from "./requirements";
import { saToday, isDay, text, num, fail, bad, missing, dmy, round2, type Q } from "./util";
import { receivingsDb } from "../lib/stores/index.js";

// Purchasing: vendors, purchase orders (materials, trims, services) and production POs, the requirements per job, ASNs and goods received (GRV).
// Mounted at /api/purchasing. Reading needs purchasing.view, changing purchasing.edit, approving po.approve, receiving stock.receive (everyone passes in the demo).
const router: IRouter = Router();
const view = requirePerm("purchasing.view");
const edit = requirePerm("purchasing.edit");
const approve = requirePerm("po.approve");

const KINDS = ["material", "trim", "product", "service"];
const ITEM_KINDS = ["fabric", "trim", "packaging", "service", "spare"];

// ---- the PO as the screens see it ----

function totalsOf(lines: any[], vatRate: number) {
  const goods = lines.reduce((a, l) => a + Number(l.qty_ordered) * Number(l.unit_price), 0);
  const landed = lines.reduce((a, l) => a + Number(l.qty_ordered) * Number(l.landed_extra_per_unit || 0), 0);
  const vat = Math.round((goods + landed) * vatRate) / 100;
  const r = round2;
  return { goods: r(goods), landed: r(landed), vat: r(vat), total: r(goods + landed + vat), received: r(lines.reduce((a, l) => a + Number(l.qty_received) * (Number(l.unit_price) + Number(l.landed_extra_per_unit || 0)), 0)) };
}

const lineOut = (l: any) => ({
  id: l.id, lineNo: l.line_no, itemId: l.item_id, itemCode: l.item_code || "", itemName: l.item_name || "", itemKind: l.item_kind || "", description: l.description, colour: l.colour, size: l.size,
  qtyOrdered: l.qty_ordered, uom: l.uom, unitPrice: l.unit_price, landedExtraPerUnit: l.landed_extra_per_unit, qtyReceived: l.qty_received, qtyInvoiced: l.qty_invoiced,
  due: l.due, orderId: l.order_id, orderNo: l.order_no || "", status: l.status, lineTotal: Math.round(Number(l.qty_ordered) * (Number(l.unit_price) + Number(l.landed_extra_per_unit || 0)) * 100) / 100,
});

const HEADER = "SELECT p.*, to_char(p.po_date,'YYYY-MM-DD') AS po_date_s, to_char(p.due,'YYYY-MM-DD') AS due_s, to_char(p.ext_due,'YYYY-MM-DD') AS ext_due_s, to_char(p.ship,'YYYY-MM-DD') AS ship_s, to_char(p.ext_ship,'YYYY-MM-DD') AS ext_ship_s, v.name AS vendor_name, v.code AS vendor_code, o.order_no FROM purchase_orders p LEFT JOIN vendors v ON v.id = p.vendor_id LEFT JOIN orders o ON o.id = p.order_id";
const LINES = "SELECT l.*, to_char(l.due,'YYYY-MM-DD') AS due, i.code AS item_code, i.name AS item_name, i.kind AS item_kind, o.order_no FROM purchase_order_lines l LEFT JOIN items i ON i.id = l.item_id LEFT JOIN orders o ON o.id = l.order_id";

const headOut = (p: any, lines: any[]) => ({
  id: p.id, poNo: p.po_no, kind: p.kind, vendorId: p.vendor_id, vendorName: p.vendor_name || "", vendorCode: p.vendor_code || "", warehouseId: p.warehouse_id, orderId: p.order_id, orderNo: p.order_no || "",
  currency: p.currency, exRate: p.ex_rate, poDate: p.po_date_s, due: p.due_s, extDue: p.ext_due_s, ship: p.ship_s, extShip: p.ext_ship_s, status: p.status, createdBy: p.created_by, approvedBy: p.approved_by,
  approvedAt: p.approved_at, issuedAt: p.issued_at, terms: p.terms, vatRate: p.vat_rate, revision: p.revision, notes: p.notes, totals: totalsOf(lines, Number(p.vat_rate)), lineCount: lines.length,
});

async function loadPo(id: number, q: Q = query) {
  const p = (await q(HEADER + " WHERE p.id = $1", [id]))[0];
  if (!p) return null;
  const lines = await q(LINES + " WHERE l.po_id = $1 ORDER BY l.line_no, l.id", [id]);
  return { p, lines };
}

const actor = (req: any) => text(req.body && req.body.by, 80) || "Demo user";

// ---- vendors ----

router.get("/vendors", view, async (_req, res) => {
  try {
    const rows = await query(
      "SELECT v.*, (SELECT count(*)::int FROM purchase_orders p WHERE p.vendor_id = v.id) AS pos, " +
        "(SELECT count(*)::int FROM purchase_orders p WHERE p.vendor_id = v.id AND p.status IN ('issued','part_received')) AS open_pos FROM vendors v ORDER BY v.active DESC, v.name",
    );
    res.json(rows.map((v) => ({ id: v.id, code: v.code, name: v.name, kind: v.kind, country: v.country, currency: v.currency, leadDaysDefault: v.lead_days_default, contacts: Array.isArray(v.contacts) ? v.contacts : [], active: v.active, pos: v.pos, openPos: v.open_pos })));
  } catch (e) { fail(res, e); }
});

router.post("/vendors", edit, async (req, res) => {
  try {
    const name = text(req.body && req.body.name, 120);
    if (!name) throw bad("A vendor name is required.");
    const kind = text(req.body.kind, 20) || "fabric";
    const id = await vendorIdFor(name, kind);
    const sets: string[] = []; const vals: unknown[] = [id];
    const set = (col: string, v: unknown) => { vals.push(v); sets.push(col + " = $" + vals.length); };
    if (req.body.kind !== undefined) set("kind", kind);
    if (req.body.country !== undefined) set("country", text(req.body.country, 60));
    if (req.body.currency !== undefined) set("currency", text(req.body.currency, 3).toUpperCase() || "ZAR");
    if (req.body.leadDaysDefault !== undefined) set("lead_days_default", num(req.body.leadDaysDefault));
    if (req.body.contacts !== undefined) set("contacts", JSON.stringify(Array.isArray(req.body.contacts) ? req.body.contacts.slice(0, 20) : []));
    if (sets.length) await query("UPDATE vendors SET " + sets.join(", ") + " WHERE id = $1", vals);
    await audit(req, "save", "vendor", id);
    res.status(201).json((await query("SELECT * FROM vendors WHERE id = $1", [id]))[0]);
  } catch (e) { fail(res, e); }
});

// How each vendor has performed: on time (the last receipt on or before the due date), quantity accuracy, price against the previous PO, lead times.
router.get("/scorecard", view, async (_req, res) => {
  try {
    const rows = await query(
      `SELECT v.id, v.name, v.kind,
         (SELECT count(*)::int FROM purchase_orders p WHERE p.vendor_id = v.id AND p.status <> 'cancelled') AS pos,
         (SELECT COALESCE(SUM(l.qty_ordered * (l.unit_price + l.landed_extra_per_unit)), 0) FROM purchase_order_lines l JOIN purchase_orders p ON p.id = l.po_id WHERE p.vendor_id = v.id AND p.status IN ('issued','part_received')) AS open_value,
         (SELECT count(*)::int FROM purchase_orders p WHERE p.vendor_id = v.id AND p.status IN ('received','closed')) AS done,
         (SELECT count(*)::int FROM purchase_orders p WHERE p.vendor_id = v.id AND p.status IN ('received','closed') AND p.due IS NOT NULL AND (SELECT max(r.created_at)::date FROM receivings r WHERE r.po_id = p.id) <= p.due) AS on_time,
         (SELECT COALESCE(SUM(l.qty_received),0) FROM purchase_order_lines l JOIN purchase_orders p ON p.id = l.po_id WHERE p.vendor_id = v.id AND p.status IN ('received','closed')) AS recv,
         (SELECT COALESCE(SUM(l.qty_ordered),0) FROM purchase_order_lines l JOIN purchase_orders p ON p.id = l.po_id WHERE p.vendor_id = v.id AND p.status IN ('received','closed')) AS ord,
         (SELECT COALESCE(AVG(t.actual_days_avg),0) FROM vendor_lead_times t WHERE t.vendor_id = v.id) AS actual_days,
         (SELECT COALESCE(AVG(t.promised_days),0) FROM vendor_lead_times t WHERE t.vendor_id = v.id) AS promised_days
       FROM vendors v ORDER BY v.name`,
    );
    const { supplierQuality } = await import("../quality/loop");
    const sq = new Map((await supplierQuality().catch(() => [])).map((q: any) => [q.vendorId, q]));
    res.json(rows.filter((r) => r.pos > 0).map((r) => ({
      quality: sq.get(r.id) || null, score: (() => { const q: any = sq.get(r.id); const ot = r.done ? Math.round((r.on_time / r.done) * 100) : null; const parts = [[ot, 0.4], [q ? q.qualityScore : null, 0.4], [r.ord > 0 ? Math.min(100, Math.round((r.recv / r.ord) * 100)) : null, 0.2]].filter((p) => p[0] !== null) as number[][]; const w = parts.reduce((a, p) => a + p[1], 0); return w > 0 ? Math.round(parts.reduce((a, p) => a + p[0] * p[1], 0) / w) : null; })(),
      vendorId: r.id, name: r.name, kind: r.kind, pos: r.pos, openValue: Math.round(r.open_value * 100) / 100, completedPos: r.done,
      onTimePct: r.done ? Math.round((r.on_time / r.done) * 100) : null, quantityAccuracyPct: r.ord > 0 ? Math.round((r.recv / r.ord) * 100) : null,
      promisedDays: r.promised_days ? Math.round(r.promised_days * 10) / 10 : null, actualDays: r.actual_days ? Math.round(r.actual_days * 10) / 10 : null,
    })));
  } catch (e) { fail(res, e); }
});

// ---- purchase orders ----

router.get("/pos", view, async (req, res) => {
  try {
    const where: string[] = []; const vals: unknown[] = [];
    const add = (sql: string, v: unknown) => { vals.push(v); where.push(sql.split("?").join("$" + vals.length)); };
    if (text(req.query.status)) add("p.status = ?", text(req.query.status));
    if (text(req.query.kind)) add("p.kind = ?", text(req.query.kind));
    if (text(req.query.vendorId)) add("p.vendor_id = ?", text(req.query.vendorId));
    if (text(req.query.orderId)) add("p.order_id = ?", Number(req.query.orderId));
    if (text(req.query.q)) add("(p.po_no ILIKE ? OR v.name ILIKE ?)", "%" + text(req.query.q) + "%");
    const sql = HEADER + (where.length ? " WHERE " + where.join(" AND ") : "") + " ORDER BY p.id DESC LIMIT 500";
    const heads = await query(sql, vals);
    const ids = heads.map((h) => h.id);
    const all = ids.length ? await query("SELECT po_id, qty_ordered, unit_price, landed_extra_per_unit, qty_received FROM purchase_order_lines WHERE po_id = ANY($1::bigint[])", [ids]) : [];
    const today = saToday();
    res.json(heads.map((h) => {
      const lines = all.filter((l) => l.po_id === h.id);
      const ordered = lines.reduce((a, l) => a + Number(l.qty_ordered), 0), received = lines.reduce((a, l) => a + Number(l.qty_received), 0);
      return { ...headOut(h, lines), receivedPct: ordered ? Math.round((received / ordered) * 100) : 0, pastDue: !!h.due_s && h.due_s < today && ["issued", "part_received"].includes(h.status) };
    }));
  } catch (e) { fail(res, e); }
});

router.get("/pos/:id", view, async (req, res) => {
  try {
    const got = await loadPo(Number(req.params.id));
    if (!got) throw missing("Purchase order");
    const receipts = await query("SELECT id, grv_no, date_text, dn, data->>'receivedBy' AS received_by, kind, created_at FROM receivings WHERE po_id = $1 ORDER BY id", [got.p.id]);
    const asns = await query("SELECT id, ref, status, to_char(booked_for,'YYYY-MM-DD') AS booked_for, bay, vessel, to_char(etd,'YYYY-MM-DD') AS etd, to_char(eta,'YYYY-MM-DD') AS eta, dn FROM deliveries WHERE po_id = $1 ORDER BY id", [got.p.id]);
    res.json({ ...headOut(got.p, got.lines), lines: got.lines.map(lineOut), revisions: got.p.revisions || [], receipts, asns });
  } catch (e) { fail(res, e); }
});

type LineIn = { id?: number; itemId?: string; itemCode?: string; itemKind?: string; description?: string; colour?: string; size?: string; qtyOrdered?: unknown; uom?: string; unitPrice?: unknown; landedExtraPerUnit?: unknown; due?: unknown; orderId?: unknown; bomLineId?: unknown };

// Item for a PO line: the one named, else found or made from the code and description.
async function lineItem(l: LineIn, poKind: string, q: Q): Promise<string> {
  if (l.itemId) { if (!(await q("SELECT 1 FROM items WHERE id = $1", [l.itemId])).length) throw bad("Item " + l.itemId + " does not exist."); return l.itemId; }
  const desc = text(l.description, 200);
  const kind = ITEM_KINDS.includes(String(l.itemKind)) ? String(l.itemKind) : poKind === "trim" ? "trim" : "fabric";
  if (!desc && !l.itemCode) throw bad("Each line needs an item or a description.");
  if (kind === "fabric") return itemIdForFabric(desc || l.itemCode, q);
  const code = text(l.itemCode, 40) || ("T-" + desc.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 24));
  return itemIdByCode(code, { kind, name: desc || code, uom: text(l.uom, 12) || "each" }, q);
}

async function writeLines(q: Q, poId: number, poKind: string, lines: LineIn[], existing: any[]) {
  const keep = new Set<number>();
  let no = 0;
  for (const l of lines) {
    no++;
    const qty = num(l.qtyOrdered), price = num(l.unitPrice), landed = num(l.landedExtraPerUnit) ?? 0;
    if (qty === null || qty <= 0) throw bad("Line " + no + ": the quantity must be more than 0.");
    if (price === null || price < 0) throw bad("Line " + no + ": the price must be 0 or more.");
    if (landed < 0) throw bad("Line " + no + ": the landed extra cannot be negative.");
    if (l.due !== undefined && l.due !== "" && l.due !== null && !isDay(l.due)) throw bad("Line " + no + ": the due date must be yyyy-mm-dd.");
    const itemId = await lineItem(l, poKind, q);
    const item = (await q("SELECT name, uom FROM items WHERE id = $1", [itemId]))[0];
    const vals = [poId, no, itemId, text(l.description, 200) || item.name, text(l.colour, 60), text(l.size, 20), qty, text(l.uom, 12) || item.uom, price, landed, isDay(l.due) ? l.due : null, num(l.orderId), num(l.bomLineId)];
    const old = l.id ? existing.find((x) => Number(x.id) === Number(l.id)) : null;
    if (old) {
      if (qty < Number(old.qty_received)) throw bad("Line " + no + ": " + qty + " is less than the " + old.qty_received + " already received.");
      await q("UPDATE purchase_order_lines SET line_no=$2, item_id=$3, description=$4, colour=$5, size=$6, qty_ordered=$7, uom=$8, unit_price=$9, landed_extra_per_unit=$10, due=$11, order_id=$12, bom_line_id=$13 WHERE id=" + Number(old.id) + " AND po_id=$1", vals);
      keep.add(Number(old.id));
    } else {
      const ins = await q("INSERT INTO purchase_order_lines (po_id, line_no, item_id, description, colour, size, qty_ordered, uom, unit_price, landed_extra_per_unit, due, order_id, bom_line_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id", vals);
      keep.add(Number(ins[0].id));
    }
  }
  for (const old of existing) if (!keep.has(Number(old.id))) {
    if (Number(old.qty_received) > 0) throw bad("Line " + old.line_no + " has stock received against it and cannot be removed.");
    await q("DELETE FROM purchase_order_lines WHERE id = $1", [old.id]);
  }
}

function headerValues(b: any, cur: any = {}) {
  const kind = b.kind === undefined ? cur.kind || "material" : text(b.kind, 20);
  if (!KINDS.includes(kind)) throw bad("The kind must be one of " + KINDS.join(", ") + ".");
  const d = (k: string, was: unknown) => (b[k] === undefined ? was : b[k] === "" || b[k] === null ? null : isDay(b[k]) ? b[k] : (() => { throw bad("The " + k + " date must be yyyy-mm-dd."); })());
  const vat = b.vatRate === undefined ? Number(cur.vat_rate ?? 15) : Number(b.vatRate);
  if (!Number.isFinite(vat) || vat < 0 || vat > 30) throw bad("The VAT rate must be between 0 and 30.");
  return {
    kind, warehouseId: b.warehouseId === undefined ? cur.warehouse_id || (kind === "trim" ? "TRIM" : "MAIN") : text(b.warehouseId, 20), currency: b.currency === undefined ? cur.currency || "ZAR" : text(b.currency, 3).toUpperCase() || "ZAR",
    exRate: b.exRate === undefined ? Number(cur.ex_rate ?? 1) : Number(b.exRate) > 0 ? Number(b.exRate) : 1, poDate: d("poDate", cur.po_date_s) || saToday(), due: d("due", cur.due_s ?? null), extDue: d("extDue", cur.ext_due_s ?? null),
    ship: d("ship", cur.ship_s ?? null), extShip: d("extShip", cur.ext_ship_s ?? null), terms: b.terms === undefined ? cur.terms || "" : text(b.terms, 300), notes: b.notes === undefined ? cur.notes || "" : text(b.notes, 1000),
    vat, orderId: b.orderId === undefined ? cur.order_id ?? null : num(b.orderId),
  };
}

async function createPo(b: any, by: string): Promise<number> {
  let vendorId = text(b.vendorId, 60);
  if (!vendorId && text(b.vendorName)) vendorId = await vendorIdFor(b.vendorName, b.kind === "trim" ? "trim" : "fabric");
  if (!vendorId || !(await query("SELECT 1 FROM vendors WHERE id = $1", [vendorId])).length) throw bad("Choose a vendor.");
  if (!Array.isArray(b.lines) || !b.lines.length) throw bad("A purchase order needs at least one line.");
  const h = headerValues(b);
  const prefix = h.kind === "product" ? "PPO" : "PO";
  return withTx(async (q) => {
    const poNo = await nextDocNo(prefix, q);
    const ins = await q(
      "INSERT INTO purchase_orders (po_no, kind, vendor_id, warehouse_id, order_id, currency, ex_rate, po_date, due, ext_due, ship, ext_ship, terms, vat_rate, notes, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id",
      [poNo, h.kind, vendorId, h.warehouseId, h.orderId, h.currency, h.exRate, h.poDate, h.due, h.extDue, h.ship, h.extShip, h.terms, h.vat, h.notes, by],
    );
    await writeLines(q, ins[0].id, h.kind, b.lines, []);
    return Number(ins[0].id);
  });
}

router.post("/pos", edit, async (req, res) => {
  try {
    const id = await createPo(req.body || {}, actor(req));
    await audit(req, "create", "purchase_order", id);
    const got = await loadPo(id);
    res.status(201).json({ ...headOut(got!.p, got!.lines), lines: got!.lines.map(lineOut) });
  } catch (e) { fail(res, e); }
});

// Changing a PO. Before it is issued it is edited freely. After, every change is a revision: the old version is kept and the number goes up.
router.put("/pos/:id", edit, async (req, res) => {
  try {
    const id = Number(req.params.id), b = req.body || {};
    const got = await loadPo(id);
    if (!got) throw missing("Purchase order");
    const st = got.p.status;
    if (["received", "closed", "cancelled"].includes(st)) throw bad("A " + st.replace("_", " ") + " purchase order cannot be changed.");
    const h = headerValues(b, got.p);
    const issued = ["issued", "part_received"].includes(st);
    await withTx(async (q) => {
      if (issued) {
        const snap = { revision: got.p.revision, at: new Date().toISOString(), by: actor(req), reason: text(b.revisionReason, 200), due: got.p.due_s, extDue: got.p.ext_due_s, lines: got.lines.map((l) => ({ lineNo: l.line_no, description: l.description, qtyOrdered: l.qty_ordered, unitPrice: l.unit_price, landed: l.landed_extra_per_unit })) };
        await q("UPDATE purchase_orders SET revision = revision + 1, revisions = revisions || $2::jsonb WHERE id = $1", [id, JSON.stringify([snap])]);
      }
      await q("UPDATE purchase_orders SET kind=$2, warehouse_id=$3, currency=$4, ex_rate=$5, po_date=$6, due=$7, ext_due=$8, ship=$9, ext_ship=$10, terms=$11, notes=$12, vat_rate=$13, order_id=$14, updated_at=now() WHERE id=$1",
        [id, h.kind, h.warehouseId, h.currency, h.exRate, h.poDate, h.due, h.extDue, h.ship, h.extShip, h.terms, h.notes, h.vat, h.orderId]);
      if (Array.isArray(b.lines)) { if (!b.lines.length) throw bad("A purchase order needs at least one line."); await writeLines(q, id, h.kind, b.lines, got.lines); }
      // An approved order that has not been issued yet and is changed in its lines, VAT, currency or rate loses its approval, so it cannot be issued as something nobody approved.
      const moneyChanged = Array.isArray(b.lines) || Number(h.vat) !== Number(got.p.vat_rate) || Number(h.exRate) !== Number(got.p.ex_rate) || String(h.currency) !== String(got.p.currency);
      if (!issued && st === "not_approved" && got.p.approved_at && moneyChanged) await q("UPDATE purchase_orders SET approved_at = NULL, approved_by = '' WHERE id = $1", [id]);
    });
    await audit(req, "update", "purchase_order", id);
    const now = await loadPo(id);
    res.json({ ...headOut(now!.p, now!.lines), lines: now!.lines.map(lineOut) });
  } catch (e) { fail(res, e); }
});

router.delete("/pos/:id", edit, async (req, res) => {
  try {
    const got = await loadPo(Number(req.params.id));
    if (!got) throw missing("Purchase order");
    if (got.p.status !== "not_approved") throw bad("Only a purchase order that is not approved can be deleted. Cancel it instead.");
    await query("DELETE FROM purchase_orders WHERE id = $1", [got.p.id]);
    await audit(req, "delete", "purchase_order", got.p.id, { poNo: got.p.po_no });
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

router.post("/pos/:id/approve", approve, async (req, res) => {
  try {
    const got = await loadPo(Number(req.params.id));
    if (!got) throw missing("Purchase order");
    if (got.p.status !== "not_approved") throw bad("This purchase order is already " + got.p.status.replace("_", " ") + ".");
    if (got.p.approved_at) throw bad("This purchase order was already approved by " + got.p.approved_by + ".");
    if (!got.lines.length) throw bad("A purchase order needs at least one line.");
    const approvedNow = await query("UPDATE purchase_orders SET approved_by = $2, approved_at = now(), updated_at = now() WHERE id = $1 AND status = 'not_approved' AND approved_at IS NULL RETURNING id", [got.p.id, actor(req)]);
    if (!approvedNow.length) throw bad("This purchase order was just approved or changed. Refresh and check it.");
    await audit(req, "approve", "purchase_order", got.p.id);
    res.json({ ok: true, approvedBy: actor(req) });
  } catch (e) { fail(res, e); }
});

// Issuing sends it to the vendor: it must be approved first. The job's "Fabric PO raised" step is ticked for fabric POs.
router.post("/pos/:id/issue", edit, async (req, res) => {
  try {
    const got = await loadPo(Number(req.params.id));
    if (!got) throw missing("Purchase order");
    if (got.p.status !== "not_approved") throw bad("This purchase order is already " + got.p.status.replace("_", " ") + ".");
    if (!got.p.approved_at) throw bad("Approve the purchase order before it is issued.");
    const issuedNow = await query("UPDATE purchase_orders SET status = 'issued', issued_at = now(), updated_at = now() WHERE id = $1 AND status = 'not_approved' AND approved_at IS NOT NULL RETURNING id", [got.p.id]);
    if (!issuedNow.length) throw bad("This purchase order changed while you were issuing it. Check it and try again.");
    await tickJobs(got.p.id, "fabpo", got.p.kind === "material" ? "fabric" : "none");
    await audit(req, "issue", "purchase_order", got.p.id);
    // Nothing should be bought without an order or a customer projection. This is a warning, not a block: stock for a repeat style can be bought on a forecast the system does not know about.
    const warnings: string[] = [];
    if (got.p.kind !== "service" && (got.p.order_id === null || got.p.order_id === undefined)) {
      const proj = await query("SELECT count(*)::int AS n FROM customer_projections WHERE month >= to_char(now(), 'YYYY-MM')").catch(() => [{ n: 0 }]);
      warnings.push("This purchase order is not tied to a job." + (Number(proj[0].n) > 0 ? " There are customer projections it may belong to: add the job or the projection note so the cash tied up can be explained." : " There is no customer projection to point to either. Check this purchase is wanted."));
    }
    res.json({ ok: true, warnings });
  } catch (e) { fail(res, e); }
});

router.post("/pos/:id/cancel", edit, async (req, res) => {
  try {
    const got = await loadPo(Number(req.params.id));
    if (!got) throw missing("Purchase order");
    if (["received", "closed", "cancelled"].includes(got.p.status)) throw bad("This purchase order is already " + got.p.status + ".");
    if (got.lines.some((l) => Number(l.qty_received) > 0)) throw bad("Stock has been received against this purchase order. Close it instead.");
    const reason = text(req.body && req.body.reason, 200);
    await query("UPDATE purchase_orders SET status = 'cancelled', notes = CASE WHEN $2 = '' THEN notes ELSE notes || E'\\nCancelled: ' || $2 END, updated_at = now() WHERE id = $1", [got.p.id, reason]);
    await audit(req, "cancel", "purchase_order", got.p.id, null, { reason });
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// Closing accepts what was received as final (a short delivery is not coming).
router.post("/pos/:id/close", edit, async (req, res) => {
  try {
    const got = await loadPo(Number(req.params.id));
    if (!got) throw missing("Purchase order");
    if (!["issued", "part_received", "received"].includes(got.p.status)) throw bad("Only an issued or received purchase order can be closed.");
    await query("UPDATE purchase_orders SET status = 'closed', updated_at = now() WHERE id = $1", [got.p.id]);
    await query("UPDATE purchase_order_lines SET status = 'closed' WHERE po_id = $1", [got.p.id]);
    await audit(req, "close", "purchase_order", got.p.id);
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// ---- the job's critical path steps this purchasing moves ----

export async function tickJobs(poId: number, stepKey: string, itemKind: "fabric" | "trim" | "none") {
  if (itemKind === "none") return;
  const orders = await query("SELECT DISTINCT COALESCE(l.order_id, p.order_id) AS oid FROM purchase_orders p JOIN purchase_order_lines l ON l.po_id = p.id WHERE p.id = $1 AND COALESCE(l.order_id, p.order_id) IS NOT NULL", [poId]);
  for (const o of orders) {
    if (stepKey === "fabpo" || stepKey === "fabrecv" || stepKey === "trimrecv") {
      if (stepKey !== "fabpo") {
        // Received means every PO line for this job (of this kind) is in.
        const open = await query(
          "SELECT 1 FROM purchase_order_lines l JOIN purchase_orders p ON p.id = l.po_id JOIN items i ON i.id = l.item_id WHERE COALESCE(l.order_id, p.order_id) = $1 AND i.kind = $2 AND p.status NOT IN ('cancelled') AND l.status <> 'closed' AND l.qty_received < l.qty_ordered * 0.95 LIMIT 1",
          [o.oid, itemKind],
        );
        if (open.length) continue;
      }
      await query("INSERT INTO critical_path_actuals_v2 (order_id, step_key, actual_date) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [String(o.oid), stepKey, saToday()]);
    }
  }
}

// ---- goods received against a PO (GRV) ----

// body: { dn, receivedBy, date, location, lines: [{ lineId, qty, rolls?, lot? }] }
router.post("/pos/:id/receive", requirePerm("stock.receive"), async (req, res) => {
  try {
    const got = await loadPo(Number(req.params.id));
    if (!got) throw missing("Purchase order");
    if (!["issued", "part_received"].includes(got.p.status)) throw bad("Stock can only be received against an issued purchase order (this one is " + got.p.status.replace("_", " ") + ").");
    const b = req.body || {};
    const lines: ReceiptLine[] = (Array.isArray(b.lines) ? b.lines : []).map((x: any) => ({ lineId: Number(x.lineId), qty: Number(x.qty), rolls: x.rolls === undefined ? undefined : Number(x.rolls), lot: text(x.lot, 60) }))
      .filter((x: ReceiptLine) => x.qty > 0);
    if (!lines.length) throw bad("Enter the quantity received on at least one line.");
    const receivedBy = text(b.receivedBy, 80) || actor(req);
    const result = await applyReceipt(got, lines, { dn: text(b.dn, 60), receivedBy, date: isDay(b.date) ? b.date : saToday(), location: text(b.location, 40) || "Main" });
    await audit(req, "receive", "purchase_order", got.p.id, null, { grv: result.grvNo, lines: lines.length });
    res.status(201).json(result);
  } catch (e) { fail(res, e); }
});

// The stores helpers (rolls, lots, receiving records) use their own database connections, so they cannot join one transaction. What is done instead: one lock per purchase
// order is held for the whole receipt (a second receipt for the same order waits), the order is read again after the lock so the 10% check uses real figures, the same
// line named twice in one request is added together, and everything that can be checked is checked before the first roll or lot is made.
export async function applyReceipt(got: { p: any; lines: any[] }, lines: ReceiptLine[], ctx: { dn: string; receivedBy: string; date: string; location: string; asnId?: string }) {
  return withTx(async (lock) => {
    await lock("SELECT pg_advisory_xact_lock(hashtext($1))", ["po-receive:" + got.p.id]);
    const fresh = await loadPo(Number(got.p.id));
    if (!fresh) throw missing("Purchase order");
    if (!["issued", "part_received"].includes(fresh.p.status)) throw bad("Stock can only be received against an issued purchase order (this one is " + String(fresh.p.status).replace("_", " ") + ").");
    return applyReceiptLocked(fresh, mergeReceiptLines(lines), ctx);
  });
}

/** The same PO line and lot named twice in one request becomes one line. */
function mergeReceiptLines(lines: ReceiptLine[]): ReceiptLine[] {
  const out = new Map<string, ReceiptLine>();
  for (const rl of lines) {
    const key = rl.lineId + "|" + (rl.lot || "");
    const have = out.get(key);
    if (have) { have.qty += rl.qty; if (rl.rolls !== undefined) have.rolls = (have.rolls || 1) + rl.rolls; } else out.set(key, { ...rl });
  }
  return Array.from(out.values());
}

async function applyReceiptLocked(got: { p: any; lines: any[] }, lines: ReceiptLine[], ctx: { dn: string; receivedBy: string; date: string; location: string; asnId?: string }) {
  const p = got.p;
  const totalByLine = new Map<number, number>();
  for (const rl of lines) totalByLine.set(rl.lineId, (totalByLine.get(rl.lineId) || 0) + rl.qty);
  for (const [lineId, qty] of totalByLine) {
    const pl = got.lines.find((l) => Number(l.id) === lineId);
    if (!pl) throw bad("Line " + lineId + " is not on this purchase order.");
    if (Number(pl.qty_received) + qty > Number(pl.qty_ordered) * 1.1 + 0.0005) throw bad("Line " + pl.line_no + ": " + (Number(pl.qty_received) + qty) + " would be more than 10% over the " + pl.qty_ordered + " ordered.");
  }
  checkRolls(lines.filter((rl) => got.lines.find((l) => Number(l.id) === rl.lineId)!.item_kind === "fabric"), got.lines);
  const grvNo = await nextDocNo("GRV");
  const kinds = new Set<string>();
  const made: any[] = [];
  const supplier = p.vendor_name || "";
  // 1. the stock itself: rolls for fabric, a lot for trims and the rest
  const fabric = lines.filter((rl) => got.lines.find((l) => Number(l.id) === rl.lineId)!.item_kind === "fabric");
  const other = lines.filter((rl) => !fabric.includes(rl));
  const recId = fabric.length ? await receiveFabric({ poRow: p, poLines: got.lines, lines: fabric, grvNo, ...ctx, supplier, made }) : null;
  for (const rl of other) await receiveLot({ poRow: p, line: got.lines.find((l) => Number(l.id) === rl.lineId)!, rl, grvNo, ...ctx, made });
  // 2. the PO's own books
  const sampled = new Set<number>();
  await withTx(async (q) => {
    for (const rl of lines) {
      const pl = got.lines.find((l) => Number(l.id) === rl.lineId)!;
      await q("UPDATE purchase_order_lines SET qty_received = qty_received + $2, status = CASE WHEN qty_received + $2 >= qty_ordered * 0.999 THEN 'received' ELSE 'part' END WHERE id = $1", [pl.id, rl.qty]);
      kinds.add(String(pl.item_kind));
      // vendor lead time: days from the order to the first receipt of this item (once per line, even if the line was named twice)
      if (Number(pl.qty_received) === 0 && p.vendor_id && !sampled.has(Number(pl.id))) {
        sampled.add(Number(pl.id));
        const actual = Math.max(0, Math.round((new Date(ctx.date).getTime() - new Date(p.po_date_s).getTime()) / 86400000));
        const promised = p.due_s ? Math.max(0, Math.round((new Date(p.due_s).getTime() - new Date(p.po_date_s).getTime()) / 86400000)) : null;
        await q(
          "INSERT INTO vendor_lead_times (vendor_id, item_id, promised_days, actual_days_avg, samples) VALUES ($1,$2,$3,$4,1) ON CONFLICT (vendor_id, item_id) DO UPDATE SET actual_days_avg = (vendor_lead_times.actual_days_avg * vendor_lead_times.samples + $4) / (vendor_lead_times.samples + 1), samples = vendor_lead_times.samples + 1, promised_days = COALESCE($3, vendor_lead_times.promised_days)",
          [p.vendor_id, pl.item_id, promised, actual],
        );
      }
    }
    const after = await q("SELECT qty_ordered, qty_received, status FROM purchase_order_lines WHERE po_id = $1", [p.id]);
    const done = after.every((l) => Number(l.qty_received) >= Number(l.qty_ordered) * 0.999 || l.status === "closed");
    await q("UPDATE purchase_orders SET status = $2, updated_at = now() WHERE id = $1", [p.id, done ? "received" : "part_received"]);
    if (recId !== null) await q("UPDATE receivings SET po_id = $2, grv_no = $3, kind = 'FABRIC', warehouse_id = $4 WHERE id = $1", [recId, p.id, grvNo, p.warehouse_id || "MAIN"]);
  });
  if (recId === null) {
    const rec = await receivingsDb.create({ date: dmy(ctx.date), supplier, dn: ctx.dn, po: p.po_no, receivedBy: ctx.receivedBy, mode: "PO", customer: "", location: ctx.location, lineCount: made.length, lotCount: made.length, discCount: 0, grvNo, lines: made.map((m) => ({ type: m.itemName, actual: m.qty, lot: m.lot })) });
    await query("UPDATE receivings SET po_id = $2, grv_no = $3, kind = 'TRIM', warehouse_id = $4 WHERE id = $1", [rec.id, p.id, grvNo, p.warehouse_id || "TRIM"]);
  }
  // 3. the job's steps
  if (kinds.has("fabric")) await tickJobs(p.id, "fabrecv", "fabric");
  if (kinds.has("trim")) await tickJobs(p.id, "trimrecv", "trim");
  return { grvNo, poNo: p.po_no, received: made, status: (await query("SELECT status FROM purchase_orders WHERE id = $1", [p.id]))[0].status };
}

// ---- ASN: the vendor's booking of a delivery against a PO ----

router.post("/pos/:id/asn", edit, async (req, res) => {
  try {
    const got = await loadPo(Number(req.params.id));
    if (!got) throw missing("Purchase order");
    if (!["issued", "part_received"].includes(got.p.status)) throw bad("An ASN can only be booked for an issued purchase order.");
    const asn = await createAsn(got.p, got.lines, req.body || {});
    await audit(req, "create", "asn", asn.ref, null, { poNo: got.p.po_no });
    res.status(201).json(asn);
  } catch (e) { fail(res, e); }
});

router.get("/asns", view, async (_req, res) => {
  try {
    const rows = await query(
      "SELECT d.id, d.ref, d.status, d.supplier, d.dn, d.po, d.po_id, to_char(d.booked_for,'YYYY-MM-DD') AS booked_for, d.bay, d.vessel, to_char(d.etd,'YYYY-MM-DD') AS etd, to_char(d.eta,'YYYY-MM-DD') AS eta, d.expected_date, " +
        "jsonb_array_length(COALESCE(d.data->'rolls','[]'::jsonb)) AS roll_count FROM deliveries d WHERE d.po_id IS NOT NULL ORDER BY d.id DESC LIMIT 300",
    );
    res.json(rows);
  } catch (e) { fail(res, e); }
});

router.get("/requirements", view, async (req, res) => {
  try { res.json(await requirementsFor(req.query.orderId ? Number(req.query.orderId) : null)); } catch (e) { fail(res, e); }
});

// Raise a PO from a job's shortages: { orderId, vendorId, lines: [{ key, qty, unitPrice }] } where key is the requirement's key.
router.post("/requirements/raise-po", edit, async (req, res) => {
  try {
    const b = req.body || {};
    const orderId = num(b.orderId);
    if (orderId === null) throw bad("Choose a job.");
    const req_: any = await requirementsFor(orderId);
    const chosen = (Array.isArray(b.lines) ? b.lines : []).map((x: any) => ({ x, r: req_.lines.find((l: any) => l.key === x.key) })).filter((m: any) => m.r && Number(m.x.qty) > 0);
    if (!chosen.length) throw bad("Choose at least one line with a quantity.");
    const kinds = new Set(chosen.map((m: any) => (m.r.kind === "fabric" ? "material" : "trim")));
    if (kinds.size > 1) throw bad("Raise fabric and trims on separate purchase orders.");
    const kind = Array.from(kinds)[0] as string;
    const lines = chosen.map((m: any) => ({ itemId: m.r.itemId || undefined, itemCode: m.r.itemCode, itemKind: m.r.kind, description: m.r.description, colour: m.r.colour, qtyOrdered: m.x.qty, uom: m.r.uom, unitPrice: m.x.unitPrice ?? m.r.stdCost ?? 0, orderId, bomLineId: m.r.bomLineId, due: b.due }));
    const id = await createPo({ kind, vendorId: b.vendorId, vendorName: b.vendorName, orderId, due: b.due, notes: "Raised from the requirements of " + req_.job.orderNo, lines }, actor(req));
    await audit(req, "create", "purchase_order", id, null, { raisedFrom: "requirements" });
    const got = await loadPo(id);
    res.status(201).json({ ...headOut(got!.p, got!.lines), lines: got!.lines.map(lineOut) });
  } catch (e) { fail(res, e); }
});

export default router;
