import { useState, Fragment } from "react";
import { maintenanceApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, Badge, inputCls, useLoad } from "@/components/erp";
import { printBreakdownReport } from "@/lib/maintenanceForms";

// Breakdowns. The operator reports one from the line tablet (large buttons, a machine and what is wrong); the mechanic closes it with what was done and signs.
// The minutes go into the line's lost time as "Machine breakdown".
export default function Breakdowns() {
  const params = new URLSearchParams(window.location.search);
  const lk = useLoad(() => maintenanceApi<any>("/lookups"));
  const [lineId, setLineId] = useState(params.get("line") || "");
  const machines = useLoad(() => maintenanceApi<any[]>("/machines?status=in_service" + (lineId ? "&lineId=" + encodeURIComponent(lineId) : "")), [lineId]);
  const list = useLoad(() => maintenanceApi<any[]>("/breakdowns"));
  const [f, setF] = useState({ machineId: "", reasonId: "", operator: "", operatorsAffected: "1", comment: "", reportedAt: "" });
  const [err, setErr] = useState(""); const [ok, setOk] = useState(""); const [closing, setClosing] = useState<number | null>(null); const [c, setC] = useState({ mechanic: "", comment: "", signature: "", fixedAt: "" });
  const report = async () => {
    setErr(""); setOk("");
    try { const r = await maintenanceApi<any>("/breakdowns", send("POST", { ...f, operatorsAffected: Number(f.operatorsAffected), reportedAt: f.reportedAt ? new Date(f.reportedAt).toISOString() : undefined })); setOk(r.brNo + " reported. The mechanic has been told: the line's lost time is counting."); setF({ ...f, machineId: "", comment: "", reportedAt: "" }); list.reload(); machines.reload(); } catch (e: any) { setErr(e.message); }
  };
  const close = async (id: number) => {
    setErr(""); setOk("");
    try { const r = await maintenanceApi<any>("/breakdowns/" + id + "/close", send("POST", { ...c, fixedAt: c.fixedAt ? new Date(c.fixedAt).toISOString() : undefined })); setOk("Closed. " + r.minutesDown + " minutes down, added to the line's lost time."); setClosing(null); setC({ mechanic: "", comment: "", signature: "", fixedAt: "" }); list.reload(); } catch (e: any) { setErr(e.message); }
  };
  const L = lk.data ? lk.data.lines : [];
  const open = (list.data || []).filter((b) => b.status === "open"), done = (list.data || []).filter((b) => b.status !== "open");
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Breakdowns" sub="Report a machine down; the mechanic closes it with what was done."><Btn kind="plain" onClick={() => printBreakdownReport()}>Print a blank report sheet</Btn></PageHead>
      <Notice>{err || list.err}</Notice><Notice kind="ok">{ok}</Notice>
      <Card title="Report a breakdown" className="mb-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Field label="Line"><select aria-label="Line" className={inputCls} value={lineId} onChange={(e) => { setLineId(e.target.value); setF({ ...f, machineId: "" }); }}><option value="">All lines</option>{L.map((l: any) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>
          <Field label="Machine" className="md:col-span-2"><select aria-label="Machine" className={inputCls} value={f.machineId} onChange={(e) => setF({ ...f, machineId: e.target.value })}><option value="">Choose</option>{(machines.data || []).filter((m) => m.lineId).map((m) => <option key={m.id} value={m.id}>{m.assetNo} · {m.typeName} · {m.lineName}</option>)}</select></Field>
          <Field label="What is wrong"><select aria-label="Problem" className={inputCls} value={f.reasonId} onChange={(e) => setF({ ...f, reasonId: e.target.value })}><option value="">Choose</option>{(lk.data ? lk.data.reasons : []).map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
          <Field label="Operator"><input aria-label="Operator" className={inputCls} value={f.operator} onChange={(e) => setF({ ...f, operator: e.target.value })} /></Field>
          <Field label="People affected"><input aria-label="People affected" type="number" min={1} className={inputCls} value={f.operatorsAffected} onChange={(e) => setF({ ...f, operatorsAffected: e.target.value })} /></Field>
          <Field label="Comment" className="md:col-span-2"><input aria-label="Comment" className={inputCls} value={f.comment} onChange={(e) => setF({ ...f, comment: e.target.value })} /></Field>
          <Field label="Time reported (leave blank for now)"><input aria-label="Time reported" type="datetime-local" className={inputCls} value={f.reportedAt} onChange={(e) => setF({ ...f, reportedAt: e.target.value })} /></Field>
        </div>
        <div className="mt-3"><Btn onClick={report} disabled={!f.machineId || !f.reasonId}>Report the breakdown</Btn></div>
      </Card>
      <h2 className="mb-1 text-sm font-semibold">Open ({open.length})</h2>
      <Table head={["Report", "Machine", "Line", "Problem", "Reported", "Down for", "Operator", ""]} empty="No machine is down.">
        {open.map((b) => (
          <Fragment key={b.id}>
            <tr className="border-t border-gray-100 bg-amber-50/40" data-testid="open-breakdown"><td className="p-2 font-medium">{b.brNo}</td><td className="p-2">{b.assetNo} {b.typeName}</td><td className="p-2">{b.lineName}</td><td className="p-2">{b.reason}</td><td className="p-2 text-xs">{String(b.reportedAt).slice(0, 16).replace("T", " ")}</td><td className="p-2 tabular-nums font-semibold text-red-700">{b.minutesDown} min</td><td className="p-2">{b.operator}</td>
              <td className="p-2 whitespace-nowrap text-xs"><button className="mr-2 text-primary underline" onClick={() => setClosing(closing === b.id ? null : b.id)}>Close it</button><button className="text-primary underline" onClick={() => printBreakdownReport(b)}>Print</button></td></tr>
            {closing === b.id && <tr className="bg-gray-50"><td colSpan={8} className="p-3"><div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Field label="Mechanic"><input aria-label="Mechanic" className={inputCls} value={c.mechanic} onChange={(e) => setC({ ...c, mechanic: e.target.value })} /></Field>
              <Field label="What was done" className="md:col-span-2"><input aria-label="What was done" className={inputCls} value={c.comment} onChange={(e) => setC({ ...c, comment: e.target.value })} /></Field>
              <Field label="Signature (type your name)"><input aria-label="Signature" className={inputCls} value={c.signature} onChange={(e) => setC({ ...c, signature: e.target.value })} /></Field>
              <Field label="Time fixed (blank for now)"><input aria-label="Time fixed" type="datetime-local" className={inputCls} value={c.fixedAt} onChange={(e) => setC({ ...c, fixedAt: e.target.value })} /></Field>
              <div className="flex items-end"><Btn onClick={() => close(b.id)} disabled={!c.mechanic || !c.comment || !c.signature}>Close the breakdown</Btn></div></div></td></tr>}
          </Fragment>
        ))}
      </Table>
      <h2 className="mb-1 mt-5 text-sm font-semibold">History</h2>
      <Table head={["Report", "Machine", "Line", "Problem", "Reported", "Minutes down", "Mechanic", "What was done"]} empty="Nothing closed yet.">
        {done.slice(0, 60).map((b) => <tr key={b.id} className="border-t border-gray-100" data-testid="closed-breakdown"><td className="p-2 font-medium">{b.brNo}</td><td className="p-2">{b.assetNo}</td><td className="p-2">{b.lineName}</td><td className="p-2">{b.reason}</td><td className="p-2 text-xs">{String(b.reportedAt).slice(0, 16).replace("T", " ")}</td><td className="p-2 tabular-nums">{b.minutesDown}</td><td className="p-2">{b.mechanic}</td><td className="p-2 text-xs">{b.comment}</td></tr>)}
      </Table>
    </div>
  );
}
