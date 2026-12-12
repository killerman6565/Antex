import { useState } from "react";
import { JobLink } from "@/components/JobLink";
import { useLocation } from "wouter";
import { purchasingApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, inputCls, useLoad, fmtDate, fmtMoney } from "@/components/erp";
import { printRequirements } from "@/lib/purchasingForms";

// What each job needs bought: the style's bill of materials x the units, against stock and what is already on order.
export default function Requirements() {
  const [, go] = useLocation();
  const [orderId, setOrderId] = useState<string>(new URLSearchParams(window.location.search).get("order") || "");
  const jobs = useLoad(() => purchasingApi<any>("/requirements"));
  const one = useLoad(() => (orderId ? purchasingApi<any>("/requirements?orderId=" + orderId) : Promise.resolve(null)), [orderId]);
  const vendors = useLoad(() => purchasingApi<any[]>("/vendors"));
  const [pick, setPick] = useState<Record<string, { on: boolean; qty: string; price: string }>>({});
  const [vendorId, setVendorId] = useState(""); const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const r = one.data;
  const sel = (key: string) => pick[key] || { on: false, qty: "", price: "" };
  const raise = async (kind: "fabric" | "trim") => {
    setErr(""); setOk("");
    try {
      const lines = r.lines.filter((l: any) => (l.kind === kind) === true && sel(l.key).on).map((l: any) => ({ key: l.key, qty: Number(sel(l.key).qty || l.short), unitPrice: sel(l.key).price === "" ? l.stdCost ?? 0 : Number(sel(l.key).price) }));
      const po = await purchasingApi<any>("/requirements/raise-po", send("POST", { orderId: Number(orderId), vendorId, lines }));
      setOk("Raised " + po.poNo + ". Open it to approve and issue."); setPick({}); one.reload(); jobs.reload();
      setTimeout(() => go("/pos/" + po.id), 800);
    } catch (e: any) { setErr(e.message); }
  };
  const fabricVendors = (vendors.data || []).filter((v) => ["fabric", "trim"].includes(v.kind));
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Requirements" sub="Materials each job needs, what is on hand and on order, and what is short.">
        {r && <Btn kind="plain" onClick={() => printRequirements(r)}>Print sheet</Btn>}
      </PageHead>
      <Notice>{err || jobs.err || one.err}</Notice><Notice kind="ok">{ok}</Notice>
      {!orderId && (
        <Table head={["Job", "Customer", "Style", "Delivery", "BOM lines", "Short lines", "Short value (at standard cost)"]} empty="No open job has a bill of materials yet.">
          {((jobs.data && jobs.data.jobs) || []).map((j: any) => (
            <tr key={j.orderId} className="cursor-pointer border-t border-gray-100 hover:bg-gray-50" onClick={() => setOrderId(String(j.orderId))}>
              <td className="p-2 font-medium text-primary underline">{j.orderNo}</td><td className="p-2">{j.customer}</td><td className="p-2">{j.style}</td><td className="p-2 tabular-nums">{fmtDate(j.delivery)}</td>
              <td className="p-2 tabular-nums">{j.lines}</td><td className={"p-2 tabular-nums " + (j.shortLines ? "font-semibold text-red-700" : "")}>{j.shortLines}</td><td className="p-2 tabular-nums">{fmtMoney(j.shortValue)}</td>
            </tr>
          ))}
        </Table>
      )}
      {orderId && r && (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
            <button className="text-primary underline" onClick={() => { setOrderId(""); setPick({}); }}>All jobs</button>
            <span className="font-semibold"><JobLink id={r.job.orderId} no={r.job.orderNo} /></span><span>{r.job.customer}</span><span className="text-gray-500">{r.job.style}</span><span className="text-gray-500">Delivery {fmtDate(r.job.delivery)}</span>
          </div>
          <Table head={["", "Kind", "Material", "Unit", "Required", "On hand", "On order", "Short", "Order qty", "Price"]} empty="This job's style has no bill of materials.">
            {r.lines.map((l: any) => (
              <tr key={l.key} className="border-t border-gray-100" data-testid="req-line">
                <td className="p-2"><input type="checkbox" aria-label={"Choose " + l.description} checked={sel(l.key).on} onChange={(e) => setPick({ ...pick, [l.key]: { ...sel(l.key), on: e.target.checked } })} /></td>
                <td className="p-2">{l.kind}</td><td className="p-2">{l.description}{l.colour && l.colour !== l.description ? " · " + l.colour : ""}{!l.itemKnown && <span className="ml-1 text-xs text-gray-500">(no item yet)</span>}</td><td className="p-2">{l.uom}</td>
                <td className="p-2 tabular-nums">{l.required.toLocaleString("en-ZA")}</td><td className="p-2 tabular-nums">{l.onHand.toLocaleString("en-ZA")}</td><td className="p-2 tabular-nums">{l.onOrder.toLocaleString("en-ZA")}</td>
                <td className={"p-2 tabular-nums " + (l.short > 0 ? "font-semibold text-red-700" : "text-green-700")}>{l.short.toLocaleString("en-ZA")}</td>
                <td className="p-2"><input aria-label={"Quantity " + l.description} type="number" min={0} className={inputCls + " !w-24"} placeholder={String(Math.ceil(l.short))} value={sel(l.key).qty} onChange={(e) => setPick({ ...pick, [l.key]: { ...sel(l.key), qty: e.target.value } })} /></td>
                <td className="p-2"><input aria-label={"Price " + l.description} type="number" min={0} step="0.01" className={inputCls + " !w-24"} placeholder={l.stdCost !== null ? String(l.stdCost) : ""} value={sel(l.key).price} onChange={(e) => setPick({ ...pick, [l.key]: { ...sel(l.key), price: e.target.value } })} /></td>
              </tr>
            ))}
          </Table>
          <Card title="Raise a purchase order from the ticked lines" className="mt-4">
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Vendor"><select aria-label="Vendor" className={inputCls + " !w-64"} value={vendorId} onChange={(e) => setVendorId(e.target.value)}><option value="">Choose</option>{fabricVendors.map((v) => <option key={v.id} value={v.id}>{v.name} ({v.kind})</option>)}</select></Field>
              <Btn onClick={() => raise("fabric")} disabled={!vendorId || !r.lines.some((l: any) => l.kind === "fabric" && sel(l.key).on)}>Raise fabric PO</Btn>
              <Btn onClick={() => raise("trim")} disabled={!vendorId || !r.lines.some((l: any) => l.kind !== "fabric" && sel(l.key).on)}>Raise trims PO</Btn>
            </div>
            <p className="mt-2 text-xs text-gray-500">Fabric and trims go on separate orders. The quantity defaults to what is short; the price to the standard cost.</p>
          </Card>
          {r.purchaseOrders.length > 0 && (
            <div className="mt-4"><h2 className="mb-1 text-sm font-semibold">Orders already raised for this job</h2>
              <Table head={["PO", "Item", "Ordered", "Received", "Due", "Status"]}>{r.purchaseOrders.map((p: any, i: number) => <tr key={i} className="border-t border-gray-100"><td className="p-2">{p.po_no}</td><td className="p-2">{p.description}</td><td className="p-2 tabular-nums">{p.qty_ordered}</td><td className="p-2 tabular-nums">{p.qty_received}</td><td className="p-2 tabular-nums">{fmtDate(p.due)}</td><td className="p-2">{String(p.status).replace("_", " ")}</td></tr>)}</Table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
