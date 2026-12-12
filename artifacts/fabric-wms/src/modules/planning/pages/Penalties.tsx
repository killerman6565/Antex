import { useState } from "react";
import { rootApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Btn, Table, inputCls, fmtMoney, useLoad } from "@/components/erp";
import { JobLink } from "@/components/JobLink";

// What customers charged for being late, next to the late reason recorded on the job, so the cost of each cause is known.
export default function Penalties() {
  const d = useLoad<any>(() => rootApi("/sop/penalties"), []); const jobs = useLoad<any[]>(() => rootApi("/om/orders?scope=recent"), []);
  const [f, setF] = useState({ orderId: "", amount: "", note: "" }); const [err, setErr] = useState("");
  const add = async () => { setErr(""); try { await rootApi("/sop/penalties", send("POST", { ...f, orderId: Number(f.orderId), amount: Number(f.amount), by: "" })); setF({ orderId: "", amount: "", note: "" }); d.reload(); } catch (e: any) { setErr(e.message); } };
  const x = d.data;
  return (
    <div className="p-4 md:p-6" data-testid="penalties-page">
      <PageHead title="Customer penalties" sub={x ? fmtMoney(x.total) + " charged. " + x.withoutReason + " have no late reason on the job." : ""} />
      <Notice>{d.err || err}</Notice>
      <div className="mb-4 grid gap-2 rounded border border-gray-200 bg-white p-3 md:grid-cols-4"><select className={inputCls} value={f.orderId} onChange={(e) => setF({ ...f, orderId: e.target.value })} aria-label="Job"><option value="">Job</option>{(jobs.data || []).map((o) => <option key={o.id} value={o.id}>{o.orderNo} {o.client}</option>)}</select><input className={inputCls} type="number" placeholder="Amount charged" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} aria-label="Amount" /><input className={inputCls} placeholder="Note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /><Btn disabled={!f.orderId || !f.amount} onClick={add} data-testid="penalty-add">Record</Btn></div>
      {x && <div className="mb-4 grid gap-4 lg:grid-cols-2"><div><h3 className="mb-1 text-sm font-semibold">Cost by late reason</h3><Table head={["Late reason", "Charged"]} empty="None.">{x.byReason.map((r: any) => <tr key={r.reason} className="border-t border-gray-100"><td className="p-2">{r.reason}</td><td className="p-2 tabular-nums">{fmtMoney(r.amount)}</td></tr>)}</Table></div><div><h3 className="mb-1 text-sm font-semibold">By customer</h3><Table head={["Customer", "Charged"]} empty="None.">{x.byCustomer.map((r: any) => <tr key={r.customer} className="border-t border-gray-100"><td className="p-2">{r.customer}</td><td className="p-2 tabular-nums">{fmtMoney(r.amount)}</td></tr>)}</Table></div></div>}
      <Table head={["Date", "Job", "Customer", "Charged", "Late reason on the job", "Note"]} empty="No penalties recorded.">{(x ? x.rows : []).map((p: any) => <tr key={p.id} className="border-t border-gray-100" data-testid="penalty-row"><td className="p-2 text-xs">{String(p.date).slice(0, 10)}</td><td className="p-2"><JobLink id={p.orderId} no={p.orderNo} /></td><td className="p-2">{p.customer}</td><td className="p-2 tabular-nums">{fmtMoney(p.amount)}</td><td className={"p-2 text-xs " + (p.reconciled ? "" : "text-red-700")}>{p.lateReason || "None recorded"}</td><td className="p-2 text-xs">{p.note}</td></tr>)}</Table>
    </div>
  );
}
