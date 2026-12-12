import { useState } from "react";
import { Link } from "wouter";
import { fgApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, Badge, inputCls, useLoad } from "@/components/erp";

// Shipments: choose closed cartons for one customer, add the carrier details, plan the shipment. Shipping itself (signature, stock off the ledger) is on the shipment page.
export default function Shipments() {
  const list = useLoad(() => fgApi<any[]>("/shipments"));
  const ready = useLoad(() => fgApi<any[]>("/cartons-ready"));
  const [sel, setSel] = useState<number[]>([]); const [f, setF] = useState({ carrier: "", vehicleReg: "", driver: "", dcBookingRef: "" });
  const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const toggle = (id: number) => setSel(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]);
  const make = async () => { setErr(""); setOk(""); try { const s = await fgApi<any>("/shipments", send("POST", { cartonIds: sel, ...f })); setOk(s.shipNo + " planned with " + s.cartons.length + " cartons."); setSel([]); list.reload(); ready.reload(); } catch (e: any) { setErr(e.message); } };
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Shipments" sub="Group closed cartons for one customer onto a truck, then sign them out." />
      <Notice>{err || list.err}</Notice><Notice kind="ok">{ok}</Notice>
      <Card title="Cartons ready to ship" className="mb-4">
        <Table head={["", "Carton", "Order", "Customer", "Units", "Kg"]} empty="No closed cartons are waiting.">
          {(ready.data || []).map((c) => <tr key={c.id} className="border-t border-gray-100" data-testid="ready-carton"><td className="p-2"><input type="checkbox" aria-label={"Select " + c.cartonNo} checked={sel.includes(c.id)} onChange={() => toggle(c.id)} /></td><td className="p-2 font-medium">{c.cartonNo}</td><td className="p-2">{c.soNo}</td><td className="p-2">{c.customer}</td><td className="p-2 tabular-nums">{c.units}</td><td className="p-2">{c.weightKg ?? ""}</td></tr>)}
        </Table>
        {sel.length > 0 && <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-5">
          <Field label="Carrier"><input aria-label="Carrier" className={inputCls} value={f.carrier} onChange={(e) => setF({ ...f, carrier: e.target.value })} /></Field>
          <Field label="Vehicle"><input aria-label="Vehicle" className={inputCls} value={f.vehicleReg} onChange={(e) => setF({ ...f, vehicleReg: e.target.value })} /></Field>
          <Field label="Driver"><input aria-label="Driver" className={inputCls} value={f.driver} onChange={(e) => setF({ ...f, driver: e.target.value })} /></Field>
          <Field label="DC booking ref"><input aria-label="DC booking" className={inputCls} value={f.dcBookingRef} onChange={(e) => setF({ ...f, dcBookingRef: e.target.value })} /></Field>
          <div className="flex items-end"><Btn onClick={make}>Plan the shipment ({sel.length})</Btn></div>
        </div>}
      </Card>
      <Table head={["Shipment", "Customer", "Carrier", "Vehicle", "DC booking", "Cartons", "Units", "Status", "Shipped"]} empty="No shipments yet.">
        {(list.data || []).map((s) => <tr key={s.id} className="border-t border-gray-100" data-testid="shipment-row"><td className="p-2 font-medium"><Link href={"/shipments/" + s.id} className="text-primary underline">{s.shipNo}</Link></td><td className="p-2">{s.customerName}</td><td className="p-2">{s.carrier}</td><td className="p-2">{s.vehicleReg}</td><td className="p-2">{s.dcBookingRef}</td><td className="p-2 tabular-nums">{s.cartons}</td><td className="p-2 tabular-nums">{s.units}</td><td className="p-2"><Badge value={s.status === "delivered" ? "delivered" : s.status === "shipped" ? "shipped" : "planned"} /></td><td className="p-2 text-xs">{s.shippedAt ? String(s.shippedAt).slice(0, 16).replace("T", " ") : ""}</td></tr>)}
      </Table>
    </div>
  );
}
