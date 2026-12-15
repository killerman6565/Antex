import { Card, Notice, Table, useLoad } from "@/components/erp";
import { axApi, fmtDateTime, fmtDay, fmtRand, Stat, useLookups } from "../shared";
import { Advanced } from "../mode";
import { BreakdownTable, type Breakdown } from "./Breakdowns";
import { MachineSelect, mins } from "./common";

/** One machine's life: its breakdowns, services, stops by reason and how long it runs between failures. */
export default function MachineHistory({ code, setCode }: { code: string; setCode: (c: string) => void }) {
  const { deptName } = useLookups();
  const { data: h, err, reload } = useLoad<any>(() => (code ? axApi("/care/machines/" + encodeURIComponent(code) + "/history") : Promise.resolve(null)), [code]);
  return (
    <div className="space-y-4">
      <div className="max-w-xs"><MachineSelect id="mh-machine" value={code} onChange={setCode} /></div>
      <Notice>{err}</Notice>
      {!code && <div className="rounded-xl border border-gray-200 bg-white shadow-sm p-6 text-sm text-gray-600">Choose a machine to see everything that has gone wrong with it.</div>}
      {code && !h && !err && <div className="text-sm text-gray-500" role="status">Loading...</div>}
      {h && <>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
          <Stat label={h.machine.code + (h.machine.status === "down" ? " (marked down)" : "")} value={h.machine.name.replace(/ \(.*\)$/, "")} sub={deptName(h.machine.dept)} tone={h.machine.status === "down" ? "bad" : undefined} />
          <Stat label={"Breakdowns, last " + h.days + " days"} value={h.breakdownCount} />
          <Stat label="Time down" value={mins(h.downMinutes)} />
          <Advanced><Stat label="Average running time between failures" value={h.mtbfHours === null ? "No failures" : h.mtbfHours + " h"} sub={h.runningHours + " running hours counted"} /><Stat label="Repair cost (parts and labour)" value={fmtRand(h.cost)} /></Advanced>
        </div>
        <Card title="Breakdowns"><BreakdownTable rows={h.breakdowns as Breakdown[]} reload={reload} showMachine={false} /></Card>
        <Advanced>
          <Card title="Services"><Table head={["Service", "Every", "Used", "State"]} empty="No services set up for this machine.">{h.services.map((s: any) => <tr key={s.id} className="border-t border-gray-100"><td className="p-2">{s.name}</td><td className="p-2">{s.every} {s.basis === "hours" ? "running h" : "days"}</td><td className="p-2">{s.used} {s.basis === "hours" ? "h" : "days"}</td><td className="p-2">{s.state === "overdue" ? "■ Overdue" : s.state === "soon" ? "▲ Due soon" : "OK"}</td></tr>)}</Table>
            {h.serviceLog.length > 0 && <div className="mt-3 text-sm text-gray-700">Last done: {h.serviceLog.slice(0, 3).map((l: any) => l.name + " on " + fmtDay(l.doneAt) + " by " + l.doneBy).join("; ")}</div>}
            {h.blocks.length > 0 && <div className="mt-2 text-sm">Planned stops coming: {h.blocks.map((b: any) => fmtDateTime(b.startsAt) + " to " + fmtDateTime(b.endsAt) + (b.note ? " (" + b.note + ")" : "")).join("; ")}</div>}
          </Card>
          <Card title={"Stops by reason, last " + h.days + " days"}><Table head={["Reason", "Kind", "Stops", "Minutes"]} empty="No stops.">{h.stopsByReason.map((s: any) => <tr key={s.reason} className="border-t border-gray-100"><td className="p-2">{s.reason}</td><td className="p-2">{s.planned ? "Planned" : "Unplanned"}</td><td className="p-2">{s.n}</td><td className="p-2">{mins(s.minutes)}</td></tr>)}</Table></Card>
        </Advanced>
      </>}
    </div>
  );
}
