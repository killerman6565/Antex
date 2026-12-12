import { query } from "../lib/pg";
import { deliveriesDb } from "../lib/deliveriesDb.js";
import { isDay, text, bad } from "./util";

// An ASN is an expected delivery (ED-0001) that carries the PO it is against and the vendor's booking (vessel, ETD, ETA, the bay and day it is booked for).
// Receiving it at the gate uses the stores' own Expected deliveries screen, as before; the PO is updated from that (see purchasing/afterDelivery.ts).
export async function createAsn(po: any, lines: any[], b: any) {
  const fabric = lines.filter((l) => l.item_kind === "fabric" && Number(l.qty_ordered) > Number(l.qty_received));
  if (!fabric.length) throw bad("This purchase order has no fabric left to expect. Trims are received on the purchase order itself.");
  const date = (k: string) => { const v = b[k]; if (v === undefined || v === null || v === "") return null; if (!isDay(v)) throw bad("The " + k + " date must be yyyy-mm-dd."); return v; };
  const eta = date("eta"), etd = date("etd"), bookedFor = date("bookedFor") || eta;
  const rolls = fabric.map((l, i) => ({
    idx: i + 1, type: l.item_name || l.description, supplierRollNo: "", lot: "", metres: Math.round((Number(l.qty_ordered) - Number(l.qty_received)) * 100) / 100, kg: "", width: "", gsm: "", price: Number(l.unit_price) + Number(l.landed_extra_per_unit || 0),
    state: "EXPECTED", actualMetres: null, rollId: "", storageLoc: "", shade: "", poLineId: Number(l.id),
  }));
  const d = await deliveriesDb.create({ supplier: po.vendor_name || "", dn: text(b.dn, 60), po: po.po_no, customer: "", expectedDate: eta || po.due_s || "", status: "EXPECTED", rolls, extras: [], createdBy: text(b.by, 80) || "Purchasing", poId: po.id });
  await query("UPDATE deliveries SET po_id = $2, booked_for = $3, bay = $4, vessel = $5, etd = $6, eta = $7 WHERE id = $1", [d.id, po.id, bookedFor, text(b.bay, 40), text(b.vessel, 80), etd, eta]);
  return { id: d.id, ref: d.ref, poNo: po.po_no, bookedFor, eta, etd, bay: text(b.bay, 40), vessel: text(b.vessel, 80), lines: rolls.length };
}
