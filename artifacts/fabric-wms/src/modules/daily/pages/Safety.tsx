import { useState } from "react";
import { PageHead, Table, Notice, Card, Btn, Field, inputCls, useLoad, fmtDate } from "@/components/erp";
import { rootApi, send } from "@/lib/erpApi";

type Inc = { id: number; number: string; kind: string; severity: string; occurredOn: string; area: string; description: string; injury: string; lostDays: number; status: string; rootCause: string; action: string; owner: string; due: string; overdue: boolean };
type Sum = { daysSinceLastIncident: number | null; daysSinceLastLostTime: number | null; yearIncidents: number; yearNearMisses: number; yearLostDays: number; nearMissPerIncident: number | null; openInvestigations: number; overdueActions: number; byArea: { area: string; n: number }[] };
const SEV: Record<string, string> = { none: "No injury", first_aid: "First aid", medical: "Medical treatment", lost_time: "Lost time" };
const STATUS: Record<string, string> = { reported: "Reported", investigating: "Investigating", actioned: "Action agreed", closed: "Closed" };
// Incidents and near misses. Anyone can report one (a tablet at a station can too); a supervisor investigates and closes it with a root cause and an action, which goes on the improvement register.
export default function Safety() {
  const s = useLoad<Sum>(() => rootApi("/safety/summary"), []); const list = useLoad<Inc[]>(() => rootApi("/safety/incidents"), []);
  const [f, setF] = useState({ kind: "near_miss", severity: "first_aid", area: "", description: "", injury: "" }); const [err, setErr] = useState(""); const [msg, setMsg] = useState("");
  const [edit, setEdit] = useState<Inc | null>(null); const [e, setE] = useState({ status: "investigating", rootCause: "", action: "", owner: "", due: "" });
  const reload = () => { s.reload(); list.reload(); };
  const report = async () => { setErr(""); setMsg(""); try { const r = await rootApi("/safety/incidents", send("POST", f)); setMsg(r.number + " recorded."); setF({ ...f, description: "", injury: "" }); reload(); } catch (x: any) { setErr(x.message); } };
  const save = async () => { if (!edit) return; setErr(""); try { await rootApi("/safety/incidents/" + edit.id, send("PUT", e)); setEdit(null); reload(); } catch (x: any) { setErr(x.message); } };
  const x = s.data;
  return (
    <div className="p-4 md:p-6" data-testid="safety-page">
      <PageHead title="Safety" sub="Incidents and near misses. A near miss is a free lesson: the more that are reported, the fewer become injuries." />
      <Notice>{err || s.err}</Notice>{msg && <Notice kind="ok">{msg}</Notice>}
      {x && <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card title="Days since the last incident"><div className="text-3xl font-semibold" data-testid="days-since">{x.daysSinceLastIncident === null ? "None recorded" : x.daysSinceLastIncident}</div><div className="text-xs text-gray-600">Lost time: {x.daysSinceLastLostTime === null ? "none" : x.daysSinceLastLostTime + " days ago"}</div></Card>
        <Card title="This year"><div className="text-sm"><b>{x.yearIncidents}</b> incidents, <b>{x.yearNearMisses}</b> near misses{x.nearMissPerIncident ? " (" + x.nearMissPerIncident + " near misses for each incident)" : ""}. {x.yearLostDays} days lost.</div></Card>
        <Card title="Still to close"><div className="text-sm"><b>{x.openInvestigations}</b> open{x.overdueActions > 0 && <span className="ml-1 rounded-full bg-red-600 px-2 py-0.5 text-xs text-white">{x.overdueActions} overdue</span>}</div></Card>
        <Card title="Where"><ul className="text-xs">{x.byArea.slice(0, 4).map((a) => <li key={a.area}>{a.area}: {a.n}</li>)}</ul></Card>
      </div>}
      <Card title="Report one" className="mb-4">
        <div className="grid gap-2 md:grid-cols-4">
          <Field label="What was it"><select className={inputCls} value={f.kind} onChange={(ev) => setF({ ...f, kind: ev.target.value })} aria-label="Kind"><option value="near_miss">Near miss, nobody hurt</option><option value="incident">Incident, someone hurt or something damaged</option></select></Field>
          {f.kind === "incident" && <Field label="How serious"><select className={inputCls} value={f.severity} onChange={(ev) => setF({ ...f, severity: ev.target.value })} aria-label="Severity">{["first_aid", "medical", "lost_time"].map((k) => <option key={k} value={k}>{SEV[k]}</option>)}</select></Field>}
          <Field label="Where"><input className={inputCls} value={f.area} onChange={(ev) => setF({ ...f, area: ev.target.value })} placeholder="Sewing hall, cutting room" aria-label="Area" /></Field>
          <Field label="What happened" className="md:col-span-2"><input className={inputCls} value={f.description} onChange={(ev) => setF({ ...f, description: ev.target.value })} aria-label="What happened" data-testid="safety-desc" /></Field>
          {f.kind === "incident" && <Field label="Injury"><input className={inputCls} value={f.injury} onChange={(ev) => setF({ ...f, injury: ev.target.value })} aria-label="Injury" /></Field>}
        </div>
        <div className="mt-2"><Btn disabled={!f.description.trim()} onClick={report} data-testid="safety-report">Report</Btn></div>
      </Card>
      {edit && <Card title={"Investigate " + edit.number} className="mb-4"><div className="mb-2 text-sm">{edit.description}</div>
        <div className="grid gap-2 md:grid-cols-4"><Field label="Status"><select className={inputCls} value={e.status} onChange={(ev) => setE({ ...e, status: ev.target.value })} aria-label="Status">{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Root cause" className="md:col-span-3"><input className={inputCls} value={e.rootCause} onChange={(ev) => setE({ ...e, rootCause: ev.target.value })} aria-label="Root cause" data-testid="inc-cause" /></Field>
          <Field label="Action" className="md:col-span-2"><input className={inputCls} value={e.action} onChange={(ev) => setE({ ...e, action: ev.target.value })} aria-label="Action" data-testid="inc-action" /></Field>
          <Field label="Owner"><input className={inputCls} value={e.owner} onChange={(ev) => setE({ ...e, owner: ev.target.value })} aria-label="Owner" /></Field>
          <Field label="Due"><input type="date" className={inputCls} value={e.due} onChange={(ev) => setE({ ...e, due: ev.target.value })} aria-label="Due" /></Field></div>
        <div className="mt-2 flex gap-2"><Btn onClick={save} data-testid="inc-save">Save</Btn><Btn kind="plain" onClick={() => setEdit(null)}>Cancel</Btn></div></Card>}
      <Table head={["No", "Date", "Kind", "Where", "What", "Status", "Action", ""]} empty="Nothing reported yet.">
        {(list.data || []).map((i) => <tr key={i.id} className={"border-t border-gray-100 " + (i.overdue ? "bg-red-50" : "")} data-testid="incident-row"><td className="p-2 text-xs">{i.number}</td><td className="p-2 text-xs">{fmtDate(i.occurredOn)}</td><td className="p-2 text-xs">{i.kind === "incident" ? SEV[i.severity] : "Near miss"}{i.lostDays > 0 ? ", " + i.lostDays + " days lost" : ""}</td><td className="p-2 text-xs">{i.area}</td><td className="p-2">{i.description}</td><td className="p-2 text-xs">{STATUS[i.status]}</td><td className="p-2 text-xs">{i.action}{i.owner ? " (" + i.owner + (i.due ? ", " + fmtDate(i.due) : "") + ")" : ""}</td>
          <td className="p-2 text-xs">{i.status !== "closed" && <button className="text-primary underline" onClick={() => { setEdit(i); setE({ status: i.status === "reported" ? "investigating" : i.status, rootCause: i.rootCause, action: i.action, owner: i.owner, due: i.due }); }} data-testid="inc-open">Investigate</button>}</td></tr>)}
      </Table>
    </div>
  );
}
