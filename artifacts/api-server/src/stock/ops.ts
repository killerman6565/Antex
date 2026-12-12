import type { IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { audit } from "../lib/audit";
import { nextDocNo } from "../lib/docNumbers";
import { rollsDb, historyDb } from "../lib/stores/index.js";
import { postTxn, itemIdForFabric } from "./ledger";
import { text, num, fail, bad, missing, saToday } from "../purchasing/util";
import { saNow } from "../lib/saTime";

// Stock operations: returns to vendor (RTV), adjustments with approval (quantity, cost, stock take), transfers between warehouses, sales of material, and the
// ledger reconciliation. A "target" is one roll or one trim lot. Rolls change through their history line (which posts the ledger row, see ledger.ts); lots post
// the ledger row directly. Registered on the /api/stock router.
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const r2 = (n: number) => Math.round(n * 100) / 100;
const actor = (req: any) => text(req.body && req.body.by, 80) || "Demo user";

type Target = { kind: "roll" | "lot"; itemId: string; itemName: string; ref: string; rollId: string; lotId: number | null; balance: number; cost: number | null; warehouse: string; location: string; uom: string };

async function target(x: { rollId?: unknown; lotId?: unknown }): Promise<Target> {
  const rollId = text(x.rollId, 60);
  if (rollId) {
    const r = (await query("SELECT roll_id, type, loc, remain, warehouse_id, item_id, COALESCE((data->>'cost')::numeric, 0) AS cost FROM rolls WHERE roll_id = $1", [rollId]))[0];
    if (!r) throw missing("Roll " + rollId);
    const itemId = r.item_id || (await itemIdForFabric(r.type));
    return { kind: "roll", itemId, itemName: r.type, ref: r.roll_id, rollId: r.roll_id, lotId: null, balance: r3(Number(r.remain)), cost: Number(r.cost) > 0 ? Number(r.cost) : null, warehouse: r.warehouse_id || "MAIN", location: r.loc || "", uom: "m" };
  }
  const lotId = num(x.lotId);
  if (lotId === null) throw bad("Choose a roll or a trim lot.");
  const l = (await query("SELECT m.*, i.name AS item_name, COALESCE((SELECT SUM(t.qty) FROM stock_txns t WHERE t.lot_id = m.id), 0) AS balance FROM material_lots m JOIN items i ON i.id = m.item_id WHERE m.id = $1", [lotId]))[0];
  if (!l) throw missing("Lot " + lotId);
  return { kind: "lot", itemId: l.item_id, itemName: l.item_name, ref: l.barcode, rollId: "", lotId: Number(l.id), balance: r3(Number(l.balance)), cost: l.unit_cost === null ? null : Number(l.unit_cost), warehouse: l.warehouse_id, location: l.location, uom: l.uom };
}

type Doc = { type: string; id: string; line?: string; reasonId?: string; counterpartyType?: string; counterpartyId?: string };

// Changes a roll or lot by delta (negative takes away). histType is the roll history type for a roll (RTV, ADJUSTMENT, SALE); kind is the ledger kind for a lot.
// A roll goes through one statement that checks the metres are still there (so two people cannot both take the same metres), with its history line in the
// same transaction, and the document fields go straight onto the ledger row. A lot takes a lock on the lot, checks its balance and posts in one transaction.
async function applyDelta(t: Target, delta: number, histType: string, kind: string, doc: Doc, by: string, note: string): Promise<void> {
  if (t.kind === "roll") {
    const rec = await rollsDb.getById(t.rollId);
    if (!rec) throw missing("Roll " + t.rollId);
    const out = await rollsDb.moveRemain(
      rec.id, delta,
      (roll: any) => ({ date: saNow(), rollId: t.rollId, type: histType, qty: Math.abs(delta), balance: roll.remain, operator: by, notes: "[" + doc.type + " " + doc.id + "] " + note }),
      { docType: doc.type, docId: doc.id, docLine: doc.line || "", reasonId: doc.reasonId || "", counterpartyType: doc.counterpartyType || "", counterpartyId: doc.counterpartyId || "" },
    );
    if (!out) { const now = await rollsDb.getById(t.rollId); throw bad(t.itemName + " " + t.ref + ": only " + r3(Number(now ? now.remain : 0)) + " " + t.uom + " is on hand."); }
  } else {
    const post = (q?: any) => postTxn({ kind, itemId: t.itemId, qty: delta, lotId: t.lotId, warehouseId: t.warehouse, location: t.location, uom: t.uom, unitCost: t.cost, docType: doc.type, docId: doc.id, docLine: doc.line, reasonId: doc.reasonId, counterpartyType: doc.counterpartyType, counterpartyId: doc.counterpartyId, by, note }, q);
    if (delta < 0) {
      await withTx(async (q) => {
        await q("SELECT pg_advisory_xact_lock(hashtext($1))", ["lot:" + t.lotId]);
        const held = Number((await q("SELECT COALESCE(SUM(qty), 0) AS b FROM stock_txns WHERE lot_id = $1", [t.lotId]))[0].b);
        if (r3(held + delta) < -0.0005) throw bad(t.itemName + " " + t.ref + ": only " + r3(held) + " " + t.uom + " is on hand.");
        await post(q);
      });
    } else await post();
  }
}

type Step = { t: Target; delta: number; histType: string; kind: string; doc: Doc; note: string };

// Applies every step. If one fails, the steps already applied are reversed (each reversal leaves its own history line), so a document is never
// left with only some of its lines taken off stock.
async function applyAll(steps: Step[], by: string): Promise<void> {
  const done: Step[] = [];
  try {
    for (const st of steps) { await applyDelta(st.t, st.delta, st.histType, st.kind, st.doc, by, st.note); done.push(st); }
  } catch (e) {
    for (const st of done.reverse()) {
      try { await applyDelta(st.t, -st.delta, "ADJUSTMENT", "ADJ_UNITS", { type: st.doc.type, id: st.doc.id, line: st.doc.line, reasonId: st.doc.reasonId }, by, "Reversed: " + st.doc.type + " " + st.doc.id + " could not be completed"); } catch (_undo) { /* the original error is the one to report */ }
    }
    throw e;
  }
}
async function reason(kind: string, id: unknown, note: unknown) {
  const r = (await query("SELECT id, code, name FROM reason_codes WHERE id = $1 AND kind = $2 AND active", [text(id, 40), kind]))[0];
  if (!r) throw bad("Choose a reason.");
  if (r.code === "OTHER" && !text(note, 300)) throw bad("\"Other\" needs a note saying what happened.");
  return r;
}

export function registerOps(router: IRouter) {
  const view = requirePerm("materials.view");
  const edit = requirePerm("materials.edit");
  const adjust = requirePerm("stock.adjust");

  // ---------------- RTV ----------------
  const rtvLines = (id: number) => query("SELECT l.*, i.name AS item_name, i.uom FROM rtv_lines l JOIN items i ON i.id = l.item_id WHERE l.rtv_id = $1 ORDER BY l.id", [id]);
  const rtvOut = (r: any, lines: any[]) => ({ id: Number(r.id), rtvNo: r.rtv_no, vendorId: r.vendor_id, vendorName: r.vendor_name || "", claimId: r.claim_id, status: r.status, reasonId: r.reason_id, reason: r.reason || "", note: r.note, createdBy: r.created_by, sentAt: r.sent_at, creditedAt: r.credited_at, creditAmount: r.credit_amount === null ? null : Number(r.credit_amount), creditRef: r.credit_ref, createdAt: r.created_at,
    lines: lines.map((l) => ({ id: Number(l.id), itemId: l.item_id, itemName: l.item_name, rollId: l.roll_id, lotId: l.lot_id === null ? null : Number(l.lot_id), qty: Number(l.qty), uom: l.uom, unitCost: l.unit_cost === null ? null : Number(l.unit_cost), value: l.unit_cost === null ? null : r2(Number(l.qty) * Number(l.unit_cost)) })) });
  const RTV_SQL = "SELECT r.*, v.name AS vendor_name, c.name AS reason FROM rtvs r LEFT JOIN vendors v ON v.id = r.vendor_id LEFT JOIN reason_codes c ON c.id = r.reason_id";

  router.get("/rtvs", view, async (_req, res) => {
    try {
      const rows = await query(RTV_SQL + " ORDER BY r.id DESC LIMIT 300");
      const ls = rows.length ? await query("SELECT l.*, i.name AS item_name, i.uom FROM rtv_lines l JOIN items i ON i.id = l.item_id WHERE l.rtv_id = ANY($1::bigint[])", [rows.map((r) => r.id)]) : [];
      res.json(rows.map((r) => { const o = rtvOut(r, ls.filter((l) => Number(l.rtv_id) === Number(r.id))); return { ...o, value: r2(o.lines.reduce((a, l) => a + (l.value || 0), 0)) }; }));
    } catch (e) { fail(res, e); }
  });
  router.get("/rtvs/:id", view, async (req, res) => {
    try { const r = (await query(RTV_SQL + " WHERE r.id = $1", [Number(req.params.id)]))[0]; if (!r) throw missing("RTV"); res.json(rtvOut(r, await rtvLines(Number(r.id)))); } catch (e) { fail(res, e); }
  });
  router.post("/rtvs", edit, async (req, res) => {
    try {
      const b = req.body || {};
      const vendorId = text(b.vendorId, 60);
      if (!vendorId || !(await query("SELECT 1 FROM vendors WHERE id = $1", [vendorId])).length) throw bad("Choose the vendor the goods go back to.");
      const why = await reason("return", b.reasonId, b.note);
      const lines: any[] = Array.isArray(b.lines) ? b.lines : [];
      if (!lines.length) throw bad("Add at least one roll or lot to return.");
      const prepared: { t: Target; qty: number }[] = [];
      for (const l of lines) {
        const t = await target(l);
        const qty = t.kind === "roll" && (l.qty === undefined || l.qty === "") ? t.balance : num(l.qty);
        if (qty === null || qty <= 0) throw bad("Enter a quantity for " + t.ref + ".");
        if (qty > t.balance + 0.0005) throw bad(t.itemName + " " + t.ref + ": only " + t.balance + " " + t.uom + " is on hand.");
        prepared.push({ t, qty });
      }
      const id = await withTx(async (q) => {
        const no = await nextDocNo("RTV");
        const ins = await q("INSERT INTO rtvs (rtv_no, vendor_id, claim_id, reason_id, note, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [no, vendorId, text(b.claimId, 60), why.id, text(b.note, 300), actor(req)]);
        for (const p of prepared) await q("INSERT INTO rtv_lines (rtv_id, item_id, roll_id, lot_id, qty, unit_cost) VALUES ($1,$2,$3,$4,$5,$6)", [ins[0].id, p.t.itemId, p.t.rollId, p.t.lotId, p.qty, p.t.cost]);
        return Number(ins[0].id);
      });
      await audit(req, "create", "rtv", id);
      const r = (await query(RTV_SQL + " WHERE r.id = $1", [id]))[0];
      res.status(201).json(rtvOut(r, await rtvLines(id)));
    } catch (e) { fail(res, e); }
  });
  // Sending: the goods leave. Each line is taken off stock (the ledger posts RTV).
  router.post("/rtvs/:id/send", edit, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const r = (await query("SELECT * FROM rtvs WHERE id = $1", [id]))[0];
      if (!r) throw missing("RTV");
      if (r.status === "sending") throw bad("This return is being sent.");
      if (r.status !== "draft") throw bad("This return has already been " + r.status + ".");
      const lines = await query("SELECT * FROM rtv_lines WHERE rtv_id = $1 ORDER BY id", [id]);
      const targets: Target[] = [];
      for (const l of lines) { const t = await target({ rollId: l.roll_id, lotId: l.lot_id }); if (Number(l.qty) > t.balance + 0.0005) throw bad(t.itemName + " " + t.ref + ": only " + t.balance + " is on hand now, the return is for " + l.qty + "."); targets.push(t); }
      // Claim the return in one statement: a double tap gets nothing and the goods are taken off stock once.
      const claim = await query("UPDATE rtvs SET status = 'sending' WHERE id = $1 AND status = 'draft' RETURNING id", [id]);
      if (!claim.length) throw bad("This return has already been sent or is being sent.");
      try {
        await applyAll(lines.map((l, i) => ({ t: targets[i], delta: -Number(l.qty), histType: "RTV", kind: "RTV", doc: { type: "RTV", id: r.rtv_no, line: String(l.id), reasonId: r.reason_id, counterpartyType: "vendor", counterpartyId: r.vendor_id }, note: "Returned to vendor" })), actor(req));
        await query("UPDATE rtvs SET status = 'sent', sent_at = now() WHERE id = $1", [id]);
      } catch (e) {
        await query("UPDATE rtvs SET status = 'draft' WHERE id = $1 AND status = 'sending'", [id]);
        throw e;
      }
      await audit(req, "send", "rtv", id);
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });
  router.post("/rtvs/:id/credit", edit, async (req, res) => {
    try {
      const id = Number(req.params.id), amount = num(req.body && req.body.amount);
      if (amount === null || amount < 0) throw bad("Enter the credit amount (0 or more).");
      const r = await query("UPDATE rtvs SET status = 'credited', credited_at = now(), credit_amount = $2, credit_ref = $3 WHERE id = $1 AND status = 'sent' RETURNING id", [id, amount, text(req.body && req.body.ref, 60)]);
      if (!r.length) throw bad("Only a return that has been sent can be credited.");
      await audit(req, "credit", "rtv", id, null, { amount });
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });
  router.post("/rtvs/:id/close", edit, async (req, res) => {
    try { const r = await query("UPDATE rtvs SET status = 'closed' WHERE id = $1 AND status IN ('sent','credited') RETURNING id", [Number(req.params.id)]); if (!r.length) throw bad("Only a sent or credited return can be closed."); res.json({ ok: true }); } catch (e) { fail(res, e); }
  });
  router.delete("/rtvs/:id", edit, async (req, res) => {
    try { const r = await query("DELETE FROM rtvs WHERE id = $1 AND status = 'draft' RETURNING id", [Number(req.params.id)]); if (!r.length) throw bad("Only a draft return can be deleted."); res.json({ ok: true }); } catch (e) { fail(res, e); }
  });

  // ---------------- adjustments ----------------
  const adjLines = (id: number) => query("SELECT l.*, i.name AS item_name, i.uom FROM stock_adjustment_lines l JOIN items i ON i.id = l.item_id WHERE l.adjustment_id = $1 ORDER BY l.id", [id]);
  const ADJ_SQL = "SELECT a.*, c.name AS reason FROM stock_adjustments a LEFT JOIN reason_codes c ON c.id = a.reason_id";
  const adjOut = (a: any, lines: any[]) => ({ id: Number(a.id), adjNo: a.adj_no, kind: a.kind, reasonId: a.reason_id, reason: a.reason || "", note: a.note, status: a.status, createdBy: a.created_by, approvedBy: a.approved_by, approvedAt: a.approved_at, createdAt: a.created_at,
    lines: lines.map((l) => ({ id: Number(l.id), itemId: l.item_id, itemName: l.item_name, uom: l.uom, rollId: l.roll_id, lotId: l.lot_id === null ? null : Number(l.lot_id), system: l.qty_system === null ? null : Number(l.qty_system), counted: l.qty_counted === null ? null : Number(l.qty_counted), diff: Number(l.qty_diff), unitCost: l.unit_cost === null ? null : Number(l.unit_cost), newUnitCost: l.new_unit_cost === null ? null : Number(l.new_unit_cost), valueDiff: l.value_diff === null ? null : Number(l.value_diff) })) });

  router.get("/adjustments", view, async (_req, res) => {
    try {
      const rows = await query(ADJ_SQL + " ORDER BY a.id DESC LIMIT 300");
      const ls = rows.length ? await query("SELECT l.*, i.name AS item_name, i.uom FROM stock_adjustment_lines l JOIN items i ON i.id = l.item_id WHERE l.adjustment_id = ANY($1::bigint[])", [rows.map((r) => r.id)]) : [];
      res.json(rows.map((a) => { const o = adjOut(a, ls.filter((l) => Number(l.adjustment_id) === Number(a.id))); return { ...o, lineCount: o.lines.length, valueDiff: r2(o.lines.reduce((s, l) => s + (l.valueDiff || 0), 0)) }; }));
    } catch (e) { fail(res, e); }
  });
  router.get("/adjustments/:id", view, async (req, res) => {
    try { const a = (await query(ADJ_SQL + " WHERE a.id = $1", [Number(req.params.id)]))[0]; if (!a) throw missing("Adjustment"); res.json(adjOut(a, await adjLines(Number(a.id)))); } catch (e) { fail(res, e); }
  });

  // kind units: lines [{ rollId | lotId, counted }] (the counted quantity; the difference is worked out). kind cost: lines [{ itemId, newUnitCost }].
  // kind stocktake is the same as units but made from a count sheet. Nothing moves until it is approved.
  async function makeAdjustment(kind: string, b: any, by: string) {
    const why = await reason("adjustment", b.reasonId, b.note);
    const lines: any[] = Array.isArray(b.lines) ? b.lines : [];
    if (!lines.length) throw bad("Add at least one line.");
    const rows: any[] = [];
    if (kind === "cost") {
      for (const l of lines) {
        const item = (await query("SELECT id, name FROM items WHERE id = $1", [text(l.itemId, 60)]))[0];
        if (!item) throw bad("Choose an item for each line.");
        const nc = num(l.newUnitCost);
        if (nc === null || nc < 0) throw bad(item.name + ": enter the new unit cost (0 or more).");
        const stock = (await query("SELECT COALESCE(SUM(qty) FILTER (WHERE warehouse_id NOT IN ('QUAR','FG')), 0) AS q, COALESCE(SUM(qty * unit_cost) FILTER (WHERE qty > 0 AND unit_cost IS NOT NULL), 0) / NULLIF(SUM(qty) FILTER (WHERE qty > 0 AND unit_cost IS NOT NULL), 0) AS avg FROM stock_txns WHERE item_id = $1", [item.id]))[0];
        const old = stock.avg !== null ? Number(stock.avg) : null;
        rows.push({ itemId: item.id, system: Number(stock.q), unitCost: old, newCost: nc, valueDiff: r2(Number(stock.q) * (nc - (old ?? 0))) });
      }
    } else {
      for (const l of lines) {
        const t = await target(l);
        const counted = num(l.counted);
        if (counted === null || counted < 0) throw bad(t.itemName + " " + t.ref + ": enter the quantity counted (0 or more).");
        const diff = r3(counted - t.balance);
        if (kind === "stocktake" && diff === 0) continue;
        rows.push({ itemId: t.itemId, rollId: t.rollId, lotId: t.lotId, system: t.balance, counted, diff, unitCost: t.cost, valueDiff: t.cost === null ? null : r2(diff * t.cost) });
      }
      if (!rows.length) throw bad("Every count matches the system, so there is nothing to adjust.");
    }
    return withTx(async (q) => {
      const no = await nextDocNo("ADJ");
      const ins = await q("INSERT INTO stock_adjustments (adj_no, kind, reason_id, note, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id", [no, kind, why.id, text(b.note, 300), by]);
      for (const r of rows) await q("INSERT INTO stock_adjustment_lines (adjustment_id, item_id, roll_id, lot_id, qty_system, qty_counted, qty_diff, unit_cost, new_unit_cost, value_diff) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", [ins[0].id, r.itemId, r.rollId || "", r.lotId ?? null, r.system, r.counted ?? null, r.diff ?? 0, r.unitCost ?? null, r.newCost ?? null, r.valueDiff ?? null]);
      return Number(ins[0].id);
    });
  }
  router.post("/adjustments", edit, async (req, res) => {
    try {
      const kind = text(req.body && req.body.kind, 12) || "units";
      if (!["units", "cost"].includes(kind)) throw bad("The kind must be units or cost.");
      const id = await makeAdjustment(kind, req.body || {}, actor(req));
      await audit(req, "create", "stock_adjustment", id);
      const a = (await query(ADJ_SQL + " WHERE a.id = $1", [id]))[0];
      res.status(201).json(adjOut(a, await adjLines(id)));
    } catch (e) { fail(res, e); }
  });
  // A count sheet (counted quantities for rolls and lots): only the differences become lines.
  router.post("/adjustments/stocktake", edit, async (req, res) => {
    try {
      const id = await makeAdjustment("stocktake", { ...(req.body || {}), reasonId: (req.body && req.body.reasonId) || "adj_stock_take" }, actor(req));
      await audit(req, "create", "stock_adjustment", id, null, { kind: "stocktake" });
      const a = (await query(ADJ_SQL + " WHERE a.id = $1", [id]))[0];
      res.status(201).json(adjOut(a, await adjLines(id)));
    } catch (e) { fail(res, e); }
  });
  router.post("/adjustments/:id/approve", adjust, async (req, res) => {
    try {
      const id = Number(req.params.id), by = actor(req);
      const a = (await query("SELECT * FROM stock_adjustments WHERE id = $1", [id]))[0];
      if (!a) throw missing("Adjustment");
      if (a.status === "approving") throw bad("This adjustment is being approved.");
      if (a.status !== "draft") throw bad("This adjustment is already " + a.status + ".");
      const lines = await query("SELECT * FROM stock_adjustment_lines WHERE adjustment_id = $1 ORDER BY id", [id]);
      const targets: Target[] = [];
      if (a.kind !== "cost") {
        for (const l of lines) { const t = await target({ rollId: l.roll_id, lotId: l.lot_id }); if (Math.abs(t.balance - Number(l.qty_system)) > 0.0005) throw bad(t.itemName + " " + t.ref + " has moved since this adjustment was made (system " + l.qty_system + ", now " + t.balance + "). Reject it and count again."); targets.push(t); }
      }
      // Claim the adjustment in one statement: a double tap gets nothing and the stock moves once.
      const claim = await query("UPDATE stock_adjustments SET status = 'approving' WHERE id = $1 AND status = 'draft' RETURNING id", [id]);
      if (!claim.length) throw bad("This adjustment has already been approved or is being approved.");
      try {
        if (a.kind === "cost") {
          // The cost changes and their ledger lines are one transaction: all of them or none.
          await withTx(async (q) => {
            for (const l of lines) {
              await q("UPDATE items SET std_cost = $2 WHERE id = $1", [l.item_id, l.new_unit_cost]);
              await postTxn({ kind: "ADJ_COST", itemId: l.item_id, qty: 0, unitCost: Number(l.new_unit_cost), docType: "ADJ", docId: a.adj_no, docLine: String(l.id), reasonId: a.reason_id, by, note: "Revalued to " + l.new_unit_cost + (l.value_diff !== null ? " (value change " + l.value_diff + ")" : "") }, q);
            }
          });
        } else {
          const steps: Step[] = [];
          for (let i = 0; i < lines.length; i++) if (Number(lines[i].qty_diff) !== 0) steps.push({ t: targets[i], delta: Number(lines[i].qty_diff), histType: "ADJUSTMENT", kind: a.kind === "stocktake" ? "STOCKTAKE" : "ADJ_UNITS", doc: { type: "ADJ", id: a.adj_no, line: String(lines[i].id), reasonId: a.reason_id }, note: "Adjustment approved by " + by });
          await applyAll(steps, by);
        }
        await query("UPDATE stock_adjustments SET status = 'approved', approved_by = $2, approved_at = now() WHERE id = $1", [id, by]);
      } catch (e) {
        await query("UPDATE stock_adjustments SET status = 'draft' WHERE id = $1 AND status = 'approving'", [id]);
        throw e;
      }
      await audit(req, "approve", "stock_adjustment", id);
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });
  router.post("/adjustments/:id/reject", adjust, async (req, res) => {
    try { const r = await query("UPDATE stock_adjustments SET status = 'rejected', approved_by = $2, approved_at = now() WHERE id = $1 AND status = 'draft' RETURNING id", [Number(req.params.id), actor(req)]); if (!r.length) throw bad("Only a draft adjustment can be rejected."); res.json({ ok: true }); } catch (e) { fail(res, e); }
  });
  router.delete("/adjustments/:id", edit, async (req, res) => {
    try { const r = await query("DELETE FROM stock_adjustments WHERE id = $1 AND status = 'draft' RETURNING id", [Number(req.params.id)]); if (!r.length) throw bad("Only a draft adjustment can be deleted."); res.json({ ok: true }); } catch (e) { fail(res, e); }
  });

  // The count sheet to print or capture: every roll and lot in a warehouse with what the system says.
  router.get("/stocktake-sheet", view, async (req, res) => {
    try {
      const wh = text(req.query.warehouse, 20) || "MAIN";
      const rolls = await query("SELECT roll_id, type, loc, remain FROM rolls WHERE COALESCE(warehouse_id, 'MAIN') = $1 AND remain > 0 ORDER BY loc, roll_id LIMIT 2000", [wh]);
      const lots = await query("SELECT m.id, m.barcode, i.name, m.location, m.uom, COALESCE((SELECT SUM(t.qty) FROM stock_txns t WHERE t.lot_id = m.id), 0) AS balance FROM material_lots m JOIN items i ON i.id = m.item_id WHERE m.warehouse_id = $1 ORDER BY m.location, m.barcode LIMIT 2000", [wh]);
      res.json({ warehouse: wh, rolls: rolls.map((r) => ({ rollId: r.roll_id, type: r.type, location: r.loc, system: Number(r.remain) })), lots: lots.filter((l) => Number(l.balance) > 0.0005).map((l) => ({ lotId: Number(l.id), barcode: l.barcode, item: l.name, location: l.location, uom: l.uom, system: r3(Number(l.balance)) })) });
    } catch (e) { fail(res, e); }
  });

  // ---------------- transfers between warehouses ----------------
  router.get("/warehouses", view, async (_req, res) => { try { res.json(await query("SELECT id, code, name, kind FROM warehouses WHERE active ORDER BY code")); } catch (e) { fail(res, e); } });
  router.get("/transfers", view, async (_req, res) => {
    try {
      const rows = await query("SELECT t.*, (SELECT count(*)::int FROM warehouse_transfer_lines l WHERE l.transfer_id = t.id) AS lines FROM warehouse_transfers t ORDER BY t.id DESC LIMIT 300");
      res.json(rows.map((t) => ({ id: Number(t.id), trfNo: t.trf_no, from: t.from_warehouse, to: t.to_warehouse, note: t.note, createdBy: t.created_by, createdAt: t.created_at, lines: t.lines })));
    } catch (e) { fail(res, e); }
  });
  router.post("/transfers", edit, async (req, res) => {
    try {
      const b = req.body || {};
      const from = text(b.from, 20), to = text(b.to, 20);
      for (const w of [from, to]) if (!(await query("SELECT 1 FROM warehouses WHERE id = $1 AND active", [w])).length) throw bad("Choose the warehouses to move between.");
      if (from === to) throw bad("From and to are the same warehouse.");
      const lines: any[] = Array.isArray(b.lines) ? b.lines : [];
      if (!lines.length) throw bad("Add at least one roll or lot.");
      const by = actor(req);
      const prepared: { t: Target; qty: number }[] = [];
      for (const l of lines) {
        const t = await target(l);
        if (t.warehouse !== from) throw bad(t.itemName + " " + t.ref + " is in " + t.warehouse + ", not " + from + ".");
        const qty = t.kind === "roll" ? t.balance : (l.qty === undefined || l.qty === "" ? t.balance : num(l.qty));
        if (qty === null || qty <= 0) throw bad("Enter a quantity for " + t.ref + ".");
        if (qty > t.balance + 0.0005) throw bad(t.itemName + " " + t.ref + ": only " + t.balance + " " + t.uom + " is there.");
        prepared.push({ t, qty });
      }
      const id = await withTx(async (q) => {
        const no = await nextDocNo("TRF");
        const ins = await q("INSERT INTO warehouse_transfers (trf_no, from_warehouse, to_warehouse, note, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id", [no, from, to, text(b.note, 300), by]);
        for (const p of prepared) {
          const t = p.t;
          let toLot: number | null = t.lotId;
          if (t.kind === "lot" && p.qty < t.balance - 0.0005) {
            // part of a lot moves: it becomes a new lot (new label) in the other warehouse
            const old = (await q("SELECT * FROM material_lots WHERE id = $1", [t.lotId]))[0];
            const { nextDocNo: nd } = await import("../lib/docNumbers");
            const barcode = (await nd("TL", 6)).replace("-", "");
            const nl = await q("INSERT INTO material_lots (item_id, lot_no, piece_no, batch_no, vendor_id, colour, qty, uom, warehouse_id, location, barcode, unit_cost, po_line_id, grv_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'',$10,$11,$12,$13) RETURNING id", [old.item_id, old.lot_no, old.piece_no, old.batch_no, old.vendor_id, old.colour, p.qty, old.uom, to, barcode, old.unit_cost, old.po_line_id, old.grv_id]);
            toLot = Number(nl[0].id);
          } else if (t.kind === "lot") {
            await q("UPDATE material_lots SET warehouse_id = $2 WHERE id = $1", [t.lotId, to]);
          }
          const doc = { docType: "TRF", docId: no, counterpartyType: "warehouse", counterpartyId: to, by, uom: t.uom, unitCost: t.cost, itemId: t.itemId };
          await postTxn({ ...doc, kind: "TRANSFER_OUT", qty: -p.qty, rollId: t.rollId, lotId: t.lotId, warehouseId: from, location: t.location, note: "To " + to }, q);
          await postTxn({ ...doc, kind: "TRANSFER_IN", qty: p.qty, rollId: t.rollId, lotId: toLot, warehouseId: to, location: "", counterpartyId: from, note: "From " + from }, q);
          if (t.kind === "roll") await q("UPDATE rolls SET warehouse_id = $2 WHERE roll_id = $1", [t.rollId, to]);
          await q("INSERT INTO warehouse_transfer_lines (transfer_id, item_id, roll_id, lot_id, new_lot_id, qty) VALUES ($1,$2,$3,$4,$5,$6)", [ins[0].id, t.itemId, t.rollId, t.lotId, toLot, p.qty]);
        }
        return Number(ins[0].id);
      });
      await audit(req, "create", "warehouse_transfer", id);
      res.status(201).json({ id, trfNo: (await query("SELECT trf_no FROM warehouse_transfers WHERE id = $1", [id]))[0].trf_no });
    } catch (e) { fail(res, e); }
  });

  // ---------------- sales of material ----------------
  router.get("/sales", view, async (_req, res) => {
    try { const rows = await query("SELECT s.*, (SELECT count(*)::int FROM material_sale_lines l WHERE l.sale_id = s.id) AS lines FROM material_sales s ORDER BY s.id DESC LIMIT 300"); res.json(rows.map((s) => ({ id: Number(s.id), saleNo: s.sale_no, customerName: s.customer_name, vatRate: Number(s.vat_rate), total: Number(s.total), lines: s.lines, note: s.note, createdBy: s.created_by, createdAt: s.created_at }))); } catch (e) { fail(res, e); }
  });
  router.get("/sales/:id", view, async (req, res) => {
    try {
      const s = (await query("SELECT * FROM material_sales WHERE id = $1", [Number(req.params.id)]))[0];
      if (!s) throw missing("Sale");
      const lines = await query("SELECT l.*, i.name AS item_name, i.uom FROM material_sale_lines l JOIN items i ON i.id = l.item_id WHERE l.sale_id = $1 ORDER BY l.id", [s.id]);
      const goods = r2(lines.reduce((a, l) => a + Number(l.qty) * Number(l.unit_price), 0));
      res.json({ id: Number(s.id), saleNo: s.sale_no, customerName: s.customer_name, vatRate: Number(s.vat_rate), note: s.note, createdBy: s.created_by, createdAt: s.created_at, goods, vat: r2((goods * Number(s.vat_rate)) / 100), total: Number(s.total), lines: lines.map((l) => ({ itemName: l.item_name, rollId: l.roll_id, lotId: l.lot_id === null ? null : Number(l.lot_id), qty: Number(l.qty), uom: l.uom, unitPrice: Number(l.unit_price), lineTotal: r2(Number(l.qty) * Number(l.unit_price)) })) });
    } catch (e) { fail(res, e); }
  });
  router.post("/sales", edit, async (req, res) => {
    try {
      const b = req.body || {};
      const customerName = text(b.customerName, 120);
      if (!customerName) throw bad("Enter who the material is sold to.");
      const vat = b.vatRate === undefined ? 15 : Number(b.vatRate);
      if (!Number.isFinite(vat) || vat < 0 || vat > 30) throw bad("The VAT rate must be between 0 and 30.");
      const lines: any[] = Array.isArray(b.lines) ? b.lines : [];
      if (!lines.length) throw bad("Add at least one roll or lot to sell.");
      const by = actor(req);
      const prepared: { t: Target; qty: number; price: number }[] = [];
      const seen = new Set<string>();
      for (const l of lines) {
        const t = await target(l);
        if (seen.has(t.ref)) throw bad(t.ref + " is on the sale twice.");
        seen.add(t.ref);
        const qty = t.kind === "roll" && (l.qty === undefined || l.qty === "") ? t.balance : num(l.qty);
        const price = num(l.unitPrice);
        if (qty === null || qty <= 0) throw bad("Enter a quantity for " + t.ref + ".");
        if (price === null || price < 0) throw bad("Enter a selling price for " + t.ref + ".");
        if (qty > t.balance + 0.0005) throw bad(t.itemName + " " + t.ref + ": only " + t.balance + " " + t.uom + " is on hand.");
        prepared.push({ t, qty, price });
      }
      const goods = r2(prepared.reduce((a, p) => a + p.qty * p.price, 0));
      const no = await nextDocNo("MS");
      const id = await withTx(async (q) => {
        const ins = await q("INSERT INTO material_sales (sale_no, customer_name, vat_rate, note, created_by, total) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [no, customerName, vat, text(b.note, 300), by, r2(goods * (1 + vat / 100))]);
        for (const p of prepared) await q("INSERT INTO material_sale_lines (sale_id, item_id, roll_id, lot_id, qty, unit_price) VALUES ($1,$2,$3,$4,$5,$6)", [ins[0].id, p.t.itemId, p.t.rollId, p.t.lotId, p.qty, p.price]);
        return Number(ins[0].id);
      });
      try {
        await applyAll(prepared.map((p) => ({ t: p.t, delta: -p.qty, histType: "SALE", kind: "SALE", doc: { type: "MS", id: no, counterpartyType: "customer", counterpartyId: customerName }, note: "Sold to " + customerName + " at " + p.price })), by);
      } catch (e) {
        // The stock could not be taken (someone else got there first): the sale is taken back, with nothing left half done.
        await query("DELETE FROM material_sales WHERE id = $1", [id]);
        throw e;
      }
      await audit(req, "create", "material_sale", id);
      res.status(201).json({ id, saleNo: no, total: r2(goods * (1 + vat / 100)) });
    } catch (e) { fail(res, e); }
  });

  // ---------------- ledger reconciliation ----------------
  // Every roll's balance against what the ledger holds for it. A difference means the roll's balance changed without a ledger row (or the other way round).
  router.get("/reconciliation", view, async (_req, res) => {
    try {
      const diffs = await query("SELECT r.roll_id, r.type, r.loc, r.remain, COALESCE((SELECT SUM(t.qty) FROM stock_txns t WHERE t.roll_id = r.roll_id), 0) AS ledger, (SELECT max(t.at) FROM stock_txns t WHERE t.roll_id = r.roll_id) AS last_post FROM rolls r WHERE abs(r.remain - COALESCE((SELECT SUM(t.qty) FROM stock_txns t WHERE t.roll_id = r.roll_id), 0)) > 0.005 ORDER BY abs(r.remain - COALESCE((SELECT SUM(t.qty) FROM stock_txns t WHERE t.roll_id = r.roll_id), 0)) DESC LIMIT 500");
      const n = Number((await query("SELECT count(*) AS n FROM rolls"))[0].n);
      const orphan = Number((await query("SELECT count(DISTINCT roll_id) AS n FROM stock_txns t WHERE roll_id <> '' AND NOT EXISTS (SELECT 1 FROM rolls r WHERE r.roll_id = t.roll_id) AND (SELECT SUM(qty) FROM stock_txns x WHERE x.roll_id = t.roll_id) <> 0"))[0].n);
      const negLots = await query("SELECT m.barcode, i.name, COALESCE((SELECT SUM(t.qty) FROM stock_txns t WHERE t.lot_id = m.id), 0) AS balance FROM material_lots m JOIN items i ON i.id = m.item_id WHERE COALESCE((SELECT SUM(t.qty) FROM stock_txns t WHERE t.lot_id = m.id), 0) < -0.0005");
      res.json({
        asAt: saToday(), rollsChecked: n, matched: n - diffs.length, differences: diffs.map((d) => ({ rollId: d.roll_id, type: d.type, location: d.loc, rollBalance: Number(d.remain), ledgerBalance: r3(Number(d.ledger)), difference: r3(Number(d.remain) - Number(d.ledger)), lastPosted: d.last_post })),
        deletedRollsWithBalance: orphan, negativeLots: negLots.map((l) => ({ barcode: l.barcode, item: l.name, balance: r3(Number(l.balance)) })),
      });
    } catch (e) { fail(res, e); }
  });
  // Brings the ledger into line with a roll (the roll's balance is taken as right).
  router.post("/reconciliation/correct", adjust, async (req, res) => {
    try {
      const rollId = text(req.body && req.body.rollId, 60);
      const t = await target({ rollId });
      const led = Number((await query("SELECT COALESCE(SUM(qty),0) AS q FROM stock_txns WHERE roll_id = $1", [rollId]))[0].q);
      const diff = r3(t.balance - led);
      if (Math.abs(diff) < 0.005) throw bad("That roll already matches its ledger.");
      if (!text(req.body && req.body.note, 300)) throw bad("Say why the ledger is being corrected.");
      await postTxn({ kind: "ADJ_UNITS", itemId: t.itemId, qty: diff, rollId, warehouseId: t.warehouse, location: t.location, unitCost: t.cost, docType: "reconciliation", docId: saToday(), reasonId: "adj_correction", by: actor(req), note: "Ledger corrected to match the roll: " + text(req.body.note, 200) });
      await audit(req, "correct", "ledger", rollId, { ledger: led }, { roll: t.balance });
      res.json({ ok: true, posted: diff });
    } catch (e) { fail(res, e); }
  });
}
