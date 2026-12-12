import { query, withTx } from "../lib/pg";
import { tickJobs } from "./index";
import { saToday } from "./util";

// The PO's own books after fabric was received through an ASN: the rolls are already made by the stores' receive screen, so only the PO side is done here.
export async function applyReceiptFromGate(poId: number, byLine: Map<number, number>, ref: string, by: string): Promise<void> {
  const po = (await query("SELECT p.*, to_char(p.po_date,'YYYY-MM-DD') AS po_date_s, to_char(p.due,'YYYY-MM-DD') AS due_s FROM purchase_orders p WHERE id = $1", [poId]))[0];
  if (!po) return;
  const grvNo = ref || "ASN";
  await withTx(async (q) => {
    for (const [lineId, qty] of byLine) {
      const pl = (await q("SELECT * FROM purchase_order_lines WHERE id = $1 AND po_id = $2", [lineId, poId]))[0];
      if (!pl) continue;
      await q("UPDATE purchase_order_lines SET qty_received = qty_received + $2, status = CASE WHEN qty_received + $2 >= qty_ordered * 0.999 THEN 'received' ELSE 'part' END WHERE id = $1", [lineId, qty]);
      if (Number(pl.qty_received) === 0 && po.vendor_id) {
        const actual = Math.max(0, Math.round((new Date(saToday()).getTime() - new Date(po.po_date_s).getTime()) / 86400000));
        const promised = po.due_s ? Math.max(0, Math.round((new Date(po.due_s).getTime() - new Date(po.po_date_s).getTime()) / 86400000)) : null;
        await q("INSERT INTO vendor_lead_times (vendor_id, item_id, promised_days, actual_days_avg, samples) VALUES ($1,$2,$3,$4,1) ON CONFLICT (vendor_id, item_id) DO UPDATE SET actual_days_avg = (vendor_lead_times.actual_days_avg * vendor_lead_times.samples + $4) / (vendor_lead_times.samples + 1), samples = vendor_lead_times.samples + 1, promised_days = COALESCE($3, vendor_lead_times.promised_days)", [po.vendor_id, pl.item_id, promised, actual]);
      }
      // Tag the rolls the stores made for this line (they carry the PO number and the item's name) and their ledger rows.
      const item = (await q("SELECT name FROM items WHERE id = $1", [pl.item_id]))[0];
      const rs = await q("UPDATE rolls SET po_line_id = $1, grv_id = $2, item_id = COALESCE(item_id, $3) WHERE po = $4 AND type = $5 AND po_line_id IS NULL RETURNING roll_id", [lineId, grvNo, pl.item_id, po.po_no, item ? item.name : ""]);
      if (rs.length) await q("UPDATE stock_txns SET doc_type = 'GRV', doc_id = $2, doc_line = $3, counterparty_type = 'vendor', counterparty_id = $4, order_id = $5 WHERE roll_id = ANY($1::text[]) AND kind = 'GRV_IN'", [rs.map((r) => r.roll_id), grvNo, String(pl.line_no), po.vendor_id, pl.order_id || po.order_id || null]);
    }
    const after = await q("SELECT qty_ordered, qty_received, status FROM purchase_order_lines WHERE po_id = $1", [poId]);
    const done = after.every((l) => Number(l.qty_received) >= Number(l.qty_ordered) * 0.999 || l.status === "closed");
    await q("UPDATE purchase_orders SET status = $2, updated_at = now() WHERE id = $1", [poId, done ? "received" : "part_received"]);
  });
  await tickJobs(poId, "fabrecv", "fabric");
}
