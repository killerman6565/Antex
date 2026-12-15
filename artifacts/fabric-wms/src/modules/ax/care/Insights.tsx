import { useState } from "react";
import { Link } from "wouter";
import { Card, Notice, Table, useLoad } from "@/components/erp";
import { axApi, fmtDateTime, fmtRand, Stat } from "../shared";
import { mins, MODE_GROUPS } from "./common";

const sel = "rounded border border-gray-300 bg-white px-2 py-1.5 text-sm";

/** Machines and failure modes that keep coming back. */
export function Repeat() {
  const [days, setDays] = useState("90"); const { data, err } = useLoad<any>(() => axApi("/care/repeat?days=" + days), [days]);
  return (
    <div className="space-y-4">
      <label className="block text-sm">Look back over <select className={sel} value={days} onChange={(e) => setDays(e.target.value)}>{["30", "90", "180", "365"].map((d) => <option key={d} value={d}>{d} days</option>)}</select></label>
      <Notice>{err}</Notice>
      <Card title="Machines that keep breaking (two or more breakdowns)">
        <Table head={["Machine", "Breakdowns", "Time down", "Most common", "Last"]} empty={data ? "No machine has broken down twice in this time." : "Loading..."}>
          {(data?.machines || []).map((m: any) => <tr key={m.machine} className="border-t border-gray-100"><td className="p-2 font-medium"><Link href={"/care/machine?machine=" + m.machine} className="text-primary underline">{m.machine}</Link></td><td className="p-2">{m.count}</td><td className="p-2">{mins(m.minutes)}</td><td className="p-2">{m.topMode}</td><td className="p-2 whitespace-nowrap">{fmtDateTime(m.lastAt)}</td></tr>)}
        </Table>
      </Card>
      <Card title="The same fault on the same machine">
        <Table head={["Machine", "What failed", "Times", "Last"]} empty={data ? "Nothing repeats yet." : "Loading..."}>
          {(data?.modes || []).map((m: any) => <tr key={m.machine + m.failureMode} className="border-t border-gray-100"><td className="p-2 font-medium">{m.machine}</td><td className="p-2">{m.failureMode}</td><td className="p-2">{m.count}</td><td className="p-2 whitespace-nowrap">{fmtDateTime(m.lastAt)}</td></tr>)}
        </Table>
      </Card>
      <Card title="Faults across a machine type (a sign of a design or spares problem)">
        <Table head={["Machine type", "What failed", "Times", "Machines"]} empty={data ? "Nothing repeats yet." : "Loading..."}>
          {(data?.types || []).slice(0, 15).map((m: any) => <tr key={m.grp + m.failureMode} className="border-t border-gray-100"><td className="p-2">{MODE_GROUPS[m.grp.includes("warp") ? "warp" : m.grp] || m.grp}</td><td className="p-2">{m.failureMode}</td><td className="p-2">{m.count}</td><td className="p-2">{m.machines}</td></tr>)}
        </Table>
      </Card>
    </div>
  );
}

/** Planned against unplanned downtime, costed at the minute rate. */
export function Downtime() {
  const [days, setDays] = useState("30");
  const { data, err } = useLoad<any>(() => axApi("/care/downtime?from=" + new Date(Date.now() - Number(days) * 864e5).toISOString() + "&to=" + new Date().toISOString()), [days]);
  return (
    <div className="space-y-4">
      <label className="block text-sm">Look back over <select className={sel} value={days} onChange={(e) => setDays(e.target.value)}>{["7", "30", "90"].map((d) => <option key={d} value={d}>{d} days</option>)}</select></label>
      <Notice>{err}</Notice>
      {data && <div className="grid grid-cols-2 gap-2 md:grid-cols-4"><Stat label="Planned stops" value={mins(data.plannedMin)} sub={fmtRand(data.plannedCost) + " at the minute rate"} /><Stat label="Unplanned stops" value={mins(data.unplannedMin)} tone={data.unplannedMin > data.plannedMin ? "bad" : undefined} sub={fmtRand(data.unplannedCost) + " at the minute rate"} /><Stat label="Planned share" value={data.plannedPct + "%"} /><Stat label="Breakdowns logged" value={data.breakdowns.n} sub={mins(data.breakdowns.minutes) + " down"} /></div>}
      <Card title="By reason">
        <Table head={["Reason", "Kind", "Stops", "Minutes", "Cost"]} empty={data ? "No stops in this time." : "Loading..."}>
          {(data?.byReason || []).map((r: any) => <tr key={r.reason + r.dept} className="border-t border-gray-100"><td className="p-2">{r.reason}</td><td className="p-2">{r.planned ? "Planned" : "▲ Unplanned"}</td><td className="p-2">{r.n}</td><td className="p-2">{mins(r.minutes)}</td><td className="p-2">{fmtRand(r.cost)}</td></tr>)}
        </Table>
      </Card>
      <p className="text-xs text-gray-500">A stop reason is planned or unplanned according to the tag set in Settings (changeover, cleaning, set-up and management stops are planned). Stop minutes are clock minutes as the tablet timer shows them.</p>
    </div>
  );
}

type CallRow = { id: number; label: string; machine: string; note: string; raisedBy: string; raisedAt: string; ackBy: string; waitingMin: number; closeNote: string; state: string; escalated: boolean };
/** Calls for help: recent calls, and how long each type waited for an answer. */
export function CallsReport() {
  const [days, setDays] = useState("30");
  const rep = useLoad<any>(() => axApi("/calls/report?from=" + new Date(Date.now() - Number(days) * 864e5).toISOString()), [days]);
  const list = useLoad<CallRow[]>(() => axApi("/calls?limit=40&from=" + new Date(Date.now() - Number(days) * 864e5).toISOString()), [days]);
  const r = rep.data;
  return (
    <div className="space-y-4">
      <label className="block text-sm">Look back over <select className={sel} value={days} onChange={(e) => setDays(e.target.value)}>{["7", "30", "90"].map((d) => <option key={d} value={d}>{d} days</option>)}</select></label>
      <Notice>{rep.err || list.err}</Notice>
      {r && <div className="grid grid-cols-2 gap-2 md:grid-cols-3"><Stat label="Calls" value={r.total} /><Stat label="Answered late (past the limit)" value={r.byKind.reduce((a: number, k: any) => a + k.escalated, 0)} tone={r.byKind.some((k: any) => k.escalated) ? "warn" : "good"} sub={"limit " + r.escalateAfterMin + " min, set in Settings"} /><Stat label="Still open" value={r.byKind.reduce((a: number, k: any) => a + k.open, 0)} /></div>}
      <Card title="Response time by type">
        <Table head={["Who was called", "Calls", "Average to answer", "Slowest answer", "Average to close", "Went up a level", "Open"]} empty={r ? "No calls in this time." : "Loading..."}>
          {(r?.byKind || []).map((k: any) => <tr key={k.kind} className="border-t border-gray-100"><td className="p-2 font-medium">{k.label}</td><td className="p-2">{k.calls}</td><td className="p-2">{k.avgAnswerMin} min</td><td className="p-2">{k.slowestAnswerMin} min</td><td className="p-2">{k.avgCloseMin} min</td><td className="p-2">{k.escalated}</td><td className="p-2">{k.open}</td></tr>)}
        </Table>
      </Card>
      <Card title="Recent calls">
        <Table head={["Raised", "Who", "Machine", "Note", "Called by", "Answered by", "Waited", "Closing note"]} empty={list.data ? "No calls in this time." : "Loading..."}>
          {(list.data || []).map((c) => <tr key={c.id} className="border-t border-gray-100"><td className="p-2 whitespace-nowrap">{fmtDateTime(c.raisedAt)}</td><td className="p-2">{c.label}</td><td className="p-2">{c.machine}</td><td className="p-2">{c.note}</td><td className="p-2">{c.raisedBy}</td><td className="p-2">{c.ackBy || (c.state === "closed" ? "" : "waiting")}</td><td className="p-2">{c.waitingMin} min{c.escalated ? " ▲" : ""}</td><td className="p-2">{c.closeNote}</td></tr>)}
        </Table>
      </Card>
    </div>
  );
}
