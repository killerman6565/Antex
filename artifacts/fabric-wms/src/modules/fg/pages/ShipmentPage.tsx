import { useState } from "react";
import { Link } from "wouter";
import { fgApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, Badge, inputCls, useLoad } from "@/components/erp";
import { printPackingList, printDeliveryNote } from "@/lib/fgForms";

// One shipment. Shipping needs the person releasing the goods to sign, and is refused while any job on it has a failed AQL audit. Delivery is closed with a POD reference.
export default function ShipmentPage({ id }: { id: string }) {
  const sh = useLoad(() => fgApi<any>("/shipments/" + id), [id]);
  const [sig, setSig] = useState({ signedBy: "", signature: "" }); const [pod, setPod] = useState(""); const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const run = async (fn: () => Promise<any>, msg: string) => { setErr(""); setOk(""); try { await fn(); setOk(msg); sh.reload(); } catch (e: any) { setErr(e.message); } };
  const s = sh.data;
  if (!s) return <div className="p-6 text-sm">{sh.err || "Loading..."}</div>;
  return (
    <div className="p-4 md:p-6">
      <PageHead title={s.shipNo + " · " + s.customerName} sub={s.units + " units in " + s.cartons.length + " cartons, " + s.weightKg + " kg"}>
        <Badge value={s.status === "delivered" ? "delivered" : s.status === "shipped" ? "shipped" : "planned"} />
        <Btn kind="plain" onClick={() => printPackingList(s)}>Packing list</Btn><Btn kind="plain" onClick={() => printDeliveryNote(s)}>Delivery note</Btn><Link href="/shipments" className="text-sm text-primary underline">All shipments</Link>
      </PageHead>
      <Notice>{err || sh.err}</Notice><Notice kind="ok">{ok}</Notice>
      <div className="mb-4 grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
        <div><div className="text-xs  text-gray-500">Carrier</div>{s.carrier || "-"}</div><div><div className="text-xs  text-gray-500">Vehicle / driver</div>{s.vehicleReg || "-"} {s.driver}</div>
        <div><div className="text-xs  text-gray-500">DC booking</div>{s.dcBookingRef || "-"}</div><div><div className="text-xs  text-gray-500">Signed out by</div>{s.signedBy || "-"}</div>
      </div>
      {s.status === "planned" && <Card title="Ship it" className="mb-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="Released by (name)"><input aria-label="Released by" className={inputCls} value={sig.signedBy} onChange={(e) => setSig({ ...sig, signedBy: e.target.value })} /></Field>
          <Field label="Signature (type your name)"><input aria-label="Signature" className={inputCls} value={sig.signature} onChange={(e) => setSig({ ...sig, signature: e.target.value })} /></Field>
          <div className="flex items-end gap-2"><Btn onClick={() => run(() => fgApi("/shipments/" + id + "/ship", send("POST", sig)), "Shipped. Stock is off the ledger and the orders are updated.")} disabled={!sig.signedBy || !sig.signature}>Ship</Btn><Btn kind="danger" onClick={() => run(async () => { await fgApi("/shipments/" + id, send("DELETE")); window.history.back(); }, "Cancelled.")}>Cancel the shipment</Btn></div>
        </div>
      </Card>}
      {s.status === "shipped" && <Card title="Proof of delivery" className="mb-4"><div className="flex items-end gap-3"><Field label="POD reference" className="w-64"><input aria-label="POD reference" className={inputCls} value={pod} onChange={(e) => setPod(e.target.value)} /></Field><Btn onClick={() => run(() => fgApi("/shipments/" + id + "/deliver", send("POST", { podRef: pod })), "Marked delivered.")} disabled={!pod}>Mark delivered</Btn></div></Card>}
      {s.status === "delivered" && <div className="mb-4 text-sm">Delivered. Proof of delivery: <b>{s.podRef}</b></div>}
      <h2 className="mb-1 text-sm font-semibold">Cartons</h2>
      <Table head={["Carton", "Order", "Units", "Kg", "Size"]}>{s.cartons.map((c: any) => <tr key={c.id} className="border-t border-gray-100"><td className="p-2 font-medium">{c.cartonNo}</td><td className="p-2">{c.soNo}</td><td className="p-2 tabular-nums">{c.units}</td><td className="p-2">{c.weightKg ?? ""}</td><td className="p-2">{c.dims}</td></tr>)}</Table>
      <h2 className="mb-1 mt-4 text-sm font-semibold">Contents</h2>
      <Table head={["Order", "PO", "SKU", "Style", "Colour", "Size", "Qty"]}>{s.lines.map((l: any, i: number) => <tr key={i} className="border-t border-gray-100"><td className="p-2">{l.soNo}</td><td className="p-2">{l.customerPo}</td><td className="p-2 text-xs">{l.skuCode}</td><td className="p-2">{l.style}</td><td className="p-2">{l.colour}</td><td className="p-2">{l.size}</td><td className="p-2 tabular-nums">{l.qty}</td></tr>)}</Table>
    </div>
  );
}
