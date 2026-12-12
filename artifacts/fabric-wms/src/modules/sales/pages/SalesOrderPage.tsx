import { useState } from "react";
import { Link } from "wouter";
import { salesApi, fgApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Badge, useLoad, fmtMoney, fmtDate } from "@/components/erp";
import { printSalesOrder } from "@/lib/fgForms";

// One sales order: the lines with available-to-sell, allocate and release, make a pick, and the picks and shipments that have followed.
export default function SalesOrderPage({ id }: { id: string }) {
  const so = useLoad(() => salesApi<any>("/sales-orders/" + id), [id]);
  const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const run = async (fn: () => Promise<any>, msg: string) => { setErr(""); setOk(""); try { await fn(); setOk(msg); so.reload(); } catch (e: any) { setErr(e.message); } };
  const o = so.data;
  if (!o) return <div className="p-6 text-sm">{so.err || "Loading..."}</div>;
  const closed = ["cancelled", "closed", "shipped", "invoiced"].includes(o.status);
  const allocated = o.lines.reduce((a: number, l: any) => a + l.qtyAllocated, 0), ordered = o.lines.reduce((a: number, l: any) => a + l.qtyOrdered, 0);
  const release = (l: any) => run(() => salesApi("/sales-orders/" + id + "/unallocate", send("POST", { lineId: l.id, qty: l.qtyAllocated - l.qtyPicked })), "Released.");
  return (
    <div className="p-4 md:p-6">
      <PageHead title={o.soNo + " · " + o.customerName} sub={"PO " + (o.customerPo || "none") + " · required " + (fmtDate(o.requiredBy) || "no date") + (o.jobNo ? " · job " + o.jobNo : "")}>
        <Badge value={o.status} /><Btn kind="plain" onClick={() => printSalesOrder(o)}>Print</Btn>
        {!closed && <Btn onClick={() => run(() => salesApi("/sales-orders/" + id + "/allocate", send("POST", { auto: true })), "Allocated what is available.")}>Allocate what is available</Btn>}
        {!closed && <Btn kind="danger" onClick={() => run(() => salesApi("/sales-orders/" + id + "/cancel", send("POST", {})), "Cancelled.")}>Cancel the order</Btn>}
        <Link href="/orders" className="text-sm text-primary underline">All orders</Link>
      </PageHead>
      <Notice>{err || so.err}</Notice><Notice kind="ok">{ok}</Notice>
      <Table head={["SKU", "Style", "Colour", "Size", "Ordered", "Free to sell", "Allocated", "Picked", "Shipped", "Price", "Total", ""]}>
        {o.lines.map((l: any) => <tr key={l.id} className="border-t border-gray-100" data-testid="so-line"><td className="p-2 text-xs font-medium">{l.skuCode}</td><td className="p-2">{l.style}</td><td className="p-2">{l.colour}</td><td className="p-2">{l.size}</td><td className="p-2 tabular-nums">{l.qtyOrdered}</td><td className="p-2 tabular-nums">{l.ats}</td><td className="p-2 tabular-nums">{l.qtyAllocated}</td><td className="p-2 tabular-nums">{l.qtyPicked}</td><td className="p-2 tabular-nums">{l.qtyShipped}</td><td className="p-2 tabular-nums">{fmtMoney(l.unitPrice)}</td><td className="p-2 tabular-nums">{fmtMoney(l.lineTotal)}</td><td className="p-2 text-xs">{!closed && l.qtyAllocated > l.qtyPicked && <button className="text-primary underline" onClick={() => release(l)}>Release</button>}</td></tr>)}
      </Table>
      <div className="mt-2 text-right text-sm tabular-nums">Goods {fmtMoney(o.goods)} · VAT {fmtMoney(o.vat)} · <b>Total {fmtMoney(o.total)}</b></div>
      {!closed && allocated > 0 && <div className="mt-3"><Btn onClick={() => run(async () => { const p = await fgApi<any>("/picks", send("POST", { salesOrderId: Number(id) })); window.location.assign("/fg/picks/" + p.id); }, "")}>Make a pick for what is allocated ({allocated} of {ordered})</Btn></div>}
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <Card title="Picks">{o.picks.length === 0 ? <div className="text-sm text-gray-500">None yet.</div> : o.picks.map((p: any) => <div key={p.id} className="flex justify-between py-0.5 text-sm"><a className="text-primary underline" href={"/fg/picks/" + p.id}>{p.pickNo}</a><Badge value={p.status} /></div>)}</Card>
        <Card title="Shipments">{o.shipments.length === 0 ? <div className="text-sm text-gray-500">None yet.</div> : o.shipments.map((s: any) => <div key={s.id} className="flex justify-between py-0.5 text-sm"><a className="text-primary underline" href={"/fg/shipments/" + s.id}>{s.shipNo}</a><Badge value={s.status === "delivered" ? "delivered" : s.status === "shipped" ? "shipped" : "planned"} /></div>)}</Card>
      </div>
    </div>
  );
}
