import { Router, type IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { audit } from "../lib/audit";
import { nextDocNo } from "../lib/docNumbers";
import { postTxn } from "../stock/ledger";
import { recomputeOrderTotals } from "../om/jobs";
import { aqlStatus } from "../quality/index";
import { recomputeSo, atsOf } from "../sales/orders";
import { skuFor, skusOfJob, unitRowFor } from "./skus";
import { text, num, fail, bad, missing, isDay, saToday, round2 } from "../purchasing/util";

// Finished goods and despatch: receipts from the line, stock by SKU and grade on the ledger, picks, cartons packed by scanning, shipments with a delivery note
// (a failed AQL audit blocks them), customer returns, adjustments and transfers, and the summary figures. Mounted at /api/fg.
// A SKU's stock is its ledger rows (sku_id set, warehouse FG, grade first or second, location the bin).
const router: IRouter = Router();
const view = requirePerm("fg.view");
const edit = requirePerm("fg.edit");
const shipPerm = requirePerm("fg.ship");
const actor = (req: any) => text(req.body && req.body.by, 80) || "Demo user";
const GRADES = ["first", "second"];
const money = round2;

async function onHand(skuId: string, grade: string, location?: string, q: (t: string, p?: unknown[]) => Promise<any[]> = query): Promise<number> {
  const r = await q("SELECT COALESCE(SUM(qty),0)::int AS n FROM stock_txns WHERE sku_id = $1 AND grade = $2" + (location === undefined ? "" : " AND location = $3"), location === undefined ? [skuId, grade] : [skuId, grade, location]);
  return Number(r[0].n);
}
const fgTxn = (t: { kind: string; skuId: string; grade: string; qty: number; location?: string; doc: [string, string, string?]; by: string; note?: string; orderId?: number | null; cost?: number | null; reasonId?: string; cp?: [string, string] }, q?: any) =>
  postTxn({ kind: t.kind, itemId: "", skuId: t.skuId, grade: t.grade, qty: t.qty, warehouseId: "FG", location: t.location || "", uom: "each", unitCost: t.cost ?? null, docType: t.doc[0], docId: t.doc[1], docLine: t.doc[2], orderId: t.orderId ?? null, reasonId: t.reasonId, counterpartyType: t.cp ? t.cp[0] : "", counterpartyId: t.cp ? t.cp[1] : "", by: t.by, note: t.note }, q);

const SKU_SQL = "SELECT s.id, s.sku_code, s.barcode, s.size, s.selling_price, s.cost_price, st.style_no, st.name AS style_name, COALESCE(cw.name, cw.code, '') AS colour FROM skus s LEFT JOIN styles st ON st.id = s.style_id LEFT JOIN style_colourways cw ON cw.id = NULLIF(s.colourway_id,'')";
const skuOut = (s: any) => ({ id: s.id, skuCode: s.sku_code, barcode: s.barcode, size: s.size, style: s.style_no, styleName: s.style_name, colour: s.colour, sellingPrice: s.selling_price === null ? null : Number(s.selling_price), costPrice: s.cost_price === null ? null : Number(s.cost_price) });

router.get("/skus", view, async (req, res) => {
  try {
    const where: string[] = []; const vals: unknown[] = [];
    if (text(req.query.styleId)) { vals.push(text(req.query.styleId, 60)); where.push("s.style_id = $" + vals.length); }
    if (text(req.query.q)) { vals.push("%" + text(req.query.q, 60) + "%"); where.push("(s.sku_code ILIKE $" + vals.length + " OR s.barcode ILIKE $" + vals.length + ")"); }
    res.json((await query(SKU_SQL + (where.length ? " WHERE " + where.join(" AND ") : "") + " ORDER BY s.sku_code LIMIT 500", vals)).map(skuOut));
  } catch (e) { fail(res, e); }
});
// Set a SKU's selling price or cost price (the cost is what stock is valued at).
router.put("/skus/:id", edit, async (req, res) => {
  try {
    const b = req.body || {};
    const s = (await query("SELECT id FROM skus WHERE id = $1", [String(req.params.id)]))[0];
    if (!s) throw missing("SKU");
    for (const k of ["sellingPrice", "costPrice"]) if (b[k] !== undefined && b[k] !== null && (!Number.isFinite(Number(b[k])) || Number(b[k]) < 0)) throw bad("The " + (k === "costPrice" ? "cost" : "selling") + " price must be 0 or more.");
    await query("UPDATE skus SET selling_price = CASE WHEN $2::boolean THEN $3::numeric ELSE selling_price END, cost_price = CASE WHEN $4::boolean THEN $5::numeric ELSE cost_price END WHERE id = $1", [s.id, b.sellingPrice !== undefined, b.sellingPrice ?? null, b.costPrice !== undefined, b.costPrice ?? null]);
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
// Make the SKUs of a job (one per colour and size).
router.post("/skus/generate", edit, async (req, res) => {
  try {
    const orderId = num(req.body && req.body.orderId);
    if (orderId === null) throw bad("Choose a job.");
    const list = await skusOfJob(orderId);
    res.status(201).json({ skus: list.length, rows: (await query(SKU_SQL + " WHERE s.id = ANY($1::text[]) ORDER BY s.sku_code", [list.map((x) => x.skuId)])).map(skuOut) });
  } catch (e) { fail(res, e); }
});

// ---------------- stock ----------------
router.get("/stock", view, async (req, res) => {
  try {
    const q = text(req.query.q, 60);
    const rows = await query(
      `SELECT s.id, s.sku_code, s.barcode, s.size, s.cost_price, st.style_no, COALESCE(cw.name, cw.code, '') AS colour,
         COALESCE(SUM(t.qty) FILTER (WHERE t.grade = 'first'),0)::int AS firsts, COALESCE(SUM(t.qty) FILTER (WHERE t.grade = 'second'),0)::int AS seconds,
         (SELECT COALESCE(SUM(a.qty),0)::int FROM allocations a WHERE a.sku_id = s.id) AS allocated, to_char(max(t.at) FILTER (WHERE t.kind = 'FG_IN'),'YYYY-MM-DD') AS last_in
       FROM skus s LEFT JOIN styles st ON st.id = s.style_id LEFT JOIN style_colourways cw ON cw.id = NULLIF(s.colourway_id,'') JOIN stock_txns t ON t.sku_id = s.id
       WHERE ($1 = '' OR s.sku_code ILIKE '%' || $1 || '%') GROUP BY s.id, st.style_no, cw.name, cw.code HAVING COALESCE(SUM(t.qty),0) <> 0 ORDER BY s.sku_code`, [q]);
    const bins = await query("SELECT sku_id, grade, location, SUM(qty)::int AS n FROM stock_txns WHERE sku_id <> '' GROUP BY sku_id, grade, location HAVING SUM(qty) <> 0 ORDER BY location");
    res.json(rows.map((r) => ({ skuId: r.id, skuCode: r.sku_code, barcode: r.barcode, style: r.style_no, colour: r.colour, size: r.size, firsts: r.firsts, seconds: r.seconds, allocated: r.allocated, ats: Math.max(0, r.firsts - r.allocated), lastReceived: r.last_in, value: r.cost_price === null ? null : money((r.firsts + r.seconds) * Number(r.cost_price)), bins: bins.filter((b) => b.sku_id === r.id).map((b) => ({ grade: b.grade, location: b.location, qty: b.n })) })));
  } catch (e) { fail(res, e); }
});
router.get("/ledger", view, async (req, res) => {
  try {
    const skuId = text(req.query.skuId, 60);
    if (!skuId) throw bad("Choose a SKU.");
    res.json((await query("SELECT * FROM stock_txns WHERE sku_id = $1 ORDER BY id DESC LIMIT 300", [skuId])).map((r) => ({ id: Number(r.id), at: r.at, kind: r.kind, grade: r.grade, qty: Number(r.qty), location: r.location, docType: r.doc_type, docId: r.doc_id, by: r.by_user, note: r.note })));
  } catch (e) { fail(res, e); }
});

// ---------------- receipts ----------------
const SOURCES = ["offline", "examining", "contractor"];
const RCPT_SQL = "SELECT r.*, o.order_no FROM fg_receipts r LEFT JOIN orders o ON o.id = r.order_id";
router.get("/receipts", view, async (_req, res) => {
  try {
    const rows = await query(RCPT_SQL + " ORDER BY r.id DESC LIMIT 200");
    const ls = rows.length ? await query("SELECT receipt_id, SUM(qty_firsts)::int AS f, SUM(qty_seconds)::int AS s, SUM(qty_rejects)::int AS j, count(*)::int AS n FROM fg_receipt_lines WHERE receipt_id = ANY($1::bigint[]) GROUP BY receipt_id", [rows.map((r) => r.id)]) : [];
    res.json(rows.map((r) => { const l = ls.find((x) => Number(x.receipt_id) === Number(r.id)) || { f: 0, s: 0, j: 0, n: 0 }; return { id: Number(r.id), grnNo: r.grn_no, orderId: r.order_id, orderNo: r.order_no || "", source: r.source, receivedBy: r.received_by, note: r.note, at: r.at, lines: l.n, firsts: l.f, seconds: l.s, rejects: l.j }; }));
  } catch (e) { fail(res, e); }
});
// What the lines have made and the scans have passed, not yet received: perfects and rejects of the job's bundles scanned off the line (by colour and size),
// less what earlier receipts have already taken in. The clerk edits it and saves.
router.get("/receipts/suggest", view, async (req, res) => {
  try {
    const orderId = num(req.query.orderId);
    if (orderId === null) throw bad("Choose a job.");
    const order = (await query("SELECT order_no FROM orders WHERE id = $1", [orderId]))[0];
    if (!order) throw missing("Job");
    const skus = await skusOfJob(orderId);
    const scanned = await query("SELECT r.colour, b.size, SUM(b.perfects)::int AS perfects, SUM(b.rejects)::int AS rejects FROM bundles b JOIN bundle_runs r ON r.id = b.run_id WHERE r.order_no = $1 AND b.off_line <> '' GROUP BY r.colour, b.size", [order.order_no]).catch(() => []);
    const got = await query("SELECT l.sku_id, SUM(l.qty_firsts)::int AS f, SUM(l.qty_seconds)::int AS s, SUM(l.qty_rejects)::int AS j FROM fg_receipt_lines l JOIN fg_receipts r ON r.id = l.receipt_id WHERE r.order_id = $1 GROUP BY l.sku_id", [orderId]);
    const sk = await query(SKU_SQL + " WHERE s.id = ANY($1::text[])", [skus.map((x) => x.skuId)]);
    res.json({ orderNo: order.order_no, rows: skus.map((s) => { const scan = scanned.find((x: any) => String(x.colour || "").toLowerCase() === String(s.colour || "").toLowerCase() && String(x.size) === String(s.size)); const g = got.find((x) => x.sku_id === s.skuId) || { f: 0, s: 0, j: 0 }; const meta = sk.find((x) => x.id === s.skuId); return { skuId: s.skuId, skuCode: meta ? meta.sku_code : "", colour: s.colour, size: s.size, ordered: s.ordered, scannedPerfects: scan ? scan.perfects : 0, scannedRejects: scan ? scan.rejects : 0, received: g.f + g.s + g.j, suggestedFirsts: Math.max(0, (scan ? scan.perfects : 0) - g.f - g.s), suggestedRejects: Math.max(0, (scan ? scan.rejects : 0) - g.j) }; }) });
  } catch (e) { fail(res, e); }
});

router.get("/receipts/:id", view, async (req, res) => {
  try {
    const r = (await query(RCPT_SQL + " WHERE r.id = $1", [Number(req.params.id)]))[0];
    if (!r) throw missing("Receipt");
    const ls = await query("SELECT l.*, s.sku_code, s.barcode, s.size, st.style_no, COALESCE(cw.name, cw.code, '') AS colour FROM fg_receipt_lines l JOIN skus s ON s.id = l.sku_id LEFT JOIN styles st ON st.id = s.style_id LEFT JOIN style_colourways cw ON cw.id = NULLIF(s.colourway_id,'') WHERE l.receipt_id = $1 ORDER BY l.id", [r.id]);
    res.json({ id: Number(r.id), grnNo: r.grn_no, orderNo: r.order_no || "", source: r.source, receivedBy: r.received_by, note: r.note, at: r.at, lines: ls.map((l) => ({ skuId: l.sku_id, skuCode: l.sku_code, style: l.style_no, colour: l.colour, size: l.size, qtyFirsts: l.qty_firsts, qtySeconds: l.qty_seconds, qtyRejects: l.qty_rejects, rejectReasons: l.reject_reasons, location: l.location })) });
  } catch (e) { fail(res, e); }
});

router.post("/receipts", edit, async (req, res) => {
  try {
    const b = req.body || {};
    const source = text(b.source, 12) || "examining";
    if (!SOURCES.includes(source)) throw bad("The source must be one of " + SOURCES.join(", ") + ".");
    const orderId = num(b.orderId);
    if (orderId !== null && !(await query("SELECT 1 FROM orders WHERE id = $1", [orderId])).length) throw bad("That job does not exist.");
    const lines: any[] = Array.isArray(b.lines) ? b.lines : [];
    if (!lines.length) throw bad("Add at least one line.");
    const by = text(b.receivedBy, 80) || actor(req);
    const prepared: { skuId: string; f: number; s: number; j: number; reasons: Record<string, number>; location: string }[] = [];
    for (const [i, l] of lines.entries()) {
      const skuId = text(l.skuId, 60);
      const sku = (await query("SELECT id FROM skus WHERE id = $1", [skuId]))[0];
      if (!sku) throw bad("Line " + (i + 1) + ": choose the SKU.");
      const f = Number(l.qtyFirsts ?? 0), s = Number(l.qtySeconds ?? 0), j = Number(l.qtyRejects ?? 0);
      for (const [k, v] of [["firsts", f], ["seconds", s], ["rejects", j]] as [string, number][]) if (!Number.isInteger(v) || v < 0) throw bad("Line " + (i + 1) + ": " + k + " must be a whole number, 0 or more.");
      if (f + s + j === 0) continue;
      const reasons: Record<string, number> = {};
      if (l.rejectReasons && typeof l.rejectReasons === "object") for (const [k, v] of Object.entries(l.rejectReasons)) if (Number(v) > 0) reasons[text(k, 80)] = Number(v);
      const rs = Object.values(reasons).reduce((a, n) => a + n, 0);
      if (j > 0 && rs !== j) throw bad("Line " + (i + 1) + ": the reject reasons add up to " + rs + " but " + j + " are rejected. Give a reason for each.");
      if (orderId !== null && !(await unitRowFor(orderId, skuId))) throw bad("Line " + (i + 1) + ": that SKU is not on the job.");
      prepared.push({ skuId, f, s, j, reasons, location: text(l.location, 40) });
    }
    if (!prepared.length) throw bad("Every line has no quantity.");
    const id = await withTx(async (q) => {
      if (orderId !== null) {
        // Lock the job so two overlapping receipts take turns, then check the 110% limit against what is really received, counting earlier lines of this same request.
        await q("SELECT id FROM orders WHERE id = $1 FOR UPDATE", [orderId]);
        const addedBySku = new Map<string, number>();
        for (const [i, p] of prepared.entries()) {
          const row = await unitRowFor(orderId, p.skuId, q);
          if (!row) throw bad("Line " + (i + 1) + ": that SKU is not on the job.");
          const ordered = Number((await q("SELECT ordered FROM order_units WHERE order_colourway_id = $1 AND size = $2", [row.cwRow, row.size]))[0].ordered);
          const got = Number((await q("SELECT COALESCE(SUM(l.qty_firsts + l.qty_seconds + l.qty_rejects),0)::int AS n FROM fg_receipt_lines l JOIN fg_receipts r ON r.id = l.receipt_id WHERE r.order_id = $1 AND l.sku_id = $2", [orderId, p.skuId]))[0].n);
          const total = got + (addedBySku.get(p.skuId) || 0) + p.f + p.s + p.j;
          if (total > Math.ceil(ordered * 1.1)) throw bad("Line " + (i + 1) + ": " + total + " would be more than 110% of the " + ordered + " ordered.");
          addedBySku.set(p.skuId, (addedBySku.get(p.skuId) || 0) + p.f + p.s + p.j);
        }
      }
      const no = await nextDocNo("GRN", q);
      const ins = await q("INSERT INTO fg_receipts (grn_no, order_id, ppo_id, source, received_by, note) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [no, orderId, num(b.ppoId), source, by, text(b.note, 300)]);
      for (const p of prepared) {
        const cost = Number((await q("SELECT cost_price FROM skus WHERE id = $1", [p.skuId]))[0].cost_price ?? 0) || null;
        const rl = await q("INSERT INTO fg_receipt_lines (receipt_id, sku_id, qty_firsts, qty_seconds, qty_rejects, reject_reasons, location) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id", [ins[0].id, p.skuId, p.f, p.s, p.j, JSON.stringify(p.reasons), p.location]);
        if (p.f) await fgTxn({ kind: "FG_IN", skuId: p.skuId, grade: "first", qty: p.f, location: p.location, doc: ["GRN", no, String(rl[0].id)], by, orderId, cost, cp: ["source", source] }, q);
        if (p.s) await fgTxn({ kind: "FG_IN", skuId: p.skuId, grade: "second", qty: p.s, location: p.location, doc: ["GRN", no, String(rl[0].id)], by, orderId, cost, cp: ["source", source] }, q);
        if (orderId !== null && p.f + p.s > 0) { const row = await unitRowFor(orderId, p.skuId, q); if (row) await q("UPDATE order_units SET packed = packed + $3 WHERE order_colourway_id = $1 AND size = $2", [row.cwRow, row.size, p.f + p.s]); }
      }
      return Number(ins[0].id);
    });
    await audit(req, "create", "fg_receipt", id);
    res.status(201).json({ id, grnNo: (await query("SELECT grn_no FROM fg_receipts WHERE id = $1", [id]))[0].grn_no });
  } catch (e) { fail(res, e); }
});

// ---------------- picks ----------------
const PICK_SQL = "SELECT p.*, so.so_no, so.customer_po, c.name AS customer_name FROM fg_picks p JOIN sales_orders so ON so.id = p.sales_order_id LEFT JOIN customers c ON c.id = so.customer_id";
async function pickLines(pickId: number) {
  return query("SELECT l.*, s.sku_code, s.barcode, s.size, st.style_no, COALESCE(cw.name, cw.code, '') AS colour, COALESCE((SELECT SUM(cl.qty) FROM carton_lines cl JOIN cartons c ON c.id = cl.carton_id WHERE c.pick_id = l.pick_id AND cl.sku_id = l.sku_id),0)::int AS packed_sku FROM fg_pick_lines l JOIN skus s ON s.id = l.sku_id LEFT JOIN styles st ON st.id = s.style_id LEFT JOIN style_colourways cw ON cw.id = NULLIF(s.colourway_id,'') WHERE l.pick_id = $1 ORDER BY l.location, s.sku_code, l.id", [pickId]);
}
const pickOut = async (p: any) => {
  const ls = await pickLines(Number(p.id));
  const cartons = await query("SELECT c.*, (SELECT COALESCE(SUM(qty),0)::int FROM carton_lines WHERE carton_id = c.id) AS units FROM cartons c WHERE c.pick_id = $1 ORDER BY c.id", [p.id]);
  const packedBySku = new Map<string, number>(); for (const l of ls) packedBySku.set(l.sku_id, Number(l.packed_sku));
  return { id: Number(p.id), pickNo: p.pick_no, salesOrderId: Number(p.sales_order_id), soNo: p.so_no, customerPo: p.customer_po, customer: p.customer_name || "", status: p.status, pickedBy: p.picked_by, createdAt: p.created_at,
    lines: ls.map((l) => ({ id: Number(l.id), soLineId: Number(l.so_line_id), skuId: l.sku_id, skuCode: l.sku_code, barcode: l.barcode, style: l.style_no, colour: l.colour, size: l.size, location: l.location, qtyPick: l.qty_pick, qtyPicked: l.qty_picked, qtyShipped: l.qty_shipped })),
    packed: Array.from(packedBySku.entries()).map(([skuId, qty]) => ({ skuId, qty })), cartons: cartons.map((c) => ({ id: Number(c.id), cartonNo: c.carton_no, barcode: c.barcode, weightKg: c.weight_kg === null ? null : Number(c.weight_kg), dims: c.dims, closed: c.closed, shipmentId: c.shipment_id === null ? null : Number(c.shipment_id), units: c.units })) };
};
router.get("/picks", view, async (_req, res) => {
  try {
    const rows = await query(PICK_SQL + " ORDER BY (p.status = 'shipped'), p.id DESC LIMIT 200");
    const ls = rows.length ? await query("SELECT pick_id, SUM(qty_pick)::int AS q, SUM(qty_picked)::int AS d FROM fg_pick_lines WHERE pick_id = ANY($1::bigint[]) GROUP BY pick_id", [rows.map((r) => r.id)]) : [];
    res.json(rows.map((p) => { const l = ls.find((x) => Number(x.pick_id) === Number(p.id)) || { q: 0, d: 0 }; return { id: Number(p.id), pickNo: p.pick_no, soNo: p.so_no, customerPo: p.customer_po, customer: p.customer_name || "", status: p.status, units: l.q, picked: l.d, createdAt: p.created_at }; }));
  } catch (e) { fail(res, e); }
});
router.get("/picks/:id", view, async (req, res) => {
  try { const p = (await query(PICK_SQL + " WHERE p.id = $1", [Number(req.params.id)]))[0]; if (!p) throw missing("Pick"); res.json(await pickOut(p)); } catch (e) { fail(res, e); }
});

// A pick for what is allocated to the order and not yet on a pick: each line is split across the bins that hold the stock.
router.post("/picks", edit, async (req, res) => {
  try {
    const soId = num(req.body && req.body.salesOrderId);
    if (soId === null) throw bad("Choose the sales order.");
    const so = (await query("SELECT status FROM sales_orders WHERE id = $1", [soId]))[0];
    if (!so) throw missing("Sales order");
    if (["cancelled", "closed", "shipped", "invoiced"].includes(so.status)) throw bad("A " + so.status + " order cannot be picked.");
    const id = await withTx(async (q) => {
      // Lock the sales order so two overlapping picks cannot both take the same allocation.
      const locked = (await q("SELECT status FROM sales_orders WHERE id = $1 FOR UPDATE", [soId]))[0];
      if (!locked) throw missing("Sales order");
      if (["cancelled", "closed", "shipped", "invoiced"].includes(locked.status)) throw bad("A " + locked.status + " order cannot be picked.");
      const lines = await q("SELECT l.id, l.sku_id, l.qty_allocated, COALESCE((SELECT SUM(pl.qty_pick - pl.qty_shipped) FROM fg_pick_lines pl JOIN fg_picks p ON p.id = pl.pick_id WHERE pl.so_line_id = l.id),0)::int AS on_picks FROM sales_order_lines l WHERE l.sales_order_id = $1 ORDER BY l.id", [soId]);
      const todo = lines.map((l) => ({ l, qty: l.qty_allocated - l.on_picks })).filter((x) => x.qty > 0);
      if (!todo.length) throw bad("Everything allocated to this order is already on a pick. Allocate stock first.");
      const no = await nextDocNo("PK", q);
      const ins = await q("INSERT INTO fg_picks (pick_no, sales_order_id, created_by) VALUES ($1,$2,$3) RETURNING id", [no, soId, actor(req)]);
      for (const { l, qty } of todo) {
        // bins holding firsts, less what other open pick lines have already taken from each
        const bins = await q("SELECT b.location, b.n - COALESCE((SELECT SUM(pl.qty_pick - pl.qty_shipped) FROM fg_pick_lines pl WHERE pl.sku_id = $1 AND pl.location = b.location),0) AS free FROM (SELECT location, SUM(qty)::int AS n FROM stock_txns WHERE sku_id = $1 AND grade = 'first' GROUP BY location HAVING SUM(qty) > 0) b ORDER BY 2 DESC", [l.sku_id]);
        let left = qty;
        for (const b of bins) { if (left <= 0) break; const t = Math.min(left, Number(b.free)); if (t <= 0) continue; await q("INSERT INTO fg_pick_lines (pick_id, so_line_id, sku_id, location, qty_pick) VALUES ($1,$2,$3,$4,$5)", [ins[0].id, l.id, l.sku_id, b.location, t]); left -= t; }
        if (left > 0) await q("INSERT INTO fg_pick_lines (pick_id, so_line_id, sku_id, location, qty_pick) VALUES ($1,$2,$3,'',$4)", [ins[0].id, l.id, l.sku_id, left]);
      }
      return Number(ins[0].id);
    });
    await audit(req, "create", "fg_pick", id);
    res.status(201).json(await pickOut((await query(PICK_SQL + " WHERE p.id = $1", [id]))[0]));
  } catch (e) { fail(res, e); }
});

const refreshPick = async (pickId: number, q: (t: string, p?: unknown[]) => Promise<any[]> = query) => {
  const p = (await q("SELECT status FROM fg_picks WHERE id = $1", [pickId]))[0];
  if (!p || p.status === "shipped") return;
  const ls = await q("SELECT qty_pick, qty_picked, qty_shipped FROM fg_pick_lines WHERE pick_id = $1", [pickId]);
  const packed = Number((await q("SELECT COALESCE(SUM(cl.qty),0)::int AS n FROM carton_lines cl JOIN cartons c ON c.id = cl.carton_id WHERE c.pick_id = $1", [pickId]))[0].n);
  const open = Number((await q("SELECT count(*)::int AS n FROM cartons WHERE pick_id = $1 AND NOT closed", [pickId]))[0].n);
  const need = ls.reduce((a, l) => a + l.qty_pick, 0), picked = ls.reduce((a, l) => a + l.qty_picked, 0);
  let st = "unpicked";
  if (ls.length && ls.every((l) => l.qty_shipped >= l.qty_pick)) st = "shipped";
  else if (need > 0 && picked >= need) st = packed >= need && open === 0 ? "packed" : "picked";
  await q("UPDATE fg_picks SET status = $2 WHERE id = $1", [pickId, st]);
};
const refreshSoPicked = async (soId: number, q: (t: string, p?: unknown[]) => Promise<any[]> = query) => {
  await q("UPDATE sales_order_lines l SET qty_picked = COALESCE((SELECT SUM(pl.qty_picked - pl.qty_shipped) FROM fg_pick_lines pl WHERE pl.so_line_id = l.id),0) WHERE l.sales_order_id = $1", [soId]);
};

// Pick: say how many were picked on each line (up to the quantity asked, and no more than is in the bin).
router.post("/picks/:id/pick", edit, async (req, res) => {
  try {
    const id = Number(req.params.id), b = req.body || {};
    const p = (await query("SELECT * FROM fg_picks WHERE id = $1", [id]))[0];
    if (!p) throw missing("Pick");
    if (p.status === "shipped") throw bad("This pick has been shipped.");
    const want: any[] = b.all ? (await query("SELECT id, qty_pick FROM fg_pick_lines WHERE pick_id = $1", [id])).map((l) => ({ lineId: Number(l.id), qtyPicked: l.qty_pick })) : (Array.isArray(b.lines) ? b.lines : []);
    if (!want.length) throw bad("Say what was picked.");
    await withTx(async (q) => {
      // Lock the pick, then check again that it is still open.
      const lockedPick = (await q("SELECT status FROM fg_picks WHERE id = $1 FOR UPDATE", [id]))[0];
      if (!lockedPick) throw missing("Pick");
      if (lockedPick.status === "shipped") throw bad("This pick has been shipped.");
      for (const w of want) {
        const l = (await q("SELECT * FROM fg_pick_lines WHERE id = $1 AND pick_id = $2 FOR UPDATE", [Number(w.lineId), id]))[0];
        if (!l) throw bad("Line " + w.lineId + " is not on this pick.");
        const n = Number(w.qtyPicked);
        if (!Number.isInteger(n) || n < 0 || n > l.qty_pick) throw bad("Picked must be a whole number from 0 to " + l.qty_pick + ".");
        if (n < l.qty_shipped) throw bad("More than that has already shipped from this line.");
        if (n > 0 && l.location !== "" && (await onHand(l.sku_id, "first", l.location, q)) < n) throw bad("Only " + (await onHand(l.sku_id, "first", l.location, q)) + " in bin " + l.location + ".");
        await q("UPDATE fg_pick_lines SET qty_picked = $2 WHERE id = $1", [l.id, n]);
      }
      await q("UPDATE fg_picks SET picked_by = $2 WHERE id = $1", [id, actor(req)]);
      await refreshPick(id, q); await refreshSoPicked(Number(p.sales_order_id), q);
    });
    res.json(await pickOut((await query(PICK_SQL + " WHERE p.id = $1", [id]))[0]));
  } catch (e) { fail(res, e); }
});

// ---------------- cartons: scan and pack ----------------
router.post("/picks/:id/cartons", edit, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const p = (await query("SELECT status FROM fg_picks WHERE id = $1", [id]))[0];
    if (!p) throw missing("Pick");
    if (p.status === "shipped") throw bad("This pick has been shipped.");
    if (!(await query("SELECT 1 FROM fg_pick_lines WHERE pick_id = $1 AND qty_picked > 0", [id])).length) throw bad("Pick something before packing.");
    const { no, r } = await withTx(async (q) => {
      const n = await nextDocNo("CT", q, 6);
      return { no: n, r: await q("INSERT INTO cartons (pick_id, carton_no, barcode) VALUES ($1,$2,$3) RETURNING id", [id, n, n.replace("-", "")]) };
    });
    res.status(201).json({ id: Number(r[0].id), cartonNo: no, barcode: no.replace("-", "") });
  } catch (e) { fail(res, e); }
});

// A scan puts a SKU into the carton: by its barcode or code. It must be on the pick, and no more than was picked can be packed.
router.post("/cartons/:id/scan", edit, async (req, res) => {
  try {
    const id = Number(req.params.id), b = req.body || {};
    const c = (await query("SELECT * FROM cartons WHERE id = $1", [id]))[0];
    if (!c) throw missing("Carton");
    if (c.closed) throw bad("This carton is closed.");
    const code = text(b.barcode, 80);
    const qty = b.qty === undefined || b.qty === "" ? 1 : Number(b.qty);
    if (!code) throw bad("Scan the SKU barcode.");
    if (!Number.isInteger(qty) || qty < 1) throw bad("The quantity must be a whole number, 1 or more.");
    const sku = (await query("SELECT id, sku_code FROM skus WHERE upper(barcode) = upper($1) OR upper(sku_code) = upper($1)", [code]))[0];
    if (!sku) throw bad("No SKU has the barcode " + code + ".");
    // Lock the pick so two fast scans cannot both pass the packed-so-far check.
    const out = await withTx(async (q) => {
      await q("SELECT id FROM fg_picks WHERE id = $1 FOR UPDATE", [c.pick_id]);
      if ((await q("SELECT closed FROM cartons WHERE id = $1", [id]))[0]?.closed) throw bad("This carton is closed.");
      const picked = Number((await q("SELECT COALESCE(SUM(qty_picked),0)::int AS n FROM fg_pick_lines WHERE pick_id = $1 AND sku_id = $2", [c.pick_id, sku.id]))[0].n);
      if (!picked) throw bad(sku.sku_code + " is not on this pick.");
      const packed = Number((await q("SELECT COALESCE(SUM(cl.qty),0)::int AS n FROM carton_lines cl JOIN cartons ct ON ct.id = cl.carton_id WHERE ct.pick_id = $1 AND cl.sku_id = $2", [c.pick_id, sku.id]))[0].n);
      if (packed + qty > picked) throw bad("Only " + picked + " of " + sku.sku_code + " were picked and " + packed + " are already packed.");
      await q("INSERT INTO carton_lines (carton_id, sku_id, qty) VALUES ($1,$2,$3) ON CONFLICT (carton_id, sku_id) DO UPDATE SET qty = carton_lines.qty + $3", [id, sku.id, qty]);
      return { packed, picked };
    });
    res.json({ skuCode: sku.sku_code, added: qty, packedOnPick: out.packed + qty, picked: out.picked });
  } catch (e) { fail(res, e); }
});
router.delete("/cartons/:id/lines/:skuId", edit, async (req, res) => {
  try {
    const c = (await query("SELECT closed FROM cartons WHERE id = $1", [Number(req.params.id)]))[0];
    if (!c) throw missing("Carton");
    if (c.closed) throw bad("This carton is closed.");
    const r = await query("DELETE FROM carton_lines WHERE carton_id = $1 AND sku_id = $2 RETURNING sku_id", [Number(req.params.id), String(req.params.skuId)]);
    if (!r.length) throw missing("That SKU in the carton");
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
router.post("/cartons/:id/close", edit, async (req, res) => {
  try {
    const id = Number(req.params.id), b = req.body || {};
    const c = (await query("SELECT * FROM cartons WHERE id = $1", [id]))[0];
    if (!c) throw missing("Carton");
    if (c.closed) throw bad("This carton is already closed.");
    if (!(await query("SELECT 1 FROM carton_lines WHERE carton_id = $1", [id])).length) throw bad("The carton is empty.");
    const w = b.weightKg === undefined || b.weightKg === "" ? null : Number(b.weightKg);
    if (w !== null && (!Number.isFinite(w) || w <= 0)) throw bad("The weight must be more than 0.");
    await query("UPDATE cartons SET closed = TRUE, weight_kg = $2, dims = $3 WHERE id = $1", [id, w, text(b.dims, 40)]);
    await refreshPick(Number(c.pick_id));
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
router.get("/cartons/:id", view, async (req, res) => {
  try {
    const c = (await query("SELECT c.*, p.pick_no, so.so_no, cu.name AS customer FROM cartons c JOIN fg_picks p ON p.id = c.pick_id JOIN sales_orders so ON so.id = p.sales_order_id LEFT JOIN customers cu ON cu.id = so.customer_id WHERE c.id = $1", [Number(req.params.id)]))[0];
    if (!c) throw missing("Carton");
    const ls = await query("SELECT cl.qty, s.sku_code, s.barcode, s.size, st.style_no, COALESCE(cw.name, cw.code, '') AS colour, sl.customer_sku FROM carton_lines cl JOIN skus s ON s.id = cl.sku_id LEFT JOIN styles st ON st.id = s.style_id LEFT JOIN style_colourways cw ON cw.id = NULLIF(s.colourway_id,'') LEFT JOIN sales_order_lines sl ON sl.sales_order_id = (SELECT sales_order_id FROM fg_picks WHERE id = $2) AND sl.sku_id = cl.sku_id WHERE cl.carton_id = $1 ORDER BY s.sku_code", [c.id, c.pick_id]);
    res.json({ id: Number(c.id), cartonNo: c.carton_no, barcode: c.barcode, pickNo: c.pick_no, soNo: c.so_no, customer: c.customer || "", weightKg: c.weight_kg === null ? null : Number(c.weight_kg), dims: c.dims, closed: c.closed, lines: ls.map((l) => ({ skuCode: l.sku_code, barcode: l.barcode, style: l.style_no, colour: l.colour, size: l.size, customerSku: l.customer_sku || "", qty: l.qty })) });
  } catch (e) { fail(res, e); }
});

// ---------------- shipments ----------------
const SHIP_SQL = "SELECT s.*, c.name AS customer_name, c.vat_no, c.ship_to, to_char(s.etd,'YYYY-MM-DD') AS etd_s, to_char(s.eta,'YYYY-MM-DD') AS eta_s FROM shipments s LEFT JOIN customers c ON c.id = s.customer_id";
async function shipOut(s: any) {
  const cartons = await query("SELECT c.id, c.carton_no, c.barcode, c.weight_kg, c.dims, p.sales_order_id, so.so_no, so.customer_po, so.ship_to_code, (SELECT COALESCE(SUM(qty),0)::int FROM carton_lines WHERE carton_id = c.id) AS units FROM cartons c JOIN fg_picks p ON p.id = c.pick_id JOIN sales_orders so ON so.id = p.sales_order_id WHERE c.shipment_id = $1 ORDER BY c.id", [s.id]);
  const lines = await query("SELECT s2.sku_code, s2.barcode, s2.size, st.style_no, COALESCE(cw.name, cw.code, '') AS colour, SUM(cl.qty)::int AS qty, sl.unit_price, sl.customer_sku, so.so_no, so.customer_po FROM carton_lines cl JOIN cartons c ON c.id = cl.carton_id JOIN fg_picks p ON p.id = c.pick_id JOIN sales_orders so ON so.id = p.sales_order_id JOIN skus s2 ON s2.id = cl.sku_id LEFT JOIN styles st ON st.id = s2.style_id LEFT JOIN style_colourways cw ON cw.id = NULLIF(s2.colourway_id,'') LEFT JOIN sales_order_lines sl ON sl.sales_order_id = so.id AND sl.sku_id = cl.sku_id WHERE c.shipment_id = $1 GROUP BY s2.sku_code, s2.barcode, s2.size, st.style_no, cw.name, cw.code, sl.unit_price, sl.customer_sku, so.so_no, so.customer_po ORDER BY so.so_no, s2.sku_code", [s.id]);
  const shipTo = (Array.isArray(s.ship_to) ? s.ship_to : []).find((x: any) => cartons.some((c) => c.ship_to_code && x.code === c.ship_to_code)) || null;
  return { id: Number(s.id), shipNo: s.ship_no, customerId: s.customer_id, customerName: s.customer_name || "", vatNo: s.vat_no || "", shipTo, salesOrderIds: s.sales_order_ids, carrier: s.carrier, vehicleReg: s.vehicle_reg, driver: s.driver, dcBookingRef: s.dc_booking_ref, vessel: s.vessel, etd: s.etd_s, eta: s.eta_s, shippedAt: s.shipped_at, signedBy: s.signed_by, status: s.status, podRef: s.pod_ref, createdBy: s.created_by,
    cartons: cartons.map((c) => ({ id: Number(c.id), cartonNo: c.carton_no, barcode: c.barcode, weightKg: c.weight_kg === null ? null : Number(c.weight_kg), dims: c.dims, soNo: c.so_no, units: c.units })),
    lines: lines.map((l) => ({ soNo: l.so_no, customerPo: l.customer_po, skuCode: l.sku_code, style: l.style_no, colour: l.colour, size: l.size, customerSku: l.customer_sku || "", qty: l.qty, unitPrice: l.unit_price === null ? null : Number(l.unit_price) })),
    units: cartons.reduce((a, c) => a + c.units, 0), weightKg: money(cartons.reduce((a, c) => a + (c.weight_kg === null ? 0 : Number(c.weight_kg)), 0)) };
}
router.get("/shipments", view, async (_req, res) => {
  try {
    const rows = await query(SHIP_SQL + " ORDER BY s.id DESC LIMIT 200");
    const cs = rows.length ? await query("SELECT shipment_id, count(*)::int AS n, (SELECT COALESCE(SUM(cl.qty),0)::int FROM carton_lines cl WHERE cl.carton_id IN (SELECT id FROM cartons x WHERE x.shipment_id = c.shipment_id)) AS units FROM cartons c WHERE shipment_id = ANY($1::bigint[]) GROUP BY shipment_id", [rows.map((r) => r.id)]) : [];
    res.json(rows.map((s) => { const c = cs.find((x) => Number(x.shipment_id) === Number(s.id)) || { n: 0, units: 0 }; return { id: Number(s.id), shipNo: s.ship_no, customerName: s.customer_name || "", carrier: s.carrier, vehicleReg: s.vehicle_reg, dcBookingRef: s.dc_booking_ref, status: s.status, shippedAt: s.shipped_at, cartons: c.n, units: c.units, signedBy: s.signed_by }; }));
  } catch (e) { fail(res, e); }
});
router.get("/shipments/:id", view, async (req, res) => {
  try { const s = (await query(SHIP_SQL + " WHERE s.id = $1", [Number(req.params.id)]))[0]; if (!s) throw missing("Shipment"); res.json(await shipOut(s)); } catch (e) { fail(res, e); }
});
// cartons: closed cartons not yet on a shipment. All must be for the same customer.
router.get("/cartons-ready", view, async (_req, res) => {
  try {
    const rows = await query("SELECT c.id, c.carton_no, c.weight_kg, so.so_no, so.customer_id, cu.name AS customer, (SELECT COALESCE(SUM(qty),0)::int FROM carton_lines WHERE carton_id = c.id) AS units FROM cartons c JOIN fg_picks p ON p.id = c.pick_id JOIN sales_orders so ON so.id = p.sales_order_id LEFT JOIN customers cu ON cu.id = so.customer_id WHERE c.closed AND c.shipment_id IS NULL ORDER BY cu.name, c.id");
    res.json(rows.map((r) => ({ id: Number(r.id), cartonNo: r.carton_no, soNo: r.so_no, customerId: r.customer_id, customer: r.customer || "", units: r.units, weightKg: r.weight_kg === null ? null : Number(r.weight_kg) })));
  } catch (e) { fail(res, e); }
});
router.post("/shipments", edit, async (req, res) => {
  try {
    const b = req.body || {};
    const ids: number[] = (Array.isArray(b.cartonIds) ? b.cartonIds : []).map(Number).filter(Number.isInteger);
    if (!ids.length) throw bad("Choose at least one closed carton.");
    const cs = await query("SELECT c.id, c.closed, c.shipment_id, so.id AS so_id, so.customer_id FROM cartons c JOIN fg_picks p ON p.id = c.pick_id JOIN sales_orders so ON so.id = p.sales_order_id WHERE c.id = ANY($1::bigint[])", [ids]);
    if (cs.length !== ids.length) throw bad("One of the cartons does not exist.");
    if (cs.some((c) => !c.closed)) throw bad("Every carton must be closed before it is shipped.");
    if (cs.some((c) => c.shipment_id !== null)) throw bad("One of the cartons is already on a shipment.");
    if (new Set(cs.map((c) => c.customer_id)).size > 1) throw bad("A shipment goes to one customer. These cartons are for more than one.");
    for (const k of ["etd", "eta"]) if (b[k] && !isDay(b[k])) throw bad("The " + k.toUpperCase() + " must be yyyy-mm-dd.");
    const id = await withTx(async (q) => {
      const no = await nextDocNo("SH", q);
      const ins = await q("INSERT INTO shipments (ship_no, customer_id, sales_order_ids, carrier, vehicle_reg, driver, dc_booking_ref, vessel, etd, eta, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id", [no, cs[0].customer_id, JSON.stringify(Array.from(new Set(cs.map((c) => Number(c.so_id))))), text(b.carrier, 80), text(b.vehicleReg, 20), text(b.driver, 80), text(b.dcBookingRef, 60), text(b.vessel, 80), b.etd || null, b.eta || null, actor(req)]);
      // Only cartons still free are taken; if another request got there first the whole save rolls back.
      const taken = await q("UPDATE cartons SET shipment_id = $2 WHERE id = ANY($1::bigint[]) AND shipment_id IS NULL AND closed RETURNING id", [ids, ins[0].id]);
      if (taken.length !== ids.length) throw bad("One of the cartons is already on a shipment.");
      return Number(ins[0].id);
    });
    await audit(req, "create", "shipment", id);
    res.status(201).json(await shipOut((await query(SHIP_SQL + " WHERE s.id = $1", [id]))[0]));
  } catch (e) { fail(res, e); }
});

// Shipping: the goods leave. A job with a failed AQL audit cannot ship. The stock comes off the ledger, the order lines and the job's dispatched units are updated,
// and a job whose units are all dispatched is marked dispatched (which is what the on-time and in-full reports read).
router.post("/shipments/:id/ship", shipPerm, async (req, res) => {
  try {
    const id = Number(req.params.id), b = req.body || {};
    const s = (await query("SELECT * FROM shipments WHERE id = $1", [id]))[0];
    if (!s) throw missing("Shipment");
    if (s.status !== "planned") throw bad("This shipment is already " + s.status + ".");
    const signedBy = text(b.signedBy, 80), signature = text(b.signature, 80);
    if (!signedBy || !signature) throw bad("The person releasing the goods must sign (name and signature).");
    const sos = await query("SELECT DISTINCT so.id, so.so_no, so.order_id FROM cartons c JOIN fg_picks p ON p.id = c.pick_id JOIN sales_orders so ON so.id = p.sales_order_id WHERE c.shipment_id = $1", [id]);
    const blocked: string[] = [];
    for (const so of sos) if (so.order_id) { const a = await aqlStatus(Number(so.order_id)); if (a.blocksShipment) blocked.push(so.so_no + " (AQL audit " + (a.latest ? a.latest.auditNo : "") + " failed)"); }
    if (blocked.length) throw bad("Held from shipping: " + blocked.join(", ") + ". Audit again and pass first.");
    const today = saToday();
    await withTx(async (q) => {
      // Claim the shipment first. A second click (or a second tab) finds no planned row and stops, so stock is never shipped twice. A later failure rolls this back.
      const claimed = await q("UPDATE shipments SET status = 'shipped', shipped_at = now(), signed_by = $2, signature = $3 WHERE id = $1 AND status = 'planned' RETURNING id", [id, signedBy, signature]);
      if (!claimed.length) throw bad("This shipment is already shipped or was just shipped.");
      const packed = await q("SELECT cl.sku_id, SUM(cl.qty)::int AS qty, p.id AS pick_id, p.sales_order_id FROM carton_lines cl JOIN cartons c ON c.id = cl.carton_id JOIN fg_picks p ON p.id = c.pick_id WHERE c.shipment_id = $1 GROUP BY cl.sku_id, p.id, p.sales_order_id", [id]);
      for (const row of packed) {
        let left = row.qty;
        const pls = await q("SELECT * FROM fg_pick_lines WHERE pick_id = $1 AND sku_id = $2 ORDER BY id", [row.pick_id, row.sku_id]);
        for (const pl of pls) {
          if (left <= 0) break;
          const take = Math.min(left, pl.qty_picked - pl.qty_shipped);
          if (take <= 0) continue;
          if (await onHand(row.sku_id, "first", pl.location, q) < take) throw bad("Not enough " + row.sku_id + " in bin " + (pl.location || "(none)") + " to ship " + take + ".");
          await fgTxn({ kind: "FG_SHIP", skuId: row.sku_id, grade: "first", qty: -take, location: pl.location, doc: ["SH", s.ship_no, String(pl.id)], by: signedBy, cp: ["customer", s.customer_id] }, q);
          await q("UPDATE fg_pick_lines SET qty_shipped = qty_shipped + $2 WHERE id = $1", [pl.id, take]);
          left -= take;
        }
        if (left > 0) throw bad("More of " + row.sku_id + " is in the cartons than was picked.");
        const sl = (await q("SELECT id FROM sales_order_lines WHERE sales_order_id = $1 AND sku_id = $2", [row.sales_order_id, row.sku_id]))[0];
        await q("UPDATE sales_order_lines SET qty_shipped = qty_shipped + $2, qty_allocated = GREATEST(0, qty_allocated - $2) WHERE id = $1", [sl.id, row.qty]);
        let rem = row.qty;
        for (const a of await q("SELECT id, qty FROM allocations WHERE so_line_id = $1 ORDER BY id", [sl.id])) { if (rem <= 0) break; const t = Math.min(rem, a.qty); if (t === a.qty) await q("DELETE FROM allocations WHERE id = $1", [a.id]); else await q("UPDATE allocations SET qty = qty - $2 WHERE id = $1", [a.id, t]); rem -= t; }
        const so = sos.find((x) => Number(x.id) === Number(row.sales_order_id));
        if (so && so.order_id) { const ur = await unitRowFor(Number(so.order_id), row.sku_id, q); if (ur) await q("UPDATE order_units SET dispatched = dispatched + $3 WHERE order_colourway_id = $1 AND size = $2", [ur.cwRow, ur.size, row.qty]); }
      }
      for (const so of sos) {
        await refreshSoPicked(Number(so.id), q);
        for (const pk of await q("SELECT id FROM fg_picks WHERE sales_order_id = $1", [so.id])) await refreshPick(Number(pk.id), q);
        await recomputeSo(Number(so.id), q);
        if (so.order_id) {
          await recomputeOrderTotals(Number(so.order_id), q);
          const left = (await q("SELECT COALESCE(SUM(GREATEST(ordered - dispatched, 0)),0)::int AS n FROM order_units WHERE order_id = $1", [so.order_id]))[0].n;
          if (Number(left) === 0) await q("UPDATE orders SET status = 'Dispatched', dispatched_date = $2 WHERE id = $1 AND COALESCE(dispatched_date,'') = ''", [so.order_id, today]);
          else await q("UPDATE orders SET status = CASE WHEN status ILIKE '%dispatch%' THEN status ELSE 'Part Delivered' END WHERE id = $1", [so.order_id]);
        }
      }
    });
    await audit(req, "ship", "shipment", id);
    res.json(await shipOut((await query(SHIP_SQL + " WHERE s.id = $1", [id]))[0]));
  } catch (e) { fail(res, e); }
});
router.post("/shipments/:id/deliver", edit, async (req, res) => {
  try {
    const ref = text(req.body && req.body.podRef, 80);
    if (!ref) throw bad("Enter the proof of delivery reference (the signed delivery note number or the DC's receipt).");
    const r = await query("UPDATE shipments SET status = 'delivered', pod_ref = $2 WHERE id = $1 AND status = 'shipped' RETURNING id", [Number(req.params.id), ref]);
    if (!r.length) throw bad("Only a shipped shipment can be marked delivered.");
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
router.delete("/shipments/:id", edit, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const s = (await query("SELECT status FROM shipments WHERE id = $1", [id]))[0];
    if (!s) throw missing("Shipment");
    if (s.status !== "planned") throw bad("Only a planned shipment can be cancelled.");
    await withTx(async (q) => { await q("UPDATE cartons SET shipment_id = NULL WHERE shipment_id = $1", [id]); await q("DELETE FROM shipments WHERE id = $1", [id]); });
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// ---------------- returns, adjustments, transfers ----------------
router.get("/returns", view, async (_req, res) => {
  try {
    const rows = await query("SELECT r.*, c.name AS customer, so.so_no, rc.name AS reason, (SELECT COALESCE(SUM(qty),0)::int FROM fg_return_lines l WHERE l.return_id = r.id) AS units FROM fg_returns r LEFT JOIN customers c ON c.id = r.customer_id LEFT JOIN sales_orders so ON so.id = r.sales_order_id LEFT JOIN reason_codes rc ON rc.id = r.reason_id ORDER BY r.id DESC LIMIT 200");
    res.json(rows.map((r) => ({ id: Number(r.id), retNo: r.ret_no, customer: r.customer || "", soNo: r.so_no || "", reason: r.reason || "", units: r.units, note: r.note, createdBy: r.created_by, at: r.at })));
  } catch (e) { fail(res, e); }
});
router.get("/returns/:id", view, async (req, res) => {
  try {
    const r = (await query("SELECT r.*, c.name AS customer, so.so_no, rc.name AS reason FROM fg_returns r LEFT JOIN customers c ON c.id = r.customer_id LEFT JOIN sales_orders so ON so.id = r.sales_order_id LEFT JOIN reason_codes rc ON rc.id = r.reason_id WHERE r.id = $1", [Number(req.params.id)]))[0];
    if (!r) throw missing("Return");
    const ls = await query("SELECT l.qty, l.grade, s.sku_code, s.size, st.style_no, COALESCE(cw.name, cw.code, '') AS colour FROM fg_return_lines l JOIN skus s ON s.id = l.sku_id LEFT JOIN styles st ON st.id = s.style_id LEFT JOIN style_colourways cw ON cw.id = NULLIF(s.colourway_id,'') WHERE l.return_id = $1", [r.id]);
    res.json({ id: Number(r.id), retNo: r.ret_no, customer: r.customer || "", soNo: r.so_no || "", reason: r.reason || "", note: r.note, createdBy: r.created_by, at: r.at, lines: ls.map((l) => ({ skuCode: l.sku_code, style: l.style_no, colour: l.colour, size: l.size, qty: l.qty, grade: l.grade })) });
  } catch (e) { fail(res, e); }
});
router.post("/returns", edit, async (req, res) => {
  try {
    const b = req.body || {};
    const customer = (await query("SELECT id FROM customers WHERE id = $1", [text(b.customerId, 60)]))[0];
    if (!customer) throw bad("Choose the customer.");
    const reason = (await query("SELECT id, code FROM reason_codes WHERE id = $1 AND kind = 'return' AND active", [text(b.reasonId, 40)]))[0];
    if (!reason) throw bad("Choose a reason.");
    if (reason.code === "OTHER" && !text(b.note, 300)) throw bad("\"Other\" needs a note.");
    const soId = num(b.salesOrderId);
    if (soId !== null && !(await query("SELECT 1 FROM sales_orders WHERE id = $1 AND customer_id = $2", [soId, customer.id])).length) throw bad("That sales order is not this customer's.");
    const lines: any[] = Array.isArray(b.lines) ? b.lines : [];
    if (!lines.length) throw bad("Add at least one SKU.");
    for (const [i, l] of lines.entries()) {
      if (!(await query("SELECT 1 FROM skus WHERE id = $1", [text(l.skuId, 60)])).length) throw bad("Line " + (i + 1) + ": choose the SKU.");
      if (!Number.isInteger(Number(l.qty)) || Number(l.qty) < 1) throw bad("Line " + (i + 1) + ": the quantity must be a whole number, 1 or more.");
      if (!GRADES.includes(text(l.grade, 8) || "second")) throw bad("Line " + (i + 1) + ": the grade must be first or second.");
    }
    const id = await withTx(async (q) => {
      if (soId !== null) {
        // Lock the sales order, then allow back no more than was shipped less what earlier returns took, counting earlier lines of this request.
        await q("SELECT id FROM sales_orders WHERE id = $1 FOR UPDATE", [soId]);
        const inRequest = new Map<string, number>();
        for (const [i, l] of lines.entries()) {
          const shipped = Number((await q("SELECT COALESCE(SUM(qty_shipped),0)::int AS n FROM sales_order_lines WHERE sales_order_id = $1 AND sku_id = $2", [soId, l.skuId]))[0].n);
          if (!shipped) throw bad("Line " + (i + 1) + ": that SKU was not shipped on the order.");
          const back = Number((await q("SELECT COALESCE(SUM(rl.qty),0)::int AS n FROM fg_return_lines rl JOIN fg_returns r ON r.id = rl.return_id WHERE r.sales_order_id = $1 AND rl.sku_id = $2", [soId, l.skuId]))[0].n);
          const total = back + (inRequest.get(l.skuId) || 0) + Number(l.qty);
          if (total > shipped) throw bad("Line " + (i + 1) + ": " + shipped + " were shipped and " + back + " have already come back, so " + Number(l.qty) + " more is too many.");
          inRequest.set(l.skuId, (inRequest.get(l.skuId) || 0) + Number(l.qty));
        }
      }
      const no = await nextDocNo("RET", q);
      const ins = await q("INSERT INTO fg_returns (ret_no, customer_id, sales_order_id, reason_id, note, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [no, customer.id, soId, reason.id, text(b.note, 300), actor(req)]);
      for (const l of lines) {
        const grade = text(l.grade, 8) || "second";
        const rl = await q("INSERT INTO fg_return_lines (return_id, sku_id, qty, grade) VALUES ($1,$2,$3,$4) RETURNING id", [ins[0].id, l.skuId, Number(l.qty), grade]);
        await fgTxn({ kind: "FG_RETURN", skuId: l.skuId, grade, qty: Number(l.qty), location: "RETURNS", doc: ["RET", no, String(rl[0].id)], by: actor(req), reasonId: reason.id, cp: ["customer", customer.id] }, q);
      }
      return Number(ins[0].id);
    });
    await audit(req, "create", "fg_return", id);
    try { const { raiseNc } = await import("../om/qms"); const r = (await query("SELECT r.ret_no, c.name AS customer, rc.name AS reason FROM fg_returns r LEFT JOIN customers c ON c.id = r.customer_id LEFT JOIN reason_codes rc ON rc.id = r.reason_id WHERE r.id = $1", [id]))[0]; if (r) await raiseNc({ sourceRef: "Customer return " + r.ret_no, source: "Customer return", stage: "After despatch", problem: "Customer return " + r.ret_no + " from " + (r.customer || "a customer") + ": " + (r.reason || "reason not given") + ".", disposition: "Hold", client: r.customer || "", by: actor(req) }); } catch { /* the return stands */ }
    res.status(201).json({ id });
  } catch (e) { fail(res, e); }
});

// A count of a SKU in a bin: the difference is posted at once (finished goods counts are small and checked by the clerk).
router.post("/adjust", requirePerm("stock.adjust"), async (req, res) => {
  try {
    const b = req.body || {};
    const skuId = text(b.skuId, 60), grade = text(b.grade, 8) || "first", location = text(b.location, 40);
    if (!(await query("SELECT 1 FROM skus WHERE id = $1", [skuId])).length) throw bad("Choose the SKU.");
    if (!GRADES.includes(grade)) throw bad("The grade must be first or second.");
    const counted = Number(b.counted);
    if (!Number.isInteger(counted) || counted < 0) throw bad("Enter the quantity counted (a whole number, 0 or more).");
    const reason = (await query("SELECT id, code FROM reason_codes WHERE id = $1 AND kind = 'adjustment' AND active", [text(b.reasonId, 40)]))[0];
    if (!reason) throw bad("Choose a reason.");
    if (reason.code === "OTHER" && !text(b.note, 300)) throw bad("\"Other\" needs a note.");
    const sys = await onHand(skuId, grade, location);
    const diff = counted - sys;
    if (diff === 0) throw bad("The count matches the system, so there is nothing to adjust.");
    const no = await withTx(async (q) => {
      const n = await nextDocNo("ADJ", q);
      await fgTxn({ kind: "FG_ADJ", skuId, grade, qty: diff, location, doc: ["ADJ", n], by: actor(req), reasonId: reason.id, note: text(b.note, 200) }, q);
      return n;
    });
    await audit(req, "adjust", "fg", skuId, { system: sys }, { counted });
    res.status(201).json({ adjNo: no, system: sys, counted, difference: diff });
  } catch (e) { fail(res, e); }
});

// Move stock between bins, or down a grade (first to second). The quantity cannot be more than is in the bin, and what is allocated stays covered.
router.post("/transfer", edit, async (req, res) => {
  try {
    const b = req.body || {};
    const skuId = text(b.skuId, 60), from = text(b.fromLocation, 40), to = text(b.toLocation, 40), gFrom = text(b.fromGrade, 8) || "first", gTo = text(b.toGrade, 8) || gFrom;
    if (!(await query("SELECT 1 FROM skus WHERE id = $1", [skuId])).length) throw bad("Choose the SKU.");
    if (!GRADES.includes(gFrom) || !GRADES.includes(gTo)) throw bad("The grade must be first or second.");
    const qty = Number(b.qty);
    if (!Number.isInteger(qty) || qty < 1) throw bad("The quantity must be a whole number, 1 or more.");
    if (from === to && gFrom === gTo) throw bad("Nothing changes: the bin and the grade are the same.");
    if (await onHand(skuId, gFrom, from) < qty) throw bad("Only " + (await onHand(skuId, gFrom, from)) + " in bin " + (from || "(none)") + ".");
    if (gFrom === "first") { const ats = (await atsOf([skuId])).get(skuId)!; if (gTo !== "first" && qty > ats.ats) throw bad("Only " + ats.ats + " are free to move out of firsts: the rest is allocated to orders."); }
    const no = await withTx(async (q) => {
      const n = await nextDocNo("TRF", q);
      await fgTxn({ kind: "TRANSFER_OUT", skuId, grade: gFrom, qty: -qty, location: from, doc: ["TRF", n], by: actor(req) }, q);
      await fgTxn({ kind: "TRANSFER_IN", skuId, grade: gTo, qty, location: to, doc: ["TRF", n], by: actor(req) }, q);
      return n;
    });
    res.status(201).json({ trfNo: no });
  } catch (e) { fail(res, e); }
});

// ---------------- summary ----------------
router.get("/reports/summary", view, async (_req, res) => {
  try {
    const stock = await query("SELECT s.id, s.cost_price, COALESCE(SUM(t.qty),0)::int AS n, (SELECT COALESCE(SUM(a.qty),0)::int FROM allocations a WHERE a.sku_id = s.id) AS alloc, COALESCE(SUM(t.qty) FILTER (WHERE t.grade = 'first'),0)::int AS firsts, max(t.at) FILTER (WHERE t.kind = 'FG_IN') AS last_in FROM skus s JOIN stock_txns t ON t.sku_id = s.id GROUP BY s.id HAVING COALESCE(SUM(t.qty),0) > 0");
    const today = Date.now(); const bands = { "0-30 days": 0, "31-60 days": 0, "61-90 days": 0, "over 90 days": 0 };
    let value = 0, uncosted = 0, units = 0, unalloc = 0;
    for (const s of stock) { units += s.n; unalloc += Math.max(0, s.firsts - s.alloc); if (s.cost_price === null) uncosted += s.n; else value += s.n * Number(s.cost_price); const d = s.last_in ? Math.floor((today - new Date(s.last_in).getTime()) / 86400000) : 0; bands[d <= 30 ? "0-30 days" : d <= 60 ? "31-60 days" : d <= 90 ? "61-90 days" : "over 90 days"] += s.n; }
    const otif = await query(`SELECT cu.name AS customer, count(*)::int AS orders,
        count(*) FILTER (WHERE (SELECT max(s.shipped_at)::date FROM shipments s WHERE s.sales_order_ids @> to_jsonb(so.id) AND s.status <> 'planned') <= so.required_by OR so.required_by IS NULL)::int AS on_time,
        count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM sales_order_lines l WHERE l.sales_order_id = so.id AND l.qty_shipped < l.qty_ordered))::int AS in_full,
        count(*) FILTER (WHERE ((SELECT max(s.shipped_at)::date FROM shipments s WHERE s.sales_order_ids @> to_jsonb(so.id) AND s.status <> 'planned') <= so.required_by OR so.required_by IS NULL) AND NOT EXISTS (SELECT 1 FROM sales_order_lines l WHERE l.sales_order_id = so.id AND l.qty_shipped < l.qty_ordered))::int AS both
      FROM sales_orders so JOIN customers cu ON cu.id = so.customer_id WHERE so.status IN ('shipped','invoiced','closed','part_shipped') GROUP BY cu.name ORDER BY cu.name`);
    const ret = await query("SELECT cu.name AS customer, COALESCE((SELECT SUM(l.qty) FROM fg_return_lines l JOIN fg_returns r ON r.id = l.return_id WHERE r.customer_id = cu.id),0)::int AS returned, COALESCE((SELECT SUM(l.qty_shipped) FROM sales_order_lines l JOIN sales_orders so ON so.id = l.sales_order_id WHERE so.customer_id = cu.id),0)::int AS shipped FROM customers cu WHERE EXISTS (SELECT 1 FROM sales_orders so WHERE so.customer_id = cu.id)");
    const week = (await query("SELECT count(*)::int AS n FROM shipments WHERE shipped_at >= now() - interval '7 days'"))[0].n;
    res.json({ units, stockValue: money(value), uncostedUnits: uncosted, unallocatedFirsts: unalloc, ageBands: Object.entries(bands).map(([band, n]) => ({ band, units: n })), shipmentsThisWeek: week, openCartons: (await query("SELECT count(*)::int AS n FROM cartons WHERE NOT closed"))[0].n, picksOpen: (await query("SELECT count(*)::int AS n FROM fg_picks WHERE status <> 'shipped'"))[0].n,
      otif: otif.map((o) => ({ customer: o.customer, orders: o.orders, onTimePct: o.orders ? Math.round((o.on_time / o.orders) * 100) : null, inFullPct: o.orders ? Math.round((o.in_full / o.orders) * 100) : null, otifPct: o.orders ? Math.round((o.both / o.orders) * 100) : null })), returns: ret.map((r) => ({ customer: r.customer, returned: r.returned, shipped: r.shipped, ratePct: r.shipped ? Math.round((r.returned / r.shipped) * 1000) / 10 : null })) });
  } catch (e) { fail(res, e); }
});

export default router;
