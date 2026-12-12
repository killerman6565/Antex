import { useState } from "react";
import { JobLink } from "@/components/JobLink";
import { Link, useLocation } from "wouter";
import { trimsApi, omApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, Badge, inputCls, useLoad } from "@/components/erp";

// Requisitions for trims: asked for by a job, picked and issued by the store. New ones are made from the job's bill of materials.
const BADGE: Record<string, string> = { open: "pending", part: "part_received", picked: "received", closed: "closed" };
export default function Requisitions() {
  const [, go] = useLocation();
  const [status, setStatus] = useState("");
  const list = useLoad(() => trimsApi<any[]>("/requisitions" + (status ? "?status=" + status : "")), [status]);
  const jobs = useLoad(() => omApi<any[]>("/orders?scope=recent"));
  const [orderId, setOrderId] = useState(""); const [allow, setAllow] = useState("3"); const [to, setTo] = useState(""); const [err, setErr] = useState(""); const [warn, setWarn] = useState("");
  const make = async () => {
    setErr(""); setWarn("");
    try { const r = await trimsApi<any>("/requisitions", send("POST", { fromJob: true, orderId: Number(orderId), allowancePct: Number(allow), toLocation: to })); if (r.skipped && r.skipped.length) setWarn("Not set up as items, so left out: " + r.skipped.join(", ") + "."); go("/requisitions/" + r.id); } catch (e: any) { setErr(e.message); }
  };
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Requisitions and issue" sub="Trims asked for by a job and issued by the store." />
      <Notice>{err || list.err}</Notice><Notice kind="ok">{warn}</Notice>
      <Card title="New requisition from a job's bill of materials" className="mb-4">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Job"><select aria-label="Job" className={inputCls + " !w-72"} value={orderId} onChange={(e) => setOrderId(e.target.value)}><option value="">Choose</option>{(jobs.data || []).filter((o: any) => o.status !== "Dispatched" && o.status !== "Cancelled").map((o: any) => <option key={o.id} value={o.id}>{o.orderNo} · {o.client} · {o.styleName}</option>)}</select></Field>
          <Field label="Allowance %"><input aria-label="Allowance" type="number" min={0} className={inputCls + " !w-24"} value={allow} onChange={(e) => setAllow(e.target.value)} /></Field>
          <Field label="Deliver to"><input aria-label="Deliver to" className={inputCls + " !w-40"} placeholder="e.g. Line 2" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          <Btn onClick={make} disabled={!orderId}>Make requisition</Btn>
        </div>
      </Card>
      <div className="mb-3"><select aria-label="Status" className={inputCls + " !w-auto"} value={status} onChange={(e) => setStatus(e.target.value)}>{["", "open", "part", "picked", "closed"].map((s) => <option key={s} value={s}>{s || "Any status"}</option>)}</select></div>
      <Table head={["Requisition", "Job", "Customer", "Deliver to", "Lines", "Issued", "Status"]} empty="No requisitions.">
        {(list.data || []).map((r) => (
          <tr key={r.id} className="border-t border-gray-100" data-testid="req-row">
            <td className="p-2 font-medium"><Link href={"/requisitions/" + r.id} className="text-primary underline">{r.reqNo}</Link></td><td className="p-2"><JobLink id={r.orderId} no={r.orderNo} /></td><td className="p-2">{r.customer}</td><td className="p-2">{r.toLocation}</td>
            <td className="p-2 tabular-nums">{r.lineCount}</td><td className="p-2 tabular-nums">{r.issuedPct}%</td><td className="p-2"><Badge value={BADGE[r.status] || "pending"} /> <span className="text-xs text-gray-500">{r.status}</span></td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
