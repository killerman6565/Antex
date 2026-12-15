import { useState } from "react";
import { Link } from "wouter";
import { Card, Notice, Table, useLoad } from "@/components/erp";
import { axApi, fmtRand, Stat } from "../shared";
import { mins, MODE_GROUPS } from "./common";

type Ov = { days: number; breakdowns: number; hoursDown: number; mttrMin: number; cost: number; servicesDone: number; plannedPerBreakdown: number | null; mtbfHours: number | null; responseMin: number | null; responseCalls: number; machines: number; faults: { grp: string; failureMode: string; times: number; minutes: number }[]; repeat: { machine: string; count: number; minutes: number }[]; spares: { id: number; code: string; name: string; onHand: number; minQty: number; low: boolean }[] };

/** Asset care at a glance: planned work against breakdowns, repair and response times, the faults that cost most, the machines that repeat and the spares. */
export default function Overview() {
  const [days, setDays] = useState("90"); const { data: o, err } = useLoad<Ov>(() => axApi("/care/overview?days=" + days), [days]);
  const top = o && o.faults.length ? o.faults[0].minutes : 1;
  return (
    <div className="space-y-4">
      <label className="block text-sm">Look back over <select className="rounded border border-gray-300 bg-white px-2 py-1.5 text-sm" value={days} onChange={(e) => setDays(e.target.value)}>{["30", "90", "180", "365"].map((d) => <option key={d} value={d}>{d} days</option>)}</select></label>
      <Notice>{err}</Notice>
      {o && <div className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-6">
        <Stat label="Breakdowns" value={o.breakdowns} sub={o.hoursDown + " hours down"} tone={o.breakdowns ? "warn" : "good"} />
        <Stat label="Services done" value={o.servicesDone} sub={o.plannedPerBreakdown === null ? undefined : o.plannedPerBreakdown + " planned for each breakdown"} />
        <Stat label="Time to repair" value={o.breakdowns ? mins(o.mttrMin) : "-"} sub="average" />
        <Stat label="Time between failures" value={o.mtbfHours === null ? "-" : o.mtbfHours + " h"} sub="machine running hours per breakdown" />
        <Stat label="Response to a call" value={o.responseMin === null ? "-" : o.responseMin + " min"} sub={o.responseCalls + " maintenance calls answered"} />
        <Stat label="Repair cost" value={fmtRand(o.cost)} sub={o.machines + " production machines"} />
      </div>}
      <Card title="Faults that cost most time">
        <Table head={["Machine type", "What failed", "Times", "Time down", ""]} empty={o ? "No breakdowns in this time." : "Loading..."}>
          {(o?.faults || []).map((f) => <tr key={f.grp + f.failureMode} className="border-t border-gray-100"><td className="p-2">{MODE_GROUPS[f.grp.includes("warp") ? "warp" : f.grp] || f.grp}</td><td className="p-2 font-medium">{f.failureMode}</td><td className="p-2">{f.times}</td><td className="p-2 whitespace-nowrap">{mins(f.minutes)}</td><td className="w-1/4 p-2"><div className="h-2 rounded bg-gray-100"><div className="h-2 rounded bg-primary" style={{ width: Math.max(4, Math.round((f.minutes / top) * 100)) + "%" }} /></div></td></tr>)}
        </Table>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Machines that keep breaking">
          {o && !o.repeat.length ? <p className="text-sm text-gray-500">No machine has broken down twice in this time.</p> : <ul className="divide-y divide-gray-100 text-sm">{(o?.repeat || []).map((m) => <li key={m.machine} className="flex items-center justify-between py-2"><Link href={"/care/machine?machine=" + m.machine} className="font-medium text-primary underline">{m.machine}</Link><span className="text-gray-600">{m.count} breakdowns, {mins(m.minutes)} down</span></li>)}</ul>}
        </Card>
        <Card title="Spares">
          <Table head={["Part", "On hand", "Minimum"]} empty={o ? "No spare parts yet." : "Loading..."}>
            {(o?.spares || []).map((s) => <tr key={s.id} className={"border-t border-gray-100 " + (s.low ? "bg-red-50" : "")}><td className="p-2">{s.name}</td><td className="p-2">{s.onHand}{s.low ? " (low)" : ""}</td><td className="p-2">{s.minQty}</td></tr>)}
          </Table>
        </Card>
      </div>
    </div>
  );
}
