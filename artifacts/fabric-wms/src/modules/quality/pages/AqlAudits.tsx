import { useEffect, useState } from "react";
import { JobLink } from "@/components/JobLink";
import { qualityApi, omApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, inputCls, useLoad, fmtDate } from "@/components/erp";
import { printAqlSheet } from "@/lib/qualityForms";

// AQL audits: the lot size gives the sample size and the numbers of defects allowed. A failed audit holds the job from shipping until a later audit passes.
export default function AqlAudits() {
  const jobs = useLoad(() => omApi<any[]>("/orders?scope=recent"));
  const list = useLoad(() => qualityApi<any[]>("/aql"));
  const [f, setF] = useState({ orderId: "", lotSize: "", aqlMajor: "2.5", aqlMinor: "4", critical: "0", major: "0", minor: "0", notes: "" });
  const [plan, setPlan] = useState<any>(null); const [err, setErr] = useState(""); const [res, setRes] = useState<any>(null);
  useEffect(() => { const n = Number(f.lotSize); if (!Number.isInteger(n) || n < 1) { setPlan(null); return; } qualityApi<any>("/aql/plan?lot=" + n + "&major=" + f.aqlMajor + "&minor=" + f.aqlMinor).then(setPlan).catch(() => setPlan(null)); }, [f.lotSize, f.aqlMajor, f.aqlMinor]);
  const save = async () => {
    setErr(""); setRes(null);
    try { const r = await qualityApi<any>("/aql", send("POST", { orderId: Number(f.orderId), lotSize: Number(f.lotSize), aqlMajor: Number(f.aqlMajor), aqlMinor: Number(f.aqlMinor), critical: Number(f.critical), major: Number(f.major), minor: Number(f.minor), notes: f.notes })); setRes(r); list.reload(); } catch (e: any) { setErr(e.message); }
  };
  const live = plan ? (Number(f.critical) === 0 && Number(f.major) <= plan.acMajor && Number(f.minor) <= plan.acMinor ? "pass" : "fail") : null;
  return (
    <div className="p-4 md:p-6">
      <PageHead title="AQL audits" sub="Sample from the lot, count the defects, and the numbers decide." />
      <Notice>{err || list.err}</Notice>
      {res && <Notice kind={res.result === "pass" ? "ok" : "error"}>{res.auditNo + ": " + res.result.toUpperCase() + (res.blocksShipment ? ". This job is held from shipping until it is audited again and passes." : ".")}</Notice>}
      <Card title="New audit" className="mb-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="Job" className="md:col-span-2"><select aria-label="Job" className={inputCls} value={f.orderId} onChange={(e) => setF({ ...f, orderId: e.target.value })}><option value="">Choose</option>{(jobs.data || []).map((o: any) => <option key={o.id} value={o.id}>{o.orderNo} · {o.client} · {o.styleName}</option>)}</select></Field>
          <Field label="Lot size"><input aria-label="Lot size" type="number" min={1} className={inputCls} value={f.lotSize} onChange={(e) => setF({ ...f, lotSize: e.target.value })} /></Field>
          <div className="flex items-end text-sm" data-testid="aql-plan">{plan ? <span>Sample <b>{plan.sample}</b> (code {plan.code}). Allowed: major {plan.acMajor}, minor {plan.acMinor}, critical 0.</span> : <span className="text-gray-500">Enter the lot size.</span>}</div>
          <Field label="Major AQL"><select aria-label="Major AQL" className={inputCls} value={f.aqlMajor} onChange={(e) => setF({ ...f, aqlMajor: e.target.value })}><option>2.5</option><option>4</option></select></Field>
          <Field label="Minor AQL"><select aria-label="Minor AQL" className={inputCls} value={f.aqlMinor} onChange={(e) => setF({ ...f, aqlMinor: e.target.value })}><option>2.5</option><option>4</option></select></Field>
          <Field label="Critical found"><input aria-label="Critical" type="number" min={0} className={inputCls} value={f.critical} onChange={(e) => setF({ ...f, critical: e.target.value })} /></Field>
          <Field label="Major found"><input aria-label="Major" type="number" min={0} className={inputCls} value={f.major} onChange={(e) => setF({ ...f, major: e.target.value })} /></Field>
          <Field label="Minor found"><input aria-label="Minor" type="number" min={0} className={inputCls} value={f.minor} onChange={(e) => setF({ ...f, minor: e.target.value })} /></Field>
          <Field label="Notes" className="md:col-span-2"><input aria-label="Notes" className={inputCls} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
          <div className="flex items-end text-sm font-semibold" data-testid="aql-live">{live && <span className={live === "pass" ? "text-green-700" : "text-red-700"}>{live === "pass" ? "Would pass" : "Would fail"}</span>}</div>
        </div>
        <div className="mt-3 flex gap-2"><Btn onClick={save} disabled={!f.orderId || !plan}>Record the audit</Btn>{plan && <Btn kind="plain" onClick={() => { const o = (jobs.data || []).find((x: any) => String(x.id) === f.orderId); printAqlSheet({ orderNo: o ? o.orderNo : "", customer: o ? o.client : "", style: o ? o.styleName : "" }, plan); }}>Print the audit sheet</Btn>}</div>
      </Card>
      <Table head={["Audit", "Job", "Customer", "Style", "Lot", "Sample", "Critical", "Major (allowed)", "Minor (allowed)", "Result", "By", "Date"]} empty="No audits yet.">
        {(list.data || []).map((a) => (
          <tr key={a.id} className="border-t border-gray-100" data-testid="aql-row"><td className="p-2 font-medium">{a.auditNo}</td><td className="p-2"><JobLink id={a.orderId} no={a.orderNo} /></td><td className="p-2">{a.customer}</td><td className="p-2">{a.style}</td><td className="p-2 tabular-nums">{a.lotSize}</td><td className="p-2 tabular-nums">{a.sampleSize}</td><td className="p-2 tabular-nums">{a.critical}</td><td className="p-2 tabular-nums">{a.major} ({a.acMajor})</td><td className="p-2 tabular-nums">{a.minor} ({a.acMinor})</td>
            <td className={"p-2 font-semibold " + (a.result === "pass" ? "text-green-700" : "text-red-700")}>{a.result}</td><td className="p-2">{a.inspector}</td><td className="p-2 tabular-nums">{fmtDate(String(a.at).slice(0, 10))}</td></tr>
        ))}
      </Table>
    </div>
  );
}
