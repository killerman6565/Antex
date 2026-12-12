import { Router, type IRouter } from "express";
import { query } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { audit } from "../lib/audit";
import { newId } from "../ref/store";
import { saToday, text, num, fail, bad, missing } from "../purchasing/util";

// Items, the stock ledger and valuation. Mounted at /api/stock.
const router: IRouter = Router();
const view = requirePerm("materials.view");
const edit = requirePerm("materials.edit");
const finance = requirePerm("finance.view");
const KINDS = ["fabric", "trim", "packaging", "service", "spare"];

const itemOut = (i: any) => ({
  id: i.id, code: i.code, kind: i.kind, name: i.name, colour: i.colour, colourCode: i.colour_code, uom: i.uom, width: i.width, gsm: i.gsm, composition: i.composition, vendorId: i.vendor_id, vendorName: i.vendor_name || "",
  customerId: i.customer_id, nominated: i.nominated, stdCost: i.std_cost, minLevel: i.min_level, reorderLevel: i.reorder_level, leadDays: i.lead_days, active: i.active,
  onHand: i.on_hand === undefined ? undefined : Number(i.on_hand), onOrder: i.on_order === undefined ? undefined : Number(i.on_order), belowMin: i.min_level !== null && i.on_hand !== undefined && Number(i.on_hand) < Number(i.min_level),
});

const ITEM_SQL = "SELECT i.*, v.name AS vendor_name, COALESCE((SELECT SUM(t.qty) FROM stock_txns t WHERE t.item_id = i.id AND t.warehouse_id NOT IN ('QUAR','FG')), 0) AS on_hand, " +
  "COALESCE((SELECT SUM(l.qty_ordered - l.qty_received) FROM purchase_order_lines l JOIN purchase_orders p ON p.id = l.po_id WHERE l.item_id = i.id AND p.status IN ('issued','part_received') AND l.status <> 'closed'), 0) AS on_order " +
  "FROM items i LEFT JOIN vendors v ON v.id = i.vendor_id";

router.get("/items", view, async (req, res) => {
  try {
    const where: string[] = []; const vals: unknown[] = [];
    const kind = text(req.query.kind, 20), q = text(req.query.q, 80);
    if (kind) { vals.push(kind); where.push("i.kind = $" + vals.length); }
    if (q) { vals.push("%" + q + "%"); where.push("(i.code ILIKE $" + vals.length + " OR i.name ILIKE $" + vals.length + ")"); }
    if (req.query.active === "true") where.push("i.active");
    res.json((await query(ITEM_SQL + (where.length ? " WHERE " + where.join(" AND ") : "") + " ORDER BY i.kind, i.name LIMIT 1000", vals)).map(itemOut));
  } catch (e) { fail(res, e); }
});

router.get("/items/:id", view, async (req, res) => {
  try {
    const r = (await query(ITEM_SQL + " WHERE i.id = $1", [String(req.params.id)]))[0];
    if (!r) throw missing("Item");
    const byWarehouse = await query("SELECT warehouse_id, SUM(qty) AS qty FROM stock_txns WHERE item_id = $1 GROUP BY warehouse_id ORDER BY warehouse_id", [r.id]);
    const lead = await query("SELECT t.*, v.name AS vendor_name FROM vendor_lead_times t LEFT JOIN vendors v ON v.id = t.vendor_id WHERE t.item_id = $1", [r.id]);
    res.json({ ...itemOut(r), byWarehouse: byWarehouse.map((w) => ({ warehouseId: w.warehouse_id, qty: Number(w.qty) })), leadTimes: lead.map((l) => ({ vendorName: l.vendor_name, promisedDays: l.promised_days, actualDays: l.actual_days_avg, samples: l.samples })) });
  } catch (e) { fail(res, e); }
});

function itemValues(b: any, cur: any = {}) {
  const name = b.name === undefined ? cur.name : text(b.name, 160);
  if (!name) throw bad("An item needs a name.");
  const kind = b.kind === undefined ? cur.kind || "trim" : text(b.kind, 20);
  if (!KINDS.includes(kind)) throw bad("The kind must be one of " + KINDS.join(", ") + ".");
  const n = (k: string, was: unknown) => { if (b[k] === undefined) return was ?? null; const v = num(b[k]); if (b[k] !== "" && b[k] !== null && (v === null || v < 0)) throw bad("The " + k + " must be a number, 0 or more."); return v; };
  return {
    name, kind, colour: b.colour === undefined ? cur.colour || "" : text(b.colour, 60), colourCode: b.colourCode === undefined ? cur.colour_code || "" : text(b.colourCode, 30), uom: b.uom === undefined ? cur.uom || (kind === "fabric" ? "m" : "each") : text(b.uom, 12) || "each",
    width: b.width === undefined ? cur.width || "" : text(b.width, 20), gsm: b.gsm === undefined ? cur.gsm || "" : text(b.gsm, 20), composition: b.composition === undefined ? cur.composition || "" : text(b.composition, 120),
    vendorId: b.vendorId === undefined ? cur.vendor_id || "" : text(b.vendorId, 60), customerId: b.customerId === undefined ? cur.customer_id || "" : text(b.customerId, 60), nominated: b.nominated === undefined ? !!cur.nominated : !!b.nominated,
    stdCost: n("stdCost", cur.std_cost), minLevel: n("minLevel", cur.min_level), reorderLevel: n("reorderLevel", cur.reorder_level), leadDays: n("leadDays", cur.lead_days), active: b.active === undefined ? cur.active !== false : !!b.active,
  };
}

router.post("/items", edit, async (req, res) => {
  try {
    const b = req.body || {};
    const v = itemValues(b);
    const code = text(b.code, 40).toUpperCase();
    if (!code) throw bad("An item needs a code.");
    if ((await query("SELECT 1 FROM items WHERE lower(code) = lower($1)", [code])).length) throw bad("The code " + code + " is already used.");
    if ((await query("SELECT 1 FROM items WHERE kind = $1 AND lower(name) = lower($2) AND lower(colour) = lower($3)", [v.kind, v.name, v.colour])).length) throw bad("There is already an item with that name and colour.");
    const id = newId();
    await query("INSERT INTO items (id, code, kind, name, colour, colour_code, uom, width, gsm, composition, vendor_id, customer_id, nominated, std_cost, min_level, reorder_level, lead_days, active) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)",
      [id, code, v.kind, v.name, v.colour, v.colourCode, v.uom, v.width, v.gsm, v.composition, v.vendorId, v.customerId, v.nominated, v.stdCost, v.minLevel, v.reorderLevel, v.leadDays, v.active]);
    await audit(req, "create", "item", id);
    res.status(201).json(itemOut((await query(ITEM_SQL + " WHERE i.id = $1", [id]))[0]));
  } catch (e) { fail(res, e); }
});

router.put("/items/:id", edit, async (req, res) => {
  try {
    const cur = (await query("SELECT * FROM items WHERE id = $1", [String(req.params.id)]))[0];
    if (!cur) throw missing("Item");
    const v = itemValues(req.body || {}, cur);
    await query("UPDATE items SET name=$2, kind=$3, colour=$4, colour_code=$5, uom=$6, width=$7, gsm=$8, composition=$9, vendor_id=$10, customer_id=$11, nominated=$12, std_cost=$13, min_level=$14, reorder_level=$15, lead_days=$16, active=$17 WHERE id=$1",
      [cur.id, v.name, v.kind, v.colour, v.colourCode, v.uom, v.width, v.gsm, v.composition, v.vendorId, v.customerId, v.nominated, v.stdCost, v.minLevel, v.reorderLevel, v.leadDays, v.active]);
    await audit(req, "update", "item", cur.id, cur, v);
    res.json(itemOut((await query(ITEM_SQL + " WHERE i.id = $1", [cur.id]))[0]));
  } catch (e) { fail(res, e); }
});

// The ledger: every change in quantity, newest first, filtered and paged.
router.get("/ledger", view, async (req, res) => {
  try {
    const where: string[] = []; const vals: unknown[] = [];
    const eq = (col: string, v: string) => { if (v) { vals.push(v); where.push(col + " = $" + vals.length); } };
    eq("t.item_id", text(req.query.itemId, 60)); eq("t.roll_id", text(req.query.rollId, 60)); eq("t.kind", text(req.query.kind, 30)); eq("t.doc_type", text(req.query.docType, 30)); eq("t.doc_id", text(req.query.docId, 60)); eq("t.warehouse_id", text(req.query.warehouseId, 20));
    if (text(req.query.from, 10)) { vals.push(text(req.query.from, 10)); where.push("t.at >= $" + vals.length + "::date"); }
    if (text(req.query.to, 10)) { vals.push(text(req.query.to, 10)); where.push("t.at < ($" + vals.length + "::date + 1)"); }
    if (text(req.query.q, 60)) { vals.push("%" + text(req.query.q, 60) + "%"); where.push("(t.roll_id ILIKE $" + vals.length + " OR i.name ILIKE $" + vals.length + " OR t.note ILIKE $" + vals.length + ")"); }
    const w = where.length ? " WHERE " + where.join(" AND ") : "";
    const limit = Math.max(1, Math.min(500, Number(req.query.limit) || 100)), offset = Math.max(0, Number(req.query.offset) || 0);
    const total = Number((await query("SELECT count(*) AS n, COALESCE(SUM(t.qty),0) AS q FROM stock_txns t LEFT JOIN items i ON i.id = t.item_id" + w, vals))[0].n);
    const rows = await query("SELECT t.*, i.code AS item_code, i.name AS item_name FROM stock_txns t LEFT JOIN items i ON i.id = t.item_id" + w + " ORDER BY t.id DESC LIMIT " + limit + " OFFSET " + offset, vals);
    res.json({ total, rows: rows.map((r) => ({ id: r.id, at: r.at, by: r.by_user, kind: r.kind, itemId: r.item_id, itemCode: r.item_code, itemName: r.item_name, rollId: r.roll_id, lotId: r.lot_id, warehouseId: r.warehouse_id, location: r.location, qty: r.qty, uom: r.uom, unitCost: r.unit_cost, value: r.value, docType: r.doc_type, docId: r.doc_id, docLine: r.doc_line, orderId: r.order_id, note: r.note })) });
  } catch (e) { fail(res, e); }
});

// Valuation by weighted average cost: what is on hand x the average of what it was bought at (the standard cost where nothing was bought at a known cost).
// What the stock is worth: on hand (not quarantine or finished goods) at the average cost of what was received, else the standard cost; a cost adjustment takes over. Used by the
// Valuation page and by the stock reports, so they always agree.
export async function stockValuationData() {
  const rows = await query(
    `SELECT i.id, i.code, i.name, i.kind, i.uom, i.std_cost,
       COALESCE(SUM(t.qty) FILTER (WHERE t.warehouse_id NOT IN ('QUAR','FG')), 0) AS on_hand,
       COALESCE(SUM(t.qty * t.unit_cost) FILTER (WHERE t.qty > 0 AND t.unit_cost IS NOT NULL), 0) / NULLIF(SUM(t.qty) FILTER (WHERE t.qty > 0 AND t.unit_cost IS NOT NULL), 0) AS avg_cost,
       COALESCE(SUM(t.qty) FILTER (WHERE t.warehouse_id = 'QUAR'), 0) AS in_quarantine
     FROM items i LEFT JOIN stock_txns t ON t.item_id = i.id GROUP BY i.id ORDER BY i.kind, i.name`,
  );
  // A cost adjustment (approved revaluation) after the purchases takes over as the cost.
  const adj = new Map((await query("SELECT DISTINCT ON (item_id) item_id, unit_cost FROM stock_txns WHERE kind = 'ADJ_COST' ORDER BY item_id, id DESC")).map((a) => [a.item_id, Number(a.unit_cost)]));
  const out = rows.filter((r) => Number(r.on_hand) !== 0 || Number(r.in_quarantine) !== 0).map((r) => {
    const revalued = adj.has(r.id);
    const cost = revalued ? (adj.get(r.id) as number) : r.avg_cost !== null ? Number(r.avg_cost) : r.std_cost !== null ? Number(r.std_cost) : 0;
    return { itemId: r.id, code: r.code, name: r.name, kind: r.kind, uom: r.uom, onHand: Number(r.on_hand), inQuarantine: Number(r.in_quarantine), avgCost: Math.round(cost * 10000) / 10000, costSource: revalued ? "cost adjustment" : r.avg_cost !== null ? "purchases" : r.std_cost !== null ? "standard cost" : "none", value: Math.round(Number(r.on_hand) * cost * 100) / 100 };
  });
  const byKind: Record<string, number> = {};
  for (const r of out) byKind[r.kind] = Math.round(((byKind[r.kind] || 0) + r.value) * 100) / 100;
  return ({ asAt: saToday(), total: Math.round(out.reduce((a, r) => a + r.value, 0) * 100) / 100, byKind, uncosted: out.filter((r) => r.costSource === "none").length, rows: out });
}

router.get("/valuation", finance, async (req, res) => {
  try {
    res.json(await stockValuationData());
  } catch (e) { fail(res, e); }
});

// Trim and spare lots with what is left in each (from the ledger).
router.get("/lots", view, async (req, res) => {
  try {
    const itemId = text(req.query.itemId, 60);
    const rows = await query(
      "SELECT m.*, i.code AS item_code, i.name AS item_name, COALESCE((SELECT SUM(t.qty) FROM stock_txns t WHERE t.lot_id = m.id), 0) AS balance FROM material_lots m JOIN items i ON i.id = m.item_id WHERE ($1 = '' OR m.item_id = $1) ORDER BY m.id DESC LIMIT 500", [itemId],
    );
    res.json(rows.map((r) => ({ id: Number(r.id), itemId: r.item_id, itemCode: r.item_code, itemName: r.item_name, lotNo: r.lot_no, barcode: r.barcode, colour: r.colour, qty: Number(r.qty), balance: Number(r.balance), uom: r.uom, warehouseId: r.warehouse_id, location: r.location, unitCost: r.unit_cost, grv: r.grv_id, status: r.status, createdAt: r.created_at })));
  } catch (e) { fail(res, e); }
});

import { registerOps } from "./ops";
registerOps(router);

export default router;
