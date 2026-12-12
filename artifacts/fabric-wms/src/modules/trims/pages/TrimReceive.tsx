import { ReceivingCheckFields, emptyCheck, hasCheck } from "@/components/ReceivingCheck";
import { rootApi } from "@/lib/erpApi";
import { useState } from "react";
import { Link } from "wouter";
import { trimsApi, stockApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Btn, Card, Field, inputCls, useLoad } from "@/components/erp";
import { printTrimLabels } from "@/lib/trimForms";

// Receive trims that did not come on a purchase order. Trims that did are received on the purchase order (Purchasing).
export default function TrimReceive() {
  const items = useLoad(() => stockApi<any[]>("/items?active=true"));
  const trimItems = (items.data || []).filter((i) => ["trim", "packaging", "spare"].includes(i.kind));
  const [f, setF] = useState({ itemId: "", itemCode: "", name: "", qty: "", lotNo: "", batchNo: "", location: "", unitCost: "", dn: "", note: "" });
  const [err, setErr] = useState(""); const [done, setDone] = useState<any>(null);
  const [chk, setChk] = useState(emptyCheck());
  const save = async () => {
    setErr(""); setDone(null);
    try {
      const r = await trimsApi<any>("/receive", send("POST", { ...f, qty: Number(f.qty), unitCost: f.unitCost === "" ? undefined : Number(f.unitCost) }));
      let check: any = null;
      if (hasCheck(chk)) {
        const item = trimItems.find((i) => i.id === f.itemId);
        check = await rootApi("/quality/receiving", send("POST", { kind: "trim", ref: r.grvNo, supplier: chk.supplier || (item && item.vendorName) || "Unknown supplier", dnQty: chk.dnQty === "" ? null : Number(chk.dnQty), countedQty: Number(f.qty), dnRef: f.dn, sampleSize: Number(chk.sampleSize) || 0, defects: Number(chk.defects) || 0, defectNote: chk.defectNote, orderId: chk.orderId || null, customer: chk.customer, receivedBy: chk.receivedBy, arrivedAt: chk.arrivedAt ? new Date(chk.arrivedAt).toISOString() : undefined }));
      }
      setDone({ ...r, check }); setF({ ...f, qty: "", lotNo: "", batchNo: "", dn: "", note: "" }); setChk(emptyCheck());
    } catch (e: any) { setErr(e.message); }
  };
  return (
    <div className="mx-auto max-w-3xl p-4 md:p-6">
      <PageHead title="Receive trims" sub="For trims without a purchase order. Each lot gets a label with a barcode." />
      <Notice>{err}</Notice>
      {done && <Notice kind="ok">{"Received on " + done.grvNo + ": " + done.lot.itemName + " " + done.lot.qty + " " + done.lot.uom + ", label " + done.lot.barcode + "."}</Notice>}
      {done && done.check && <Notice kind={done.check.result === "fail" ? "error" : "ok"}>{done.check.result === "fail" ? "The delivery failed its check. A non-conformance is open and the buyer has been called." : "Check saved" + (done.check.countMatches === false ? ", but the count does not match the delivery note." : ".")}</Notice>}
      {done && <div className="mb-3"><Btn kind="plain" onClick={() => printTrimLabels([done.lot])}>Print the label</Btn></div>}
      <Card>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <Field label="Item" className="md:col-span-3"><select aria-label="Item" className={inputCls} value={f.itemId} onChange={(e) => setF({ ...f, itemId: e.target.value })}><option value="">A new item (fill in below)</option>{trimItems.map((i) => <option key={i.id} value={i.id}>{i.code} · {i.name}{i.colour ? " · " + i.colour : ""}</option>)}</select></Field>
          {!f.itemId && <Field label="New item code"><input aria-label="New item code" className={inputCls} value={f.itemCode} onChange={(e) => setF({ ...f, itemCode: e.target.value })} /></Field>}
          {!f.itemId && <Field label="New item name" className="md:col-span-2"><input aria-label="New item name" className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>}
          <Field label="Quantity"><input aria-label="Quantity" type="number" min={0} className={inputCls} value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></Field>
          <Field label="Lot number"><input aria-label="Lot number" className={inputCls} value={f.lotNo} onChange={(e) => setF({ ...f, lotNo: e.target.value })} /></Field>
          <Field label="Batch number"><input className={inputCls} value={f.batchNo} onChange={(e) => setF({ ...f, batchNo: e.target.value })} /></Field>
          <Field label="Location (bin)"><input aria-label="Location" className={inputCls} value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} /></Field>
          <Field label="Unit cost"><input type="number" min={0} step="0.01" className={inputCls} value={f.unitCost} onChange={(e) => setF({ ...f, unitCost: e.target.value })} /></Field>
          <Field label="Delivery note"><input className={inputCls} value={f.dn} onChange={(e) => setF({ ...f, dn: e.target.value })} /></Field>
          <Field label="Note" className="md:col-span-3"><input className={inputCls} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        </div>
        <div className="mt-4 rounded border border-gray-200 bg-gray-50 p-3"><div className="mb-2 text-sm font-medium">Receiving check (optional, but it is how receiving is measured)</div><ReceivingCheckFields v={chk} set={(p) => setChk((c) => ({ ...c, ...p }))} showSupplier /></div>
        <div className="mt-3"><Btn onClick={save} disabled={!f.qty}>Receive</Btn></div>
      </Card>
      <p className="mt-3 text-sm text-gray-600">Received against a purchase order? Open it in <Link href="~/purchasing" className="text-primary underline">Purchasing</Link> and use Receive goods, so the order is updated.</p>
    </div>
  );
}
