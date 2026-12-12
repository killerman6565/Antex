import { useState } from "react";
import { stockApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, inputCls, useLoad, fmtMoney, fmtDate } from "@/components/erp";
import { refOf, printSale } from "@/lib/stockForms";

// Sell fabric (remnants, surplus) or trims to a customer. The stock leaves the ledger as a SALE; invoicing picks it up in Phase 7b.
export default function MaterialSales() {
  const list = useLoad(() => stockApi<any[]>("/sales"));
  const [f, setF] = useState({ customerName: "", note: "", ref: "", qty: "", price: "" }); const [lines, setLines] = useState<{ ref: string; qty: string; price: string }[]>([]);
  const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const make = async () => { setErr(""); setOk(""); try { const ls = []; for (const l of lines) ls.push({ ...(await refOf(l.ref)), qty: l.qty === "" ? undefined : Number(l.qty), unitPrice: Number(l.price) }); const r = await stockApi<any>("/sales", send("POST", { customerName: f.customerName, note: f.note, lines: ls })); setOk("Sold on " + r.saleNo + ". Total " + fmtMoney(r.total) + " including VAT."); setLines([]); list.reload(); } catch (e: any) { setErr(e.message); } };
  const print = async (id: number) => printSale(await stockApi("/sales/" + id));
  return (
    <div className="mx-auto max-w-5xl p-4 md:p-6">
      <PageHead title="Sell material" sub="Remnants, surplus fabric and trims sold to a customer." />
      <Notice>{err || list.err}</Notice><Notice kind="ok">{ok}</Notice>
      <Card className="mb-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="Sold to" className="md:col-span-2"><input aria-label="Sold to" className={inputCls} value={f.customerName} onChange={(e) => setF({ ...f, customerName: e.target.value })} /></Field>
          <Field label="Note" className="md:col-span-2"><input aria-label="Note" className={inputCls} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
          <Field label="Roll ID or trim label"><input aria-label="Roll or label" className={inputCls} value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} /></Field>
          <Field label="Quantity (blank for the whole roll)"><input aria-label="Quantity" type="number" min={0} className={inputCls} value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>
          <Field label="Price each (excl. VAT)"><input aria-label="Price" type="number" min={0} step="0.01" className={inputCls} value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></Field>
          <div className="flex items-end"><Btn kind="plain" disabled={!f.ref.trim() || f.price === ""} onClick={() => { setLines([...lines, { ref: f.ref, qty: f.qty, price: f.price }]); setF({ ...f, ref: "", qty: "", price: "" }); }}>Add</Btn></div>
        </div>
        {lines.length > 0 && <div className="mt-2 text-sm">{lines.map((l, i) => <div key={i}>{l.ref} · {l.qty || "whole"} at {l.price}</div>)}</div>}
        <div className="mt-3"><Btn onClick={make} disabled={!f.customerName.trim() || !lines.length}>Sell</Btn></div>
      </Card>
      <Table head={["Sale", "Sold to", "Lines", "Total (incl. VAT)", "By", "Date", ""]} empty="Nothing sold yet.">
        {(list.data || []).map((s) => <tr key={s.id} className="border-t border-gray-100" data-testid="sale-row"><td className="p-2 font-medium">{s.saleNo}</td><td className="p-2">{s.customerName}</td><td className="p-2 tabular-nums">{s.lines}</td><td className="p-2 tabular-nums">{fmtMoney(s.total)}</td><td className="p-2">{s.createdBy}</td><td className="p-2">{fmtDate(String(s.createdAt).slice(0, 10))}</td><td className="p-2"><button className="text-xs text-primary underline" onClick={() => print(s.id)}>Print</button></td></tr>)}
      </Table>
    </div>
  );
}
