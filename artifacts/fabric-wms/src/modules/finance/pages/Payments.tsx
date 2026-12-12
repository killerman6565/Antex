import { useState } from "react";
import { financeApi } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, inputCls, useLoad, fmtMoney, fmtDate } from "@/components/erp";
import { printRemittance } from "@/lib/financeForms";

// Every payment in and out. A supplier's remittance advice (what we paid them, by bill) prints from here.
export default function Payments() {
  const [dir, setDir] = useState("");
  const list = useLoad(() => financeApi<any[]>("/payments" + (dir ? "?direction=" + dir : "")), [dir]);
  const [err, setErr] = useState("");
  const remit = async (vendorId: string) => { setErr(""); try { printRemittance(await financeApi<any>("/remittance/" + vendorId)); } catch (e: any) { setErr(e.message); } };
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Payments" sub="Money received from customers and paid to suppliers." />
      <Notice>{err || list.err}</Notice>
      <select aria-label="Direction" className={inputCls + " mb-3 !w-auto"} value={dir} onChange={(e) => setDir(e.target.value)}><option value="">In and out</option><option value="out">Received from customers</option><option value="in">Paid to suppliers</option></select>
      <Table head={["Payment", "Date", "", "Name", "Invoice", "Method", "Reference", "Amount", ""]} empty="No payments yet.">
        {(list.data || []).map((p) => <tr key={p.id} className="border-t border-gray-100" data-testid="pay-row"><td className="p-2 font-medium">{p.payNo}</td><td className="p-2 text-xs">{fmtDate(p.date)}</td><td className="p-2 text-xs">{p.direction === "out" ? "received" : "paid"}</td><td className="p-2">{p.counterparty}</td><td className="p-2 text-xs">{p.invNo}</td><td className="p-2">{p.method}</td><td className="p-2 text-xs">{p.reference}</td><td className="p-2 tabular-nums">{fmtMoney(p.amount)}</td><td className="p-2 text-xs">{p.direction === "in" && <button className="text-primary underline" onClick={() => remit(p.counterpartyId)}>Remittance</button>}</td></tr>)}
      </Table>
    </div>
  );
}
