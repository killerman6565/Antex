import { useState } from "react";
import { qualityApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Btn, Table, Badge, Card, useLoad } from "@/components/erp";
import { ReceivingCheckFields, emptyCheck } from "@/components/ReceivingCheck";

// Receiving checks, trims and fabric: the count against the delivery note, a quick inspection, who the delivery is for, and the time to book it in. Measured by supplier and by receiver.
const dt = (s: string | null) => (s ? String(s).slice(0, 16).replace("T", " ") : "");
export default function Receiving() {
  const list = useLoad<any[]>(() => qualityApi("/receiving"), []); const sum = useLoad<any>(() => qualityApi("/receiving/summary"), []);
  const [kind, setKind] = useState("trim"); const [c, setC] = useState(emptyCheck()); const [counted, setCounted] = useState(""); const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const save = async () => {
    setErr(""); setOk("");
    try { const r = await qualityApi<any>("/receiving", send("POST", { kind, supplier: c.supplier, dnQty: c.dnQty === "" ? null : Number(c.dnQty), countedQty: counted === "" ? null : Number(counted), sampleSize: Number(c.sampleSize) || 0, defects: Number(c.defects) || 0, defectNote: c.defectNote, orderId: c.orderId || null, customer: c.customer, receivedBy: c.receivedBy, arrivedAt: c.arrivedAt ? new Date(c.arrivedAt).toISOString() : undefined })); setOk(r.result === "fail" ? "Saved: the delivery FAILED. A non-conformance is open and the buyer has been called." : "Saved" + (r.countMatches === false ? ", but the count does not match the delivery note." : ".")); setC(emptyCheck()); setCounted(""); list.reload(); sum.reload(); } catch (e: any) { setErr(e.message); }
  };
  const s = sum.data;
  return (
    <div className="p-4 md:p-6" data-testid="receiving-page">
      <PageHead title="Receiving checks" sub="How well deliveries are received: the count against the delivery note, the quick inspection, and how long it takes to book them in." />
      <Notice>{list.err || err}</Notice>{ok && <Notice kind="ok">{ok}</Notice>}
      <Card title="Record a check" className="mb-4">
        <div className="mb-2 flex gap-2 text-sm"><label><input type="radio" checked={kind === "trim"} onChange={() => setKind("trim")} /> Trims</label><label><input type="radio" checked={kind === "fabric"} onChange={() => setKind("fabric")} /> Fabric</label></div>
        <ReceivingCheckFields v={c} set={(p) => setC((x) => ({ ...x, ...p }))} showSupplier />
        <div className="mt-2 flex items-end gap-2"><label className="text-xs text-gray-600">Quantity counted<input className="mt-0.5 block h-8 w-28 rounded border border-gray-300 px-2 text-sm" type="number" value={counted} onChange={(e) => setCounted(e.target.value)} aria-label="Counted" /></label><Btn onClick={save} disabled={!c.supplier} data-testid="receiving-save">Save the check</Btn></div>
      </Card>
      {s && <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <div><h3 className="mb-1 text-sm font-semibold">By supplier (last {s.days} days)</h3><Table head={["Supplier", "Deliveries", "Count right", "Failed checks", "Minutes to book in"]} empty="No checks yet.">{s.bySupplier.map((x: any) => <tr key={x.who} className="border-t border-gray-100" data-testid="supplier-sum"><td className="p-2">{x.who}</td><td className="p-2 tabular-nums">{x.deliveries}</td><td className="p-2 tabular-nums">{x.accuracyPct === null ? "" : x.accuracyPct + "%"}</td><td className={"p-2 tabular-nums " + (x.failed ? "text-red-700" : "")}>{x.failed} of {x.inspected}</td><td className="p-2 tabular-nums">{x.minutesToBook ?? ""}</td></tr>)}</Table></div>
        <div><h3 className="mb-1 text-sm font-semibold">By receiver</h3><Table head={["Received by", "Deliveries", "Count right", "Failed checks", "Minutes to book in"]} empty="No checks yet.">{s.byReceiver.map((x: any) => <tr key={x.who} className="border-t border-gray-100"><td className="p-2">{x.who || "Not recorded"}</td><td className="p-2 tabular-nums">{x.deliveries}</td><td className="p-2 tabular-nums">{x.accuracyPct === null ? "" : x.accuracyPct + "%"}</td><td className="p-2 tabular-nums">{x.failed} of {x.inspected}</td><td className="p-2 tabular-nums">{x.minutesToBook ?? ""}</td></tr>)}</Table></div>
      </div>}
      <h3 className="mb-1 text-sm font-semibold">Recent checks</h3>
      <Table head={["Arrived", "Supplier", "Kind", "Delivery note", "Counted", "Sample", "Result", "For", "Received by"]} empty="No checks yet.">
        {(list.data || []).map((x) => <tr key={x.id} className="border-t border-gray-100" data-testid="receiving-row"><td className="p-2 text-xs">{dt(x.arrivedAt)}</td><td className="p-2">{x.vendor}</td><td className="p-2 text-xs">{x.kind}</td><td className="p-2 tabular-nums">{x.dnQty ?? ""}</td><td className={"p-2 tabular-nums " + (x.dnQty !== null && x.countedQty !== null && Math.abs(x.countedQty - x.dnQty) > Math.max(0.01 * x.dnQty, 0.5) ? "font-medium text-red-700" : "")}>{x.countedQty ?? ""}</td><td className="p-2 text-xs">{x.sampleSize ? x.defects + " of " + x.sampleSize : ""}</td><td className="p-2">{x.result ? <Badge value={x.result === "pass" ? "approved" : "rejected"} /> : ""}</td><td className="p-2 text-xs">{x.orderNo || x.customer}</td><td className="p-2 text-xs">{x.receivedBy}</td></tr>)}
      </Table>
    </div>
  );
}
