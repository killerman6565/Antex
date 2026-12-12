import { query } from "../lib/pg";
import { rollsDb, historyDb, receivingsDb } from "../lib/stores/index.js";
import { genRollCode } from "../lib/fabricCatalogue.js";
import { postTxn } from "../stock/ledger";
import { nextDocNo } from "../lib/docNumbers";
import { bad, dmy } from "./util";

export type ReceiptLine = { lineId: number; qty: number; rolls?: number; lot?: string };

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Checks every fabric line can be split into its rolls before anything is made, so a bad line cannot leave earlier lines half done. */
export function checkRolls(lines: ReceiptLine[], poLines: any[]): void {
  for (const rl of lines) {
    const pl = poLines.find((l) => Number(l.id) === rl.lineId);
    const n = Math.min(500, Math.max(1, Math.floor(rl.rolls || 1)));
    const each = r2(rl.qty / n);
    if (!(each > 0) || !(r2(rl.qty - each * (n - 1)) > 0)) throw bad("Line " + (pl ? pl.line_no : rl.lineId) + ": " + n + " rolls is too many for " + rl.qty + " metres.");
  }
}

// Fabric against a PO line: the metres become that many rolls (each with its own roll id and label), at the PO's price plus landed extras per metre.
// The roll history line each roll writes posts the ledger row (stock/ledger.ts); this only tags those rows with the GRV and the vendor.
export async function receiveFabric(a: { poRow: any; poLines: any[]; lines: ReceiptLine[]; grvNo: string; dn: string; receivedBy: string; date: string; location: string; supplier: string; made: any[] }): Promise<number> {
  const rolled = a.lines.reduce((s, l) => s + Math.min(500, Math.max(1, Math.floor(l.rolls || 1))), 0);
  const receiving = await receivingsDb.create({ date: dmy(a.date), supplier: a.supplier, dn: a.dn, po: a.poRow.po_no, receivedBy: a.receivedBy, mode: "PO", customer: "", location: a.location, lineCount: rolled, lotCount: a.lines.length, discCount: 0, grvNo: a.grvNo });
  const now = new Date().toLocaleString("en-ZA");
  for (const rl of a.lines) {
    const pl = a.poLines.find((l) => Number(l.id) === rl.lineId)!;
    const type = pl.item_name || pl.description;
    const lot = rl.lot || a.grvNo;
    const n = Math.min(500, Math.max(1, Math.floor(rl.rolls || 1)));
    const each = r2(rl.qty / n);
    const cost = Number(pl.unit_price) + Number(pl.landed_extra_per_unit || 0);
    const rollIds: string[] = [];
    for (let k = 0; k < n; k++) {
      const len = k === n - 1 ? r2(rl.qty - each * (n - 1)) : each;
      if (!(len > 0)) throw bad("Line " + pl.line_no + ": " + n + " rolls is too many for " + rl.qty + " metres.");
      const gen = await genRollCode(type, lot);
      await rollsDb.create({ rollId: gen.rollId, type, cat: "STOCK", colour: lot, colCode: gen.colCode, fabricCat: gen.fabricCat, len, remain: len, loc: a.location, supplier: a.supplier, customer: "", po: a.poRow.po_no, cost, colourCode: "", comp: "", width: "", gsm: "", date: dmy(a.date), notes: "Received on " + a.grvNo + (a.dn ? " | " + a.dn : ""), shade: "", storageLoc: "", isRemnant: false, sourceRoll: "", photoPath: "", garmentType: "", receivingId: receiving.id, lotRolls: n });
      await historyDb.create({ date: now, rollId: gen.rollId, type: "RECEIPT", qty: len, balance: len, operator: a.receivedBy, notes: "Receiving: " + a.supplier + " / " + (a.dn || "—") + " | " + type + " | lot " + lot + " | " + a.grvNo + " | " + a.poRow.po_no });
      rollIds.push(gen.rollId);
    }
    await query("UPDATE rolls SET po_line_id = $2, grv_id = $3, warehouse_id = $4, lot = $5, item_id = COALESCE(item_id, $6) WHERE roll_id = ANY($1::text[])", [rollIds, pl.id, a.grvNo, a.poRow.warehouse_id || "MAIN", lot, pl.item_id]);
    await query("UPDATE stock_txns SET doc_type = 'GRV', doc_id = $2, doc_line = $3, counterparty_type = 'vendor', counterparty_id = $4, order_id = $5 WHERE roll_id = ANY($1::text[]) AND kind = 'GRV_IN'", [rollIds, a.grvNo, String(pl.line_no), a.poRow.vendor_id, pl.order_id || a.poRow.order_id || null]);
    a.made.push({ itemName: type, qty: rl.qty, lot, rolls: rollIds });
  }
  return Number(receiving.id);
}

// A trim, packaging item or spare against a PO line: one lot with a barcode label, at the PO's price plus landed extras.
export async function receiveLot(a: { poRow: any; line: any; rl: ReceiptLine; grvNo: string; dn: string; receivedBy: string; date: string; location: string; made: any[] }): Promise<void> {
  const pl = a.line;
  const lotNo = a.rl.lot || a.grvNo;
  const cost = Number(pl.unit_price) + Number(pl.landed_extra_per_unit || 0);
  const barcode = (await nextDocNo("TL", 6)).replace("-", "");
  const wh = a.poRow.warehouse_id || "TRIM";
  const ins = await query(
    "INSERT INTO material_lots (item_id, lot_no, vendor_id, colour, qty, uom, warehouse_id, location, barcode, unit_cost, po_line_id, grv_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id",
    [pl.item_id, lotNo, a.poRow.vendor_id, pl.colour || "", a.rl.qty, pl.uom, wh, a.location === "Main" ? "" : a.location, barcode, cost, pl.id, a.grvNo],
  );
  await postTxn({ kind: "GRV_IN", itemId: pl.item_id, qty: a.rl.qty, lotId: ins[0].id, warehouseId: wh, location: a.location === "Main" ? "" : a.location, uom: pl.uom, unitCost: cost, docType: "GRV", docId: a.grvNo, docLine: String(pl.line_no), orderId: pl.order_id || a.poRow.order_id || null, counterpartyType: "vendor", counterpartyId: a.poRow.vendor_id, by: a.receivedBy, note: "Received on " + a.poRow.po_no + (a.dn ? " | " + a.dn : "") });
  a.made.push({ itemName: pl.item_name || pl.description, qty: a.rl.qty, lot: lotNo, lotId: Number(ins[0].id), barcode });
}
