import { purchasingApi } from "@/lib/erpApi";
import { PageHead, Notice, Table, Badge, Btn, useLoad, fmtDate } from "@/components/erp";
import { printAsnSlip } from "@/lib/purchasingForms";
import { Link } from "wouter";

// Deliveries booked against purchase orders. They are received at the gate on the stores' Expected deliveries screen.
export default function Asns() {
  const list = useLoad(() => purchasingApi<any[]>("/asns"));
  const STATUS: Record<string, string> = { EXPECTED: "issued", RECEIVED: "received", CANCELLED: "cancelled" };
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Deliveries booked (ASN)" sub="A booking says what is coming, when, and into which bay. Book one from a purchase order." />
      <Notice>{list.err}</Notice>
      <Table head={["Ref", "Purchase order", "Vendor", "Booked for", "Bay", "Vessel or carrier", "ETD", "ETA", "Status", ""]} empty="No deliveries are booked.">
        {(list.data || []).map((a) => (
          <tr key={a.id} className="border-t border-gray-100">
            <td className="p-2 font-medium">{a.ref}</td><td className="p-2"><Link href={"/pos/" + a.po_id} className="text-primary underline">{a.po}</Link></td><td className="p-2">{a.supplier}</td>
            <td className="p-2 tabular-nums">{fmtDate(a.booked_for)}</td><td className="p-2">{a.bay}</td><td className="p-2">{a.vessel}</td><td className="p-2 tabular-nums">{fmtDate(a.etd)}</td><td className="p-2 tabular-nums">{fmtDate(a.eta)}</td>
            <td className="p-2"><Badge value={STATUS[a.status] || "issued"} /></td>
            <td className="p-2"><Btn kind="plain" onClick={() => printAsnSlip(a)}>Print slip</Btn></td>
          </tr>
        ))}
      </Table>
      <p className="mt-2 text-xs text-gray-500">Receive a booked delivery in Materials, Receive (Expected deliveries): the purchase order is updated from what arrives.</p>
    </div>
  );
}
