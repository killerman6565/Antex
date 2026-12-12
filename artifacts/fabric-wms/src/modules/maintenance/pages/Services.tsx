import { useState, Fragment } from "react";
import { maintenanceApi, send } from "@/lib/erpApi";
import { PageHead, Notice, Table, Btn, Card, Field, inputCls, useLoad } from "@/components/erp";
import { printServiceChecklist } from "@/lib/maintenanceForms";

// Preventive service: what is due or overdue, with a checklist to tick, and the schedules behind it.
export default function Services() {
  const [days, setDays] = useState(7);
  const due = useLoad(() => maintenanceApi<any>("/services/due?days=" + days), [days]);
  const sched = useLoad(() => maintenanceApi<any[]>("/schedules"));
  const lk = useLoad(() => maintenanceApi<any>("/lookups"));
  const [open, setOpen] = useState<string | null>(null); const [ticks, setTicks] = useState<Record<string, boolean>>({}); const [notes, setNotes] = useState("");
  const [err, setErr] = useState(""); const [ok, setOk] = useState("");
  const [n, setN] = useState({ name: "", machineTypeId: "", intervalDays: "30", checklist: "" });
  const record = async (r: any) => {
    setErr(""); setOk("");
    try { const x = await maintenanceApi<any>("/services", send("POST", { machineId: r.machineId, scheduleId: r.scheduleId, checklistResult: r.checklist.map((item: string) => ({ item, ok: ticks[item] !== false })), notes })); setOk(r.assetNo + " serviced. Next due " + x.nextDue + "."); setOpen(null); setTicks({}); setNotes(""); due.reload(); } catch (e: any) { setErr(e.message); }
  };
  const add = async () => { setErr(""); setOk(""); try { await maintenanceApi("/schedules", send("POST", { name: n.name, machineTypeId: n.machineTypeId, intervalDays: Number(n.intervalDays), checklist: n.checklist })); setOk("Schedule added."); setN({ ...n, name: "", checklist: "" }); sched.reload(); due.reload(); } catch (e: any) { setErr(e.message); } };
  const rows = due.data ? due.data.rows : [];
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Service schedule" sub="Preventive service by machine type, worked out from the last time each machine was done.">
        <label className="text-sm text-gray-600">Show due within <select aria-label="Days" className={inputCls + " !w-auto"} value={days} onChange={(e) => setDays(Number(e.target.value))}>{[0, 7, 14, 30].map((d) => <option key={d} value={d}>{d === 0 ? "now" : d + " days"}</option>)}</select></label>
      </PageHead>
      <Notice>{err || due.err}</Notice><Notice kind="ok">{ok}</Notice>
      {due.data && <div className="mb-3 text-sm text-gray-600" data-testid="due-summary">{rows.length} due, {due.data.overdue} overdue.</div>}
      <Table head={["Machine", "Type", "Line", "Service", "Last done", "Next due", "Late by", ""]} empty="Nothing is due.">
        {rows.slice(0, 150).map((r: any) => (
          <Fragment key={r.scheduleId + "-" + r.machineId}>
            <tr className="border-t border-gray-100" data-testid="due-row"><td className="p-2 font-medium">{r.assetNo}</td><td className="p-2">{r.typeName}</td><td className="p-2">{r.lineName}</td><td className="p-2">{r.service}</td><td className="p-2 tabular-nums">{r.lastDone || "never"}</td><td className="p-2 tabular-nums">{r.nextDue}</td><td className={"p-2 tabular-nums " + (r.daysOverdue ? "font-semibold text-red-700" : "")}>{r.daysOverdue ? r.daysOverdue + " days" : ""}</td>
              <td className="p-2 whitespace-nowrap text-xs"><button className="mr-2 text-primary underline" onClick={() => { setOpen(open === r.scheduleId + "-" + r.machineId ? null : r.scheduleId + "-" + r.machineId); setTicks({}); }}>Record service</button><button className="text-primary underline" onClick={() => printServiceChecklist(r)}>Print checklist</button></td></tr>
            {open === r.scheduleId + "-" + r.machineId && <tr className="bg-gray-50"><td colSpan={8} className="p-3">
              {r.checklist.map((item: string) => <label key={item} className="mr-6 inline-flex items-center gap-1 text-sm"><input type="checkbox" aria-label={"OK " + item} checked={ticks[item] !== false} onChange={(e) => setTicks({ ...ticks, [item]: e.target.checked })} />{item}</label>)}
              <div className="mt-2 flex flex-wrap items-end gap-3"><Field label="Notes (needed for anything not OK)"><input aria-label="Service notes" className={inputCls + " !w-80"} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field><Btn onClick={() => record(r)}>Save the service</Btn></div></td></tr>}
          </Fragment>
        ))}
      </Table>
      <h2 className="mb-1 mt-6 text-sm font-semibold">Schedules</h2>
      <Card className="mb-3"><div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Field label="Name"><input aria-label="Schedule name" className={inputCls} value={n.name} onChange={(e) => setN({ ...n, name: e.target.value })} /></Field>
        <Field label="Machine type"><select aria-label="Schedule type" className={inputCls} value={n.machineTypeId} onChange={(e) => setN({ ...n, machineTypeId: e.target.value })}><option value="">Choose</option>{(lk.data ? lk.data.machineTypes : []).map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
        <Field label="Every (days)"><input aria-label="Interval" type="number" min={1} className={inputCls} value={n.intervalDays} onChange={(e) => setN({ ...n, intervalDays: e.target.value })} /></Field>
        <Field label="Checklist (one per line)" className="md:col-span-2"><textarea aria-label="Checklist" className={inputCls} rows={2} value={n.checklist} onChange={(e) => setN({ ...n, checklist: e.target.value })} /></Field>
      </div><div className="mt-2"><Btn onClick={add} disabled={!n.name || !n.machineTypeId}>Add schedule</Btn></div></Card>
      <Table head={["Service", "Applies to", "Every", "Checks"]} empty="No schedules.">{(sched.data || []).filter((s) => s.active).map((s) => <tr key={s.id} className="border-t border-gray-100"><td className="p-2 font-medium">{s.name}</td><td className="p-2">{s.assetNo || s.typeName}</td><td className="p-2 tabular-nums">{s.intervalDays} days</td><td className="p-2 text-xs">{s.checklist.length} items</td></tr>)}</Table>
    </div>
  );
}
