import { query } from "../lib/pg";

// Called when a delivery has been received at the gate (stores' Expected deliveries). If it was an ASN against a PO, the PO lines are updated from the
// metres actually received and the job's "fabric received" step is ticked. Never throws: the rolls are already in stock either way.
export async function afterDeliveryReceived(deliveryId: string | number): Promise<void> {
  try {
    const d = (await query("SELECT id, po_id, data FROM deliveries WHERE id = $1", [Number(deliveryId)]))[0];
    if (!d || !d.po_id) return;
    const rolls: any[] = Array.isArray(d.data && d.data.rolls) ? d.data.rolls : [];
    const byLine = new Map<number, number>();
    for (const r of rolls) {
      const m = Number(r.actualMetres);
      if (r.poLineId && Number.isFinite(m) && m > 0) byLine.set(Number(r.poLineId), (byLine.get(Number(r.poLineId)) || 0) + m);
    }
    if (!byLine.size) return;
    await query("UPDATE receivings SET po_id = $1, kind = 'FABRIC', grv_no = $3, warehouse_id = 'MAIN' WHERE id = (SELECT NULLIF(data->>'receivingId','')::bigint FROM deliveries WHERE id = $2)", [d.po_id, d.id, String(d.data.ref || "")]);
    const { applyReceiptFromGate } = await import("./gate.js");
    await applyReceiptFromGate(Number(d.po_id), byLine, String(d.data.ref || ""), String(d.data.receivedBy || ""));
  } catch (e: any) {
    console.error("[purchasing] could not update the PO from a received delivery:", e.message);
  }
}
