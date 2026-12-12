import { Router, type IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { audit } from "../lib/audit";
import { nextDocNo } from "../lib/docNumbers";
import { postTxn, itemIdByCode } from "../stock/ledger";
import { requirementsFor, requirementsForMany } from "../purchasing/requirements";
import { saToday, text, num, fail, bad, missing, type Q } from "../purchasing/util";

// Trims: the trims store. Stock by item and lot (each lot has a label with a barcode), receiving without a PO, requisitions for a job with issue by scanning the
// label, returns, stock take, shortages against jobs, and issued against the bill of materials. Mounted at /api/trims.
// A receipt against a PO is made on the purchase order (Purchasing); the lots it creates appear here.
const router: IRouter = Router();
const view = requirePerm("trims.view");
const edit = requirePerm("trims.edit");
const TRIM_KINDS = ["trim", "packaging", "spare"];
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const actor = (req: any) => text(req.body && req.body.by, 80) || "Demo user";

const LOT_SQL = "SELECT m.*, i.code AS item_code, i.name AS item_name, i.kind AS item_kind, COALESCE((SELECT SUM(t.qty) FROM stock_txns t WHERE t.lot_id = m.id), 0) AS balance FROM material_lots m JOIN items i ON i.id = m.item_id";
const lotOut = (m: any) => ({ id: Number(m.id), itemId: m.item_id, itemCode: m.item_code, itemName: m.item_name, lotNo: m.lot_no, batchNo: m.batch_no, barcode: m.barcode, colour: m.colour, qty: Number(m.qty), balance: r3(Number(m.balance)), uom: m.uom, warehouseId: m.warehouse_id, location: m.location, unitCost: m.unit_cost, grv: m.grv_id, status: m.status, createdAt: m.created_at });

// ---- stock ----

router.get("/stock", view, async (req, res) => {
  try {
    const q = text(req.query.q, 80);
    const items = await query(
      "SELECT i.*, v.name AS vendor_name, COALESCE((SELECT SUM(t.qty) FROM stock_txns t WHERE t.item_id = i.id AND t.warehouse_id NOT IN ('QUAR','FG')), 0) AS on_hand FROM items i LEFT JOIN vendors v ON v.id = i.vendor_id " +
        "WHERE i.kind = ANY($1::text[]) AND i.active AND ($2 = '' OR i.code ILIKE '%' || $2 || '%' OR i.name ILIKE '%' || $2 || '%') ORDER BY i.name",
      [TRIM_KINDS, q],
    );
    const lots = items.length ? (await query(LOT_SQL + " WHERE m.item_id = ANY($1::text[]) ORDER BY m.id", [items.map((i) => i.id)])).map(lotOut).filter((l) => l.balance > 0.0005) : [];
    res.json(items.map((i) => ({
      id: i.id, code: i.code, name: i.name, kind: i.kind, colour: i.colour, uom: i.uom, stdCost: i.std_cost, minLevel: i.min_level, reorderLevel: i.reorder_level, vendorName: i.vendor_name || "", nominated: i.nominated,
      onHand: r3(Number(i.on_hand)), belowMin: i.min_level !== null && Number(i.on_hand) < Number(i.min_level), lots: lots.filter((l) => l.itemId === i.id),
    })));
  } catch (e) { fail(res, e); }
});

router.get("/lots/by-barcode/:code", view, async (req, res) => {
  try {
    const code = text(req.params.code, 40).toUpperCase().replace(/^.*[=/]/, "");
    const r = (await query(LOT_SQL + " WHERE upper(m.barcode) = $1", [code]))[0];
    if (!r) throw missing("A trim label with that barcode");
    res.json(lotOut(r));
  } catch (e) { fail(res, e); }
});

// Receive trims that did not come on a PO (a customer's own trims, a sample, a found box). The lot gets a label like any other.
router.post("/receive", edit, async (req, res) => {
  try {
    const b = req.body || {};
    const qty = num(b.qty);
    if (qty === null || qty <= 0) throw bad("Enter the quantity received.");
    if (b.unitCost !== undefined && b.unitCost !== "" && (num(b.unitCost) === null || Number(b.unitCost) < 0)) throw bad("The unit cost cannot be negative.");
    let itemId = text(b.itemId, 60);
    if (!itemId) {
      const code = text(b.itemCode, 40), name = text(b.name, 160);
      if (!code || !name) throw bad("Choose an item, or give a code and a name for a new one.");
      const kind = TRIM_KINDS.includes(String(b.kind)) ? String(b.kind) : "trim";
      itemId = await itemIdByCode(code, { kind, name, uom: text(b.uom, 12) || "each", colour: text(b.colour, 60), stdCost: num(b.unitCost) });
    }
    const item = (await query("SELECT * FROM items WHERE id = $1", [itemId]))[0];
    if (!item) throw bad("That item does not exist.");
    if (!TRIM_KINDS.includes(item.kind)) throw bad("This is for trims, packaging and spares. Fabric is received in Materials.");
    const cost = b.unitCost === undefined || b.unitCost === "" ? (item.std_cost !== null ? Number(item.std_cost) : null) : num(b.unitCost);
    if (cost !== null && cost < 0) throw bad("The unit cost cannot be negative.");
    const taken = { grv: "" };
    const lot = await withTx(async (q) => {
      const grv = await nextDocNo("GRV", q);
      const barcode = (await nextDocNo("TL", q, 6)).replace("-", "");
      taken.grv = grv;
      const ins = await q(
        "INSERT INTO material_lots (item_id, lot_no, batch_no, vendor_id, colour, qty, uom, warehouse_id, location, barcode, unit_cost, grv_id) VALUES ($1,$2,$3,$4,$5,$6,$7,'TRIM',$8,$9,$10,$11) RETURNING id",
        [itemId, text(b.lotNo, 60) || grv, text(b.batchNo, 60), text(b.vendorId, 60) || item.vendor_id || "", text(b.colour, 60) || item.colour || "", qty, item.uom, text(b.location, 40), barcode, cost, grv],
      );
      await postTxn({ kind: "GRV_IN", itemId, qty, lotId: ins[0].id, warehouseId: "TRIM", location: text(b.location, 40), uom: item.uom, unitCost: cost, docType: "GRV", docId: grv, orderId: num(b.orderId), counterpartyType: "vendor", counterpartyId: text(b.vendorId, 60) || item.vendor_id || "", by: actor(req), note: "Received without a PO" + (text(b.dn, 60) ? " | " + text(b.dn, 60) : "") + (text(b.note, 100) ? " | " + text(b.note, 100) : "") }, q);
      return Number(ins[0].id);
    });
    const grv = taken.grv;
    await audit(req, "receive", "trim_lot", lot, null, { grv, itemId, qty });
    res.status(201).json({ grvNo: grv, lot: lotOut((await query(LOT_SQL + " WHERE m.id = $1", [lot]))[0]) });
  } catch (e) { fail(res, e); }
});

router.post("/lots/:id/relocate", edit, async (req, res) => {
  try {
    const location = text(req.body && req.body.location, 40);
    const r = await query("UPDATE material_lots SET location = $2 WHERE id = $1 RETURNING id", [Number(req.params.id), location]);
    if (!r.length) throw missing("Lot");
    await audit(req, "relocate", "trim_lot", r[0].id, null, { location });
    res.json({ ok: true, location });
  } catch (e) { fail(res, e); }
});

// Stock take: the counted quantity of a lot. The difference is posted to the ledger.
router.post("/lots/:id/stocktake", edit, async (req, res) => {
  try {
    const actual = num(req.body && req.body.actual);
    if (actual === null || actual < 0) throw bad("Enter the quantity counted (0 or more).");
    const lot = (await query(LOT_SQL + " WHERE m.id = $1", [Number(req.params.id)]))[0];
    if (!lot) throw missing("Lot");
    const delta = r3(actual - Number(lot.balance));
    if (delta !== 0) await postTxn({ kind: "STOCKTAKE", itemId: lot.item_id, qty: delta, lotId: lot.id, warehouseId: lot.warehouse_id, location: lot.location, uom: lot.uom, unitCost: lot.unit_cost, docType: "stocktake", docId: saToday(), by: actor(req), note: "Counted " + actual + ", system " + r3(Number(lot.balance)) + (text(req.body.note, 100) ? " | " + text(req.body.note, 100) : "") });
    await audit(req, "stocktake", "trim_lot", lot.id, { balance: Number(lot.balance) }, { actual });
    res.json({ lotId: Number(lot.id), system: r3(Number(lot.balance)), actual, difference: delta });
  } catch (e) { fail(res, e); }
});

// ---- requisitions ----

const reqLines = async (id: number, q: Q = query) =>
  q("SELECT l.*, i.code AS item_code, i.name AS item_name, i.uom FROM requisition_lines l JOIN items i ON i.id = l.item_id WHERE l.requisition_id = $1 ORDER BY l.id", [id]);

const reqOut = (r: any, lines: any[]) => ({
  id: Number(r.id), reqNo: r.req_no, kind: r.kind, orderId: r.order_id, orderNo: r.order_no || "", customer: r.customer || "", style: r.style || "", delivery: r.delivery || "", toLocation: r.to_location, status: r.status, requestedBy: r.requested_by, notes: r.notes, createdAt: r.created_at,
  lines: lines.map((l) => ({ id: Number(l.id), itemId: l.item_id, itemCode: l.item_code, itemName: l.item_name, uom: l.uom, qtyRequired: Number(l.qty_required), qtyIssued: Number(l.qty_issued), qtyReturned: Number(l.qty_returned), net: r3(Number(l.qty_issued) - Number(l.qty_returned)), outstanding: r3(Math.max(0, Number(l.qty_required) - Number(l.qty_issued) + Number(l.qty_returned))) })),
});

const REQ_SQL = "SELECT r.*, o.order_no, o.client AS customer, o.style_name AS style, o.delivery_date AS delivery FROM requisitions r LEFT JOIN orders o ON o.id = r.order_id";

router.get("/requisitions", view, async (req, res) => {
  try {
    const where: string[] = []; const vals: unknown[] = [];
    if (text(req.query.status)) { vals.push(text(req.query.status)); where.push("r.status = $" + vals.length); }
    if (text(req.query.orderId)) { vals.push(Number(req.query.orderId)); where.push("r.order_id = $" + vals.length); }
    const rows = await query(REQ_SQL + (where.length ? " WHERE " + where.join(" AND ") : "") + " ORDER BY r.id DESC LIMIT 300", vals);
    const ids = rows.map((r) => Number(r.id));
    const ls = ids.length ? await query("SELECT l.*, i.code AS item_code, i.name AS item_name, i.uom FROM requisition_lines l JOIN items i ON i.id = l.item_id WHERE l.requisition_id = ANY($1::bigint[])", [ids]) : [];
    res.json(rows.map((r) => { const l = ls.filter((x) => Number(x.requisition_id) === Number(r.id)); const o = reqOut(r, l); const need = l.reduce((a, x) => a + Number(x.qty_required), 0), got = l.reduce((a, x) => a + Math.min(Number(x.qty_required), Number(x.qty_issued) - Number(x.qty_returned)), 0); return { ...o, lines: undefined, lineCount: l.length, issuedPct: need ? Math.round((got / need) * 100) : 0 }; }));
  } catch (e) { fail(res, e); }
});

router.get("/requisitions/:id", view, async (req, res) => {
  try {
    const r = (await query(REQ_SQL + " WHERE r.id = $1", [Number(req.params.id)]))[0];
    if (!r) throw missing("Requisition");
    const lines = await reqLines(Number(r.id));
    const out = reqOut(r, lines);
    const lots = lines.length ? (await query(LOT_SQL + " WHERE m.item_id = ANY($1::text[]) ORDER BY m.id", [lines.map((l) => l.item_id)])).map(lotOut).filter((l) => l.balance > 0.0005) : [];
    res.json({ ...out, lines: out.lines.map((l) => ({ ...l, lots: lots.filter((x) => x.itemId === l.itemId) })) });
  } catch (e) { fail(res, e); }
});

// A requisition for a job's trims, from its bill of materials x its units, with an allowance (default 3%) on top. Or with lines typed in.
// Makes a requisition: from a job's bill of materials (fromJob) or from typed lines. Used by the Trims screens and by cutting (when a cut sheet is issued).
export async function createTrimRequisition(b: any, by: string, cutSheetId: number | null = null) {
  const orderId = num(b.orderId);
  let lines: { itemId: string; qty: number }[] = [];
  const skipped: string[] = [];
  if (b.fromJob) {
    if (orderId === null) throw bad("Choose a job.");
    const allowance = b.allowancePct === undefined ? 3 : Number(b.allowancePct);
    if (!Number.isFinite(allowance) || allowance < 0 || allowance > 50) throw bad("The allowance must be between 0 and 50 percent.");
    const rq: any = await requirementsFor(orderId);
    for (const l of rq.lines) {
      if (l.kind === "fabric") continue;
      if (!l.itemId) { skipped.push(l.description); continue; }
      lines.push({ itemId: l.itemId, qty: Math.ceil(l.required * (1 + allowance / 100)) });
    }
    if (!lines.length) throw bad("This job's bill of materials has no trims that are set up as items." + (skipped.length ? " Not set up: " + skipped.join(", ") + "." : ""));
  } else {
    lines = (Array.isArray(b.lines) ? b.lines : []).map((x: any) => ({ itemId: text(x.itemId, 60), qty: Number(x.qty) })).filter((x: any) => x.itemId && x.qty > 0);
    if (!lines.length) throw bad("Add at least one line with an item and a quantity.");
    for (const l of lines) if (!(await query("SELECT 1 FROM items WHERE id = $1 AND kind = ANY($2::text[])", [l.itemId, TRIM_KINDS])).length) throw bad("Item " + l.itemId + " is not a trim, packaging or spare item.");
  }
  if (orderId !== null && !(await query("SELECT 1 FROM orders WHERE id = $1", [orderId])).length) throw bad("That job does not exist.");
  const id = await withTx(async (q) => {
    const no = await nextDocNo("REQ", q);
    const ins = await q("INSERT INTO requisitions (req_no, kind, order_id, cut_sheet_id, to_location, requested_by, notes) VALUES ($1,'trim',$2,$3,$4,$5,$6) RETURNING id", [no, orderId, cutSheetId, text(b.toLocation, 60), by, text(b.notes, 300)]);
    for (const l of lines) await q("INSERT INTO requisition_lines (requisition_id, item_id, qty_required) VALUES ($1,$2,$3)", [ins[0].id, l.itemId, l.qty]);
    return Number(ins[0].id);
  });
  return { id, skipped };
}

router.post("/requisitions", edit, async (req, res) => {
  try {
    const { id, skipped } = await createTrimRequisition(req.body || {}, actor(req));
    await audit(req, "create", "requisition", id);
    const r = (await query(REQ_SQL + " WHERE r.id = $1", [id]))[0];
    res.status(201).json({ ...reqOut(r, await reqLines(id)), skipped });
  } catch (e) { fail(res, e); }
});

const refreshStatus = async (id: number, q: Q = query) => {
  const ls = await q("SELECT qty_required, qty_issued, qty_returned FROM requisition_lines WHERE requisition_id = $1", [id]);
  const issued = ls.some((l) => Number(l.qty_issued) > 0);
  const all = ls.length > 0 && ls.every((l) => Number(l.qty_issued) - Number(l.qty_returned) >= Number(l.qty_required) * 0.999);
  await q("UPDATE requisitions SET status = CASE WHEN status = 'closed' THEN 'closed' WHEN $2 THEN 'picked' WHEN $3 THEN 'part' ELSE 'open' END WHERE id = $1", [id, all, issued]);
};

// Issue: body { by, allowOver, lines: [{ lineId, qty, lotId? | barcode? }] }. With no lot named the oldest lots are used first. A label for a different item is refused.
router.post("/requisitions/:id/issue", edit, async (req, res) => {
  try {
    const id = Number(req.params.id), b = req.body || {};
    const r = (await query(REQ_SQL + " WHERE r.id = $1", [id]))[0];
    if (!r) throw missing("Requisition");
    if (r.status === "closed") throw bad("This requisition is closed.");
    const wanted = (Array.isArray(b.lines) ? b.lines : []).filter((x: any) => Number(x.qty) > 0);
    if (!wanted.length) throw bad("Enter a quantity to issue on at least one line.");
    const done = await withTx(async (q) => {
      const out: any[] = [];
      const reqNow = (await q("SELECT status FROM requisitions WHERE id = $1 FOR UPDATE", [id]))[0];
      if (!reqNow || reqNow.status === "closed") throw bad("This requisition is closed.");
      for (const w of wanted) {
        const line = (await q("SELECT l.*, i.name AS item_name FROM requisition_lines l JOIN items i ON i.id = l.item_id WHERE l.id = $1 AND l.requisition_id = $2 FOR UPDATE", [Number(w.lineId), id]))[0];
        if (!line) throw bad("Line " + w.lineId + " is not on this requisition.");
        // One item is issued by one person at a time, so two requisitions cannot both take the same last stock.
        await q("SELECT pg_advisory_xact_lock(hashtext($1))", ["trim-item:" + line.item_id]);
        let qty = Number(w.qty);
        if (!b.allowOver && Number(line.qty_issued) - Number(line.qty_returned) + qty > Number(line.qty_required) * 1.05 + 0.0005) throw bad(line.item_name + ": that is more than the requisition asks for (" + line.qty_required + "). Tick \"issue more than asked\" if it is meant.");
        let lots: any[];
        if (w.lotId || w.barcode) {
          const lot = (await q(LOT_SQL + " WHERE " + (w.lotId ? "m.id = $1" : "upper(m.barcode) = upper($1)"), [w.lotId ? Number(w.lotId) : text(w.barcode, 40).replace(/^.*[=/]/, "")]))[0];
          if (!lot) throw bad("No trim label matches " + (w.barcode || w.lotId) + ".");
          if (lot.item_id !== line.item_id) throw bad("That label is for " + lot.item_name + ", not " + line.item_name + ".");
          lots = [lot];
        } else {
          lots = (await q(LOT_SQL + " WHERE m.item_id = $1 AND m.warehouse_id NOT IN ('QUAR','FG') ORDER BY m.id", [line.item_id])).filter((l) => Number(l.balance) > 0.0005);
        }
        const available = lots.reduce((a, l) => a + Number(l.balance), 0);
        if (qty > available + 0.0005) throw bad(line.item_name + ": only " + r3(available) + " in stock" + (w.lotId || w.barcode ? " on that label" : "") + ".");
        for (const lot of lots) {
          if (qty <= 0.0005) break;
          const take = Math.min(qty, Number(lot.balance));
          await postTxn({ kind: "ISSUE", itemId: lot.item_id, qty: -r3(take), lotId: lot.id, warehouseId: lot.warehouse_id, location: lot.location, uom: lot.uom, unitCost: lot.unit_cost, docType: "REQ", docId: r.req_no, docLine: String(line.id), orderId: r.order_id, counterpartyType: "job", counterpartyId: r.order_no || "", by: text(b.by, 80) || "Demo user", note: "Issued to " + (r.to_location || r.order_no || "the floor") }, q);
          out.push({ lotId: Number(lot.id), barcode: lot.barcode, itemName: lot.item_name, qty: r3(take) });
          qty -= take;
        }
        await q("UPDATE requisition_lines SET qty_issued = qty_issued + $2, qty_picked = qty_picked + $2 WHERE id = $1", [line.id, Number(w.qty)]);
      }
      await refreshStatus(id, q);
      return out;
    });
    await audit(req, "issue", "requisition", id, null, { lines: wanted.length });
    res.json({ issued: done, status: (await query("SELECT status FROM requisitions WHERE id = $1", [id]))[0].status });
  } catch (e) { fail(res, e); }
});

// Return unused trims from the floor to a lot.
router.post("/requisitions/:id/return", edit, async (req, res) => {
  try {
    const id = Number(req.params.id), b = req.body || {};
    const r = (await query(REQ_SQL + " WHERE r.id = $1", [id]))[0];
    if (!r) throw missing("Requisition");
    const qty = num(b.qty);
    if (qty === null || qty <= 0) throw bad("Enter the quantity returned.");
    await withTx(async (q) => {
      const line = (await q("SELECT l.*, i.name AS item_name FROM requisition_lines l JOIN items i ON i.id = l.item_id WHERE l.id = $1 AND l.requisition_id = $2 FOR UPDATE", [Number(b.lineId), id]))[0];
      if (!line) throw bad("That line is not on this requisition.");
      if (qty > Number(line.qty_issued) - Number(line.qty_returned) + 0.0005) throw bad(line.item_name + ": only " + r3(Number(line.qty_issued) - Number(line.qty_returned)) + " is out on this requisition.");
      let lot = b.lotId ? (await q(LOT_SQL + " WHERE m.id = $1", [Number(b.lotId)]))[0] : (await q(LOT_SQL + " WHERE m.item_id = $1 ORDER BY m.id DESC LIMIT 1", [line.item_id]))[0];
      if (!lot || lot.item_id !== line.item_id) throw bad("Choose a lot of " + line.item_name + " to return it to.");
      await postTxn({ kind: "RETURN", itemId: lot.item_id, qty, lotId: lot.id, warehouseId: lot.warehouse_id, location: lot.location, uom: lot.uom, unitCost: lot.unit_cost, docType: "REQ", docId: r.req_no, docLine: String(line.id), orderId: r.order_id, by: text(b.by, 80) || "Demo user", note: "Returned" + (text(b.reason, 100) ? ": " + text(b.reason, 100) : "") }, q);
      await q("UPDATE requisition_lines SET qty_returned = qty_returned + $2 WHERE id = $1", [line.id, qty]);
      await refreshStatus(id, q);
    });
    await audit(req, "return", "requisition", id);
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

router.post("/requisitions/:id/close", edit, async (req, res) => {
  try {
    const r = await query("UPDATE requisitions SET status = 'closed', closed_at = now() WHERE id = $1 AND status <> 'closed' RETURNING id", [Number(req.params.id)]);
    if (!r.length) throw bad("That requisition is already closed or does not exist.");
    await audit(req, "close", "requisition", r[0].id);
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

router.delete("/requisitions/:id", edit, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const r = (await query("SELECT r.id, (SELECT COALESCE(SUM(qty_issued),0) FROM requisition_lines WHERE requisition_id = r.id) AS issued FROM requisitions r WHERE r.id = $1", [id]))[0];
    if (!r) throw missing("Requisition");
    if (Number(r.issued) > 0) throw bad("Trims have been issued on this requisition, so it cannot be deleted. Close it instead.");
    await query("DELETE FROM requisitions WHERE id = $1", [id]);
    await audit(req, "delete", "requisition", id);
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// ---- shortages and consumption ----

// Open jobs delivering within `days` whose trims are not covered by stock plus what is on order, with the date the next order is due.
router.get("/shortages", view, async (req, res) => {
  try {
    const days = Math.max(1, Math.min(365, Number(req.query.days) || 30));
    const limit = new Date(Date.now() + 2 * 3600 * 1000 + days * 86400000).toISOString().slice(0, 10);
    const jobs = await query("SELECT id FROM orders WHERE COALESCE(dispatched_date,'') = '' AND status NOT ILIKE '%cancel%' AND status NOT ILIKE '%dispatch%' AND delivery_date <= $1 AND COALESCE(delivery_date,'') <> '' ORDER BY delivery_date, id", [limit]);
    const rows: any[] = [];
    const many = await requirementsForMany(jobs.map((j) => Number(j.id)));
    const shortItems = new Set<string>();
    for (const rq of many.values()) for (const l of rq.lines) if (l.kind !== "fabric" && l.short > 0 && l.itemId) shortItems.add(String(l.itemId));
    const nextBy = new Map<string, { d: string; po: string }>();
    if (shortItems.size) for (const r of await query("SELECT l2.item_id, to_char(MIN(l2.due),'YYYY-MM-DD') AS d, MIN(p.po_no) AS po FROM purchase_order_lines l2 JOIN purchase_orders p ON p.id = l2.po_id WHERE l2.item_id = ANY($1::text[]) AND p.status IN ('issued','part_received') AND l2.qty_received < l2.qty_ordered GROUP BY l2.item_id", [Array.from(shortItems)])) nextBy.set(String(r.item_id), { d: r.d, po: r.po });
    for (const j of jobs) {
      const rq: any = many.get(Number(j.id));
      if (!rq) continue;
      for (const l of rq.lines) {
        if (l.kind === "fabric" || l.short <= 0) continue;
        const next = l.itemId ? nextBy.get(String(l.itemId)) : undefined;
        rows.push({ orderId: rq.job.orderId, orderNo: rq.job.orderNo, customer: rq.job.customer, style: rq.job.style, delivery: rq.job.delivery, item: l.description, itemId: l.itemId, uom: l.uom, required: l.required, onHand: l.onHand, onOrder: l.onOrder, short: l.short, nextDue: next ? next.d : null, nextPo: next ? next.po : null, notOnOrder: l.onOrder <= 0 });
      }
    }
    res.json({ days, rows });
  } catch (e) { fail(res, e); }
});

// What was really issued for a job against what its bill of materials said (net of returns).
router.get("/consumption", view, async (req, res) => {
  try {
    const orderId = num(req.query.orderId);
    if (orderId === null) throw bad("Choose a job.");
    const rq: any = await requirementsFor(orderId);
    const rows = await query(
      "SELECT t.item_id, i.name, i.uom, -SUM(t.qty) FILTER (WHERE t.kind = 'ISSUE') AS issued, SUM(t.qty) FILTER (WHERE t.kind = 'RETURN') AS returned FROM stock_txns t JOIN items i ON i.id = t.item_id WHERE t.order_id = $1 AND i.kind = ANY($2::text[]) GROUP BY t.item_id, i.name, i.uom", [orderId, TRIM_KINDS]);
    res.json({ job: rq.job, rows: rows.map((r) => { const bom = rq.lines.find((l: any) => l.itemId === r.item_id); const net = r3(Number(r.issued || 0) - Number(r.returned || 0)); return { itemId: r.item_id, item: r.name, uom: r.uom, bom: bom ? bom.required : null, issued: r3(Number(r.issued || 0)), returned: r3(Number(r.returned || 0)), net, variance: bom ? r3(net - bom.required) : null, variancePct: bom && bom.required ? Math.round(((net - bom.required) / bom.required) * 1000) / 10 : null }; }) });
  } catch (e) { fail(res, e); }
});

export default router;
