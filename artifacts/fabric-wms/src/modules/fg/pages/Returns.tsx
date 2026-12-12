import { useState } from "react";
import { fgApi, salesApi, rootApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, inputCls, useLoad } from "@/components/erp";
import { printReturnNote } from "@/lib/fgForms";

// Customer returns: what came back, why, and what grade it goes back into stock as. The reasons come from the Return reasons list.
export default function Returns() {
  const list = useLoad(() => fgApi<any[]>("/returns"));
  const custs = useLoad(() => salesApi<any[]>("/customers"));
  const reasons = useLoad(() => rootApi<any>("/reasons?kind=return"));
  const skus = useLoad(() => fgApi<any[]>("/skus"));
  const [f, setF] = useState({ customerId: "", reasonId: "", note: "", skuId: "", qty: "1", grade: "second", salesOrderId: "" });
  const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const orders = useLoad(() => (f.customerId ? salesApi<any[]>("/sales-orders?customerId=" + f.customerId) : Promise.resolve([])), [f.customerId]);
  const save = async () => {
    setErr(""); setOk("");
    try { await fgApi("/returns", send("POST", { customerId: f.customerId, reasonId: f.reasonId, note: f.note, salesOrderId: f.salesOrderId ? Number(f.salesOrderId) : undefined, lines: [{ skuId: f.skuId, qty: Number(f.qty), grade: f.grade }] })); setOk("Return recorded and the stock is back on the ledger."); setF({ ...f, skuId: "", qty: "1", note: "" }); list.reload(); } catch (e: any) { setErr(e.message); }
  };
  const print = async (id: number) => { try { printReturnNote(await fgApi<any>("/returns/" + id)); } catch (e: any) { setErr(e.message); } };
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Customer returns" sub="Goods that come back from a customer or a DC." />
      <Notice>{err || list.err}</Notice><Notice kind="ok">{ok}</Notice>
      <Card title="Record a return" className="mb-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="Customer"><select aria-label="Customer" className={inputCls} value={f.customerId} onChange={(e) => setF({ ...f, customerId: e.target.value, salesOrderId: "" })}><option value="">Choose</option>{(custs.data || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Sales order (optional)"><select aria-label="Sales order" className={inputCls} value={f.salesOrderId} onChange={(e) => setF({ ...f, salesOrderId: e.target.value })}><option value="">Not linked</option>{(orders.data || []).map((o) => <option key={o.id} value={o.id}>{o.soNo} · {o.customerPo}</option>)}</select></Field>
          <Field label="Reason"><select aria-label="Reason" className={inputCls} value={f.reasonId} onChange={(e) => setF({ ...f, reasonId: e.target.value })}><option value="">Choose</option>{(reasons.data ? reasons.data.reasons : []).map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
          <Field label="SKU"><select aria-label="SKU" className={inputCls} value={f.skuId} onChange={(e) => setF({ ...f, skuId: e.target.value })}><option value="">Choose</option>{(skus.data || []).map((s) => <option key={s.id} value={s.id}>{s.skuCode}</option>)}</select></Field>
          <Field label="Quantity"><input aria-label="Quantity" type="number" min={1} className={inputCls} value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>
          <Field label="Goes back as"><select aria-label="Grade" className={inputCls} value={f.grade} onChange={(e) => setF({ ...f, grade: e.target.value })}><option value="second">Second</option><option value="first">First</option></select></Field>
          <Field label="Note" className="md:col-span-2"><input aria-label="Note" className={inputCls} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        </div>
        <div className="mt-3"><Btn onClick={save} disabled={!f.customerId || !f.reasonId || !f.skuId}>Record the return</Btn></div>
      </Card>
      <Table head={["Return", "Customer", "Order", "Reason", "Units", "By", "When", ""]} empty="No returns yet.">
        {(list.data || []).map((r) => <tr key={r.id} className="border-t border-gray-100" data-testid="return-row"><td className="p-2 font-medium">{r.retNo}</td><td className="p-2">{r.customer}</td><td className="p-2">{r.soNo}</td><td className="p-2">{r.reason}</td><td className="p-2 tabular-nums">{r.units}</td><td className="p-2">{r.createdBy}</td><td className="p-2 text-xs">{String(r.at).slice(0, 10)}</td><td className="p-2 text-xs"><button className="text-primary underline" onClick={() => print(r.id)}>Print</button></td></tr>)}
      </Table>
    </div>
  );
}
