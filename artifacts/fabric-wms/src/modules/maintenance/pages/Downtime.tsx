import { useEffect, useState } from "react";
import { maintenanceApi } from "@/lib/erpApi";
import { PageHead, Notice, Table, Card, inputCls, useLoad, fmtMoney } from "@/components/erp";

// Downtime: minutes down by line, machine type and reason, mean time to repair, repeat faults, what it costs and what share of the available time it is.
const iso = (d: Date) => d.toISOString().slice(0, 10);
export default function Downtime() {
  const [days, setDays] = useState(30); const [rate, setRate] = useState<number | null>(null);
  useEffect(() => { fetch("/api/costing/rate").then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) { const x = Number(j.rate); setRate(x > 0 ? x : null); } }).catch(() => setRate(null)); }, []);
  const from = iso(new Date(Date.now() - days * 86400000)), to = iso(new Date(Date.now() + 2 * 3600000));
  const q = useLoad(() => maintenanceApi<any>("/dashboard?from=" + from + "&to=" + to + (rate ? "&minuteRate=" + rate : "")), [days, rate]);
  const d = q.data;
  const grid = (title: string, rows: any[]) => (<div><div className="mb-1 text-sm font-semibold">{title}</div><Table head={["", "Breakdowns", "Minutes down", "Mean time to repair"]} empty="None.">{rows.map((r) => <tr key={r.name} className="border-t border-gray-100"><td className="p-2">{r.name}</td><td className="p-2 tabular-nums">{r.count}</td><td className="p-2 tabular-nums">{r.minutes}</td><td className="p-2 tabular-nums">{r.mttr} min</td></tr>)}</Table></div>);
  return (
    <div className="p-4 md:p-6">
      <PageHead title="Downtime dashboard" sub="Where machine time is lost, and how fast it is put right."><select aria-label="Period" className={inputCls + " !w-auto"} value={days} onChange={(e) => setDays(Number(e.target.value))}>{[7, 30, 90].map((n) => <option key={n} value={n}>Last {n} days</option>)}</select></PageHead>
      <Notice>{q.err}</Notice>
      {d && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-6" data-testid="downtime-tiles">
            <Card><div className="text-xs  text-gray-500">Breakdowns</div><div className="text-2xl font-semibold" data-testid="bd-count">{d.breakdowns}</div><div className="text-xs text-gray-500">{d.open} open now</div></Card>
            <Card><div className="text-xs  text-gray-500">Minutes down</div><div className="text-2xl font-semibold">{d.minutesDown}</div></Card>
            <Card><div className="text-xs  text-gray-500">Mean time to repair</div><div className="text-2xl font-semibold">{d.mttrMinutes ?? "n/a"}{d.mttrMinutes !== null ? " min" : ""}</div></Card>
            <Card><div className="text-xs  text-gray-500">Operator minutes lost</div><div className="text-2xl font-semibold">{d.operatorMinutesLost}</div></Card>
            <Card><div className="text-xs  text-gray-500">Share of available time</div><div className="text-2xl font-semibold">{d.downtimePctOfAvailable === null ? "n/a" : d.downtimePctOfAvailable + "%"}</div></Card>
            <Card><div className="text-xs  text-gray-500">Cost of downtime</div><div className="text-2xl font-semibold">{d.downtimeCost === null ? "n/a" : fmtMoney(d.downtimeCost)}</div><div className="text-xs text-gray-500">{rate ? "at R " + rate.toFixed(2) + " a minute" : "no minute rate found"}</div></Card>
          </div>
          <div className="grid gap-4 md:grid-cols-2">{grid("By line", d.byLine)}{grid("By machine type", d.byType)}{grid("By problem", d.byReason)}{grid("Machines with the most downtime", d.byMachine)}</div>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div><div className="mb-1 text-sm font-semibold">Repeat faults (same machine, same problem, twice or more)</div><Table head={["Machine and problem", "Times"]} empty="No repeat faults.">{d.repeatFaults.map((r: any) => <tr key={r.name} className="border-t border-gray-100" data-testid="repeat-fault"><td className="p-2">{r.name}</td><td className="p-2 tabular-nums font-semibold">{r.count}</td></tr>)}</Table></div>
            <div><div className="mb-1 text-sm font-semibold">Machines in repair now</div><Table head={["Type", "Machines"]} empty="None in repair.">{d.inRepairNow.map((r: any) => <tr key={r.typeName} className="border-t border-gray-100"><td className="p-2">{r.typeName}</td><td className="p-2 tabular-nums">{r.count}</td></tr>)}</Table></div>
          </div>
        </>
      )}
    </div>
  );
}
