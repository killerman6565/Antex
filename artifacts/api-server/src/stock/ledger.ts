import { query } from "../lib/pg";
import { newId } from "../ref/store";

// The stock ledger (table stock_txns): one signed row for every change in quantity. Fabric rolls keep their own balance (rolls.remain) as before;
// every movement of a roll writes a history line, and that one place (lib/stores/history.ts) posts the ledger row, so no screen has to remember to.
// The quantity posted is the roll's new balance minus what the ledger already holds for it, so the ledger always lands on the roll's balance, and
// a roll whose balance was changed some way that left no history line shows up as a difference in the reconciliation report (phase 5d).

type Q = (text: string, params?: unknown[]) => Promise<any[]>;
const clean = (v: unknown) => String(v === undefined || v === null ? "" : v).replace(/\s+/g, " ").trim();
const alnum = (s: string) => s.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
const r3 = (n: number) => Math.round(n * 1000) / 1000;

export type Txn = {
  kind: string; itemId: string; qty: number; rollId?: string; lotId?: number | null; warehouseId?: string; location?: string; uom?: string; unitCost?: number | null;
  docType?: string; docId?: string; docLine?: string; orderId?: number | null; cutSheetId?: number | null; counterpartyType?: string; counterpartyId?: string;
  reasonId?: string; note?: string; by?: string; at?: Date; skuId?: string; grade?: string;
};

export async function postTxn(t: Txn, q: Q = query): Promise<number> {
  const cost = t.unitCost === undefined || t.unitCost === null || !Number.isFinite(Number(t.unitCost)) ? null : Number(t.unitCost);
  const value = cost === null ? null : Math.round(t.qty * cost * 100) / 100;
  const r = await q(
    "INSERT INTO stock_txns (at, by_user, kind, item_id, roll_id, lot_id, warehouse_id, location, qty, uom, unit_cost, value, doc_type, doc_id, doc_line, order_id, cut_sheet_id, counterparty_type, counterparty_id, reason_id, note, sku_id, grade) " +
      "VALUES (COALESCE($1, now()),$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23) RETURNING id",
    [t.at || null, clean(t.by), t.kind, t.itemId, clean(t.rollId), t.lotId ?? null, t.warehouseId || "MAIN", clean(t.location), r3(t.qty), t.uom || "m", cost, value, clean(t.docType), clean(t.docId), clean(t.docLine),
      t.orderId ?? null, t.cutSheetId ?? null, clean(t.counterpartyType), clean(t.counterpartyId), clean(t.reasonId), clean(t.note).slice(0, 300), clean(t.skuId), clean(t.grade)],
  );
  return Number(r[0].id);
}

// A fabric item is a quality (the roll's type text). Found by name, made when missing.
export async function itemIdForFabric(type: unknown, q: Q = query): Promise<string> {
  const name = clean(type) || "Unassigned fabric";
  const found = await q("SELECT id FROM items WHERE kind = 'fabric' AND lower(name) = lower($1) AND colour = '' LIMIT 1", [name]);
  if (found.length) return found[0].id;
  const base = "F-" + (alnum(name).slice(0, 20) || "FABRIC");
  for (let i = 0; i < 60; i++) {
    const code = i === 0 ? base : base + (i + 1);
    const id = newId();
    const ins = await q("INSERT INTO items (id, code, kind, name, uom) VALUES ($1,$2,'fabric',$3,'m') ON CONFLICT DO NOTHING RETURNING id", [id, code, name]);
    if (ins.length) return id;
    const again = await q("SELECT id FROM items WHERE kind = 'fabric' AND lower(name) = lower($1) AND colour = '' LIMIT 1", [name]);
    if (again.length) return again[0].id;
  }
  throw new Error("Could not make an item for " + name);
}

// A trim, packaging or spare item by code (made when missing, with the details given).
export async function itemIdByCode(code: string, make: { kind: string; name: string; uom?: string; colour?: string; stdCost?: number | null; vendorId?: string }, q: Q = query): Promise<string> {
  const c = clean(code);
  const found = await q("SELECT id FROM items WHERE lower(code) = lower($1)", [c]);
  if (found.length) return found[0].id;
  // The same kind, name and colour under another code is the same item.
  const same = await q("SELECT id FROM items WHERE kind = $1 AND lower(name) = lower($2) AND lower(colour) = lower($3)", [make.kind, make.name, make.colour || ""]);
  if (same.length) return same[0].id;
  const id = newId();
  await q("INSERT INTO items (id, code, kind, name, uom, colour, std_cost, vendor_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING", [id, c, make.kind, make.name, make.uom || "each", make.colour || "", make.stdCost ?? null, make.vendorId || ""]);
  const again = await q("SELECT id FROM items WHERE lower(code) = lower($1)", [c]);
  if (!again.length) throw new Error("Could not make the item " + c + ".");
  return again[0].id;
}

const KIND: Record<string, string> = { RECEIPT: "GRV_IN", ISSUE: "ISSUE", RETURN: "RETURN", STOCKTAKE: "STOCKTAKE", REMNANT: "REMNANT_IN", QUALITY: "QUARANTINE_OUT", DELETED: "WRITE_OFF", DISCREPANCY: "STOCKTAKE", RELOCATE: "QUARANTINE_IN", TRANSFER: "TRANSFER", RTV: "RTV", ADJUSTMENT: "ADJ_UNITS", SALE: "SALE", WAREHOUSE_OUT: "TRANSFER_OUT", WAREHOUSE_IN: "TRANSFER_IN" };

// Called for every roll history line. Never throws: a ledger fault must not stop a roll being issued; it shows in the reconciliation instead.
// doc: the document the movement belongs to (a return to vendor, an adjustment, a sale). It is written on the ledger row itself,
// so nothing has to go back afterwards and relabel the latest row of the roll.
export async function syncFromHistory(rec: { rollId?: string; type?: string; qty?: number; balance?: number; operator?: string; notes?: string; id?: number }, doc?: { docType?: string; docId?: string; docLine?: string; reasonId?: string; counterpartyType?: string; counterpartyId?: string }): Promise<void> {
  try {
    const rollId = clean(rec.rollId);
    if (!rollId || rollId === "-" || rec.balance === undefined || rec.balance === null) return;
    const balance = Number(rec.balance);
    if (!Number.isFinite(balance)) return;
    const roll = (await query("SELECT type, loc, COALESCE((data->>'cost')::numeric, 0) AS cost, item_id FROM rolls WHERE roll_id = $1", [rollId]))[0];
    const last = (await query("SELECT item_id, unit_cost, warehouse_id FROM stock_txns WHERE roll_id = $1 ORDER BY id DESC LIMIT 1", [rollId]))[0];
    const held = (await query("SELECT COALESCE(SUM(qty), 0) AS q, count(*)::int AS n FROM stock_txns WHERE roll_id = $1", [rollId]))[0];
    let prior = Number(held.q);
    const type = String(rec.type || "");
    const itemId = (roll && roll.item_id) || (last && last.item_id) || (roll ? await itemIdForFabric(roll.type) : "");
    if (!itemId) return;
    const cost = roll && Number(roll.cost) > 0 ? Number(roll.cost) : last && last.unit_cost !== null ? Number(last.unit_cost) : null;
    // A roll the ledger has never seen, moved by something other than its first receipt: record what it held before this move.
    if (held.n === 0 && !["RECEIPT", "REMNANT", "RELOCATE"].includes(type)) {
      const before = type === "ISSUE" ? balance + Number(rec.qty || 0) : type === "RETURN" ? balance - Number(rec.qty || 0) : 0;
      if (before > 0) { await postTxn({ kind: "ADJ_UNITS", itemId, qty: before, rollId, unitCost: cost, location: roll ? roll.loc : "", note: "Opening balance (roll had no ledger lines)", by: "System" }); prior = before; }
    }
    const delta = r3(balance - prior);
    if (Math.abs(delta) < 0.0005) return;
    const kind = type === "RELOCATE" && delta < 0 ? "ADJ_UNITS" : KIND[type] || "ADJ_UNITS";
    await postTxn({
      kind, itemId, qty: delta, rollId, unitCost: cost, warehouseId: kind === "QUARANTINE_IN" ? "QUAR" : (last && last.warehouse_id) || "MAIN", location: roll ? roll.loc : "",
      docType: (doc && doc.docType) || "roll_history", docId: doc && doc.docType ? clean(doc.docId) : rec.id ? String(rec.id) : "", docLine: doc ? doc.docLine : undefined,
      reasonId: doc ? doc.reasonId : undefined, counterpartyType: doc ? doc.counterpartyType : undefined, counterpartyId: doc ? doc.counterpartyId : undefined,
      note: clean(rec.notes), by: clean(rec.operator),
    });
    if (roll && !roll.item_id) await query("UPDATE rolls SET item_id = $2 WHERE roll_id = $1", [rollId, itemId]);
  } catch (e: any) {
    console.error("[ledger] could not post a roll movement:", e.message);
  }
}

// A roll's balance changed without a history line of its own (the source roll of a remnant). Posts the difference against the ledger.
export async function syncRollBalance(rollId: string, balanceAfter: number, kind: string, note: string, by = ""): Promise<void> {
  try {
    const roll = (await query("SELECT type, loc, COALESCE((data->>'cost')::numeric, 0) AS cost, item_id FROM rolls WHERE roll_id = $1", [rollId]))[0];
    if (!roll) return;
    const itemId = roll.item_id || (await itemIdForFabric(roll.type));
    const prior = Number((await query("SELECT COALESCE(SUM(qty), 0) AS q FROM stock_txns WHERE roll_id = $1", [rollId]))[0].q);
    const delta = r3(balanceAfter - prior);
    if (Math.abs(delta) < 0.0005) return;
    await postTxn({ kind, itemId, qty: delta, rollId, unitCost: Number(roll.cost) > 0 ? Number(roll.cost) : null, location: roll.loc, note, by });
  } catch (e: any) {
    console.error("[ledger] could not post a roll balance:", e.message);
  }
}

// Once, at start-up: every roll that has no ledger lines gets an opening balance equal to what it holds now, and its item.
export async function backfillLedger(): Promise<number> {
  if (!process.env.DATABASE_URL) return 0;
  const rolls = await query("SELECT roll_id, type, loc, remain, COALESCE((data->>'cost')::numeric, 0) AS cost FROM rolls r WHERE NOT EXISTS (SELECT 1 FROM stock_txns t WHERE t.roll_id = r.roll_id)");
  let n = 0;
  for (const r of rolls) {
    const itemId = await itemIdForFabric(r.type);
    await query("UPDATE rolls SET item_id = $2 WHERE roll_id = $1", [r.roll_id, itemId]);
    if (Number(r.remain) !== 0) { await postTxn({ kind: "ADJ_UNITS", itemId, qty: Number(r.remain), rollId: r.roll_id, unitCost: Number(r.cost) > 0 ? Number(r.cost) : null, location: r.loc, note: "Opening balance when the ledger started", by: "System" }); n++; }
  }
  // Rolls that already have ledger lines but no item (should be none) are tied up too.
  await query("UPDATE rolls r SET item_id = (SELECT item_id FROM stock_txns t WHERE t.roll_id = r.roll_id ORDER BY id LIMIT 1) WHERE item_id IS NULL AND EXISTS (SELECT 1 FROM stock_txns t WHERE t.roll_id = r.roll_id)");
  return n;
}
