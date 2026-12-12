import { useEffect, useMemo, useState, type ReactElement, type ReactNode } from "react";
import { Card, Notice, Table } from "@/components/erp";
import { Stat, axApi, fmtM, fmtNum, fmtRand, minutesText, RISK_COLOUR } from "../shared";
import { AsAtStamp, Columns, CsvButton, HBars, Pareto, useReport, type CsvSpec } from "./kit";

// One component per report. Each asks the server for the range it was given, shows a chart or a table, and offers the table as a CSV file.
export type ViewProps = { from: string; to: string; dept: string; view: "chart" | "table"; deptName: (k: string) => string; machineDept: (code: string) => string };
const td = "p-2"; const tdn = "whitespace-nowrap p-2 text-right tabular-nums";
const qs = (p: ViewProps, withDept = true) => "from=" + p.from + "&to=" + p.to + (withDept && p.dept ? "&dept=" + encodeURIComponent(p.dept) : "");

function Frame({ rep, csv, children }: { rep: { loading: boolean; err: string; at: string; reload: () => void }; csv: CsvSpec | null; children: ReactNode }) {
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><AsAtStamp at={rep.at} onRefresh={rep.reload} busy={rep.loading} /><CsvButton spec={csv} /></div>
      <Notice>{rep.err}</Notice>
      {rep.loading && !rep.at ? <p className="text-sm text-gray-500" role="status">Loading...</p> : children}
    </div>
  );
}
const Sub = ({ children }: { children: ReactNode }) => <h2 className="mb-2 mt-5 text-sm font-semibold text-gray-700">{children}</h2>;
const wordFor = (pct: number, target: number) => (pct >= target ? "On target" : pct >= target - 10 ? "Near target" : "Below target");
const toneFor = (pct: number, target: number) => (pct >= target ? RISK_COLOUR.on_track : pct >= target - 10 ? RISK_COLOUR.at_risk : RISK_COLOUR.late);
const Word = ({ pct, target }: { pct: number; target: number }) => <span className="inline-flex items-center gap-1.5 text-xs font-medium" style={{ color: toneFor(pct, target) }}><span className="inline-block h-2 w-2 rounded-full" style={{ background: toneFor(pct, target) }} />{wordFor(pct, target)}</span>;

// ---------------------------------------------------------------- uptime
export function UptimeView(p: ViewProps) {
  const rep = useReport<any>("/reports/uptime?" + qs(p)); const d = rep.data;
  const csv: CsvSpec | null = d ? { name: "antex-uptime", head: ["Machine", "Department", "Planned min", "Run min", "Stop min", "Off-standard min", "Uptime %", "Target %"], rows: d.machines.map((m: any) => [m.machine, p.deptName(m.dept), m.plannedMin, m.runMin, m.stopMin, m.offStdMin, m.uptimePct, m.target]) } : null;
  return (
    <Frame rep={rep} csv={csv}>
      {d && (d.total.plannedMin === 0 ? <p className="rounded border border-gray-200 bg-white p-3 text-sm text-gray-600">There was no working time in this range yet (a weekend, or before the day started). Pick a longer range.</p> : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Uptime, all machines" value={d.total.uptimePct + "%"} sub="Target 85%" tone={d.total.uptimePct >= 85 ? "good" : d.total.uptimePct >= 75 ? "warn" : "bad"} />
            <Stat label="Planned time" value={minutesText(d.total.plannedMin)} sub="Working minutes, all machines" />
            <Stat label="Run time" value={minutesText(d.total.runMin)} />
            <Stat label="Off-standard time" value={minutesText(d.total.offStdMin)} sub="Power cuts and management stops, not counted against uptime" />
          </div>
          {p.view === "chart" ? (
            <>
              <Sub>By department, against the target line</Sub>
              <HBars rows={d.depts.map((x: any) => ({ label: x.name, value: x.uptimePct, text: x.uptimePct + "%" }))} max={100} marker={85} markerLabel="Target 85%" />
              <Sub>The ten machines with the lowest uptime</Sub>
              <HBars rows={d.machines.filter((m: any) => m.plannedMin > 0).slice(0, 10).map((m: any) => ({ label: m.machine + " " + p.deptName(m.dept), value: m.uptimePct, text: m.uptimePct + "%" }))} max={100} marker={85} labelW={190} />
            </>
          ) : (
            <>
              <Sub>By department</Sub>
              <Table head={["Department", "Machines", "Planned min", "Run min", "Stop min", "Off-standard min", "Uptime", "Against target"]} empty="No departments.">
                {d.depts.map((x: any) => <tr key={x.dept} className="border-t border-gray-100"><td className={td}>{x.name}</td><td className={tdn}>{x.machines}</td><td className={tdn}>{fmtNum(x.plannedMin)}</td><td className={tdn}>{fmtNum(x.runMin)}</td><td className={tdn}>{fmtNum(x.stopMin)}</td><td className={tdn}>{fmtNum(x.offStdMin)}</td><td className={tdn}>{x.uptimePct}%</td><td className={td}><Word pct={x.uptimePct} target={x.target} /></td></tr>)}
              </Table>
              <Sub>By machine, lowest first</Sub>
              <Table head={["Machine", "Department", "Planned min", "Run min", "Stop min", "Off-standard min", "Uptime", "Against target"]} empty="No machines.">
                {d.machines.map((m: any) => <tr key={m.machine} className="border-t border-gray-100"><td className={td + " font-medium"}>{m.machine}</td><td className={td}>{p.deptName(m.dept)}</td><td className={tdn}>{fmtNum(m.plannedMin)}</td><td className={tdn}>{fmtNum(m.runMin)}</td><td className={tdn}>{fmtNum(m.stopMin)}</td><td className={tdn}>{fmtNum(m.offStdMin)}</td><td className={tdn}>{m.uptimePct}%</td><td className={td}><Word pct={m.uptimePct} target={m.target} /></td></tr>)}
              </Table>
            </>
          )}
        </>
      ))}
    </Frame>
  );
}

// ---------------------------------------------------------------- lost time
export function LostView(p: ViewProps) {
  const rep = useReport<any>("/reports/lost-time?" + qs(p)); const d = rep.data;
  const csv: CsvSpec | null = d ? { name: "antex-lost-time", head: ["Reason", "Minutes", "Stops", "Share %", "Cumulative %", "Cost (R)", "Off standard"], rows: d.pareto.map((x: any) => [x.reason, x.minutes, x.count, x.pct, x.cumPct, x.cost, x.offStandard ? "yes" : "no"]) } : null;
  return (
    <Frame rep={rep} csv={csv}>
      {d && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Lost time" value={minutesText(d.totalMin)} />
            <Stat label="Cost of lost time" value={fmtRand(d.totalCost)} sub={"At R " + d.minuteRate + " a minute"} tone={d.totalCost > 0 ? "warn" : undefined} />
            <Stat label="Cost over a year" value={fmtRand(d.annualCost)} sub="This range scaled to 365 days (an estimate)" />
            <Stat label="Biggest reason" value={d.pareto[0]?.reason || "None"} sub={d.pareto[0] ? d.pareto[0].pct + "% of lost time" : undefined} />
          </div>
          {!d.pareto.length ? <p className="rounded border border-gray-200 bg-white p-3 text-sm text-gray-600">No stops were recorded in this range.</p> : p.view === "chart" ? <Pareto rows={d.pareto.slice(0, 12)} /> : (
            <Table head={["Reason", "Minutes", "Stops", "Share", "Cumulative", "Cost"]}>
              {d.pareto.map((x: any) => <tr key={x.reason} className="border-t border-gray-100"><td className={td}>{x.reason}{x.offStandard ? <span className="ml-2 text-xs text-gray-500">off standard</span> : null}</td><td className={tdn}>{fmtNum(x.minutes)}</td><td className={tdn}>{x.count}</td><td className={tdn}>{x.pct}%</td><td className={tdn}>{x.cumPct}%</td><td className={tdn}>{fmtRand(x.cost)}</td></tr>)}
            </Table>
          )}
          {d.pareto.length > 0 && (
            <div className="mt-5 grid gap-4 lg:grid-cols-2">
              <Card title="By department"><Table head={["Department", "Minutes", "Cost"]}>{d.byDept.map((x: any) => <tr key={x.dept} className="border-t border-gray-100"><td className={td}>{x.name}</td><td className={tdn}>{fmtNum(x.minutes)}</td><td className={tdn}>{fmtRand(x.cost)}</td></tr>)}</Table></Card>
              <Card title="Machines losing the most"><Table head={["Machine", "Minutes", "Cost"]}>{d.byMachine.map((x: any) => <tr key={x.machine} className="border-t border-gray-100"><td className={td}>{x.machine}</td><td className={tdn}>{fmtNum(x.minutes)}</td><td className={tdn}>{fmtRand(x.cost)}</td></tr>)}</Table></Card>
            </div>
          )}
          <p className="mt-3 text-xs text-gray-500">{d.note}</p>
        </>
      )}
    </Frame>
  );
}

// ---------------------------------------------------------------- rejects
export function RejectsView(p: ViewProps) {
  const rep = useReport<any>("/reports/rejects?" + qs(p)); const d = rep.data;
  const csv: CsvSpec | null = d ? { name: "antex-rejects", head: ["Section", "Name", "Kg", "Entries", "Reject rate %", "Target %"], rows: [
    ...d.byDept.map((x: any) => ["Department", p.deptName(x.dept), x.kg, x.n, x.pct, x.target ?? ""]), ...d.byReason.map((x: any) => ["Reason", x.reason, x.kg, x.n, "", ""]),
    ...d.byMachine.map((x: any) => ["Machine", x.machine, x.kg, x.n, "", ""]), ...d.daily.map((x: any) => ["Day", x.day, x.kg, x.n, "", ""])] } : null;
  const over = d ? d.weekly.byDept.filter((x: any) => x.over) : [];
  return (
    <Frame rep={rep} csv={csv}>
      {d && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Rejected" value={fmtNum(d.totalKg, 1) + " kg"} sub={d.from + " to " + d.to} />
            <Stat label="Knitting reject rate" value={(d.byDept.find((x: any) => x.dept === "knitting")?.pct ?? 0) + "%"} sub={"Target " + (d.byDept.find((x: any) => x.target)?.target ?? 0.5) + "%"} tone={(d.byDept.find((x: any) => x.dept === "knitting")?.pct ?? 0) > 0.5 ? "bad" : "good"} />
            <Stat label="Weekly cap per department" value={d.weekly.capKg + " kg"} sub="Last 7 days" />
            <Stat label="Over the weekly cap" value={over.length ? over.map((x: any) => p.deptName(x.dept)).join(", ") : "None"} tone={over.length ? "bad" : "good"} />
          </div>
          {!d.byDept.length ? <p className="rounded border border-gray-200 bg-white p-3 text-sm text-gray-600">No rejects were recorded in this range.</p> : p.view === "chart" ? (
            <div className="grid gap-5 lg:grid-cols-2">
              <div><Sub>Kilograms rejected each day</Sub><Columns rows={d.daily.map((x: any) => ({ label: x.day.slice(5), value: x.kg, text: fmtNum(x.kg, 1) }))} /></div>
              <div><Sub>By type of reject (kg)</Sub><HBars rows={d.byReason.map((x: any) => ({ label: x.reason, value: x.kg, text: fmtNum(x.kg, 1) + " kg" }))} /></div>
              <div className="lg:col-span-2"><Sub>Reject rate by department</Sub>
                <HBars rows={d.byDept.map((x: any) => ({ label: p.deptName(x.dept), value: x.pct, text: x.pct + "%", sub: x.target ? "target " + x.target + "%" : undefined }))} max={Math.max(5, ...d.byDept.map((x: any) => x.pct))} marker={d.byDept.find((x: any) => x.target)?.target} markerLabel="Knitting reject target" /></div>
            </div>
          ) : (
            <>
              <Sub>By department</Sub>
              <Table head={["Department", "Rejected kg", "Rework kg", "Good kg packed", "Reject rate", "Target", "Entries"]}>
                {d.byDept.map((x: any) => <tr key={x.dept} className="border-t border-gray-100"><td className={td}>{p.deptName(x.dept)}</td><td className={tdn}>{fmtNum(x.kg, 1)}</td><td className={tdn}>{fmtNum(x.reworkKg || 0, 1)}</td><td className={tdn}>{fmtNum(x.goodKg, 1)}</td><td className={tdn}>{x.pct}%</td><td className={tdn}>{x.target ? x.target + "%" : "None set"}</td><td className={tdn}>{x.n}</td></tr>)}
              </Table>
              <Sub>By type</Sub>
              <Table head={["Reason", "Kg", "Entries"]}>{d.byReason.map((x: any) => <tr key={x.reason} className="border-t border-gray-100"><td className={td}>{x.reason}</td><td className={tdn}>{fmtNum(x.kg, 1)}</td><td className={tdn}>{x.n}</td></tr>)}</Table>
              <Sub>By day</Sub>
              <Table head={["Day", "Kg", "Entries"]}>{d.daily.map((x: any) => <tr key={x.day} className="border-t border-gray-100"><td className={td}>{x.day}</td><td className={tdn}>{fmtNum(x.kg, 1)}</td><td className={tdn}>{x.n}</td></tr>)}</Table>
              <Sub>By machine</Sub>
              <Table head={["Machine", "Kg", "Entries"]}>{d.byMachine.map((x: any) => <tr key={x.machine} className="border-t border-gray-100"><td className={td}>{x.machine}</td><td className={tdn}>{fmtNum(x.kg, 1)}</td><td className={tdn}>{x.n}</td></tr>)}</Table>
            </>
          )}
          <p className="mt-3 text-xs text-gray-500">Reject rate is rejected kg as a share of rejected plus good kg packed in the same range. Early in a run, or on a short range, the rate swings widely.</p>
        </>
      )}
    </Frame>
  );
}

// ---------------------------------------------------------------- overproduction
export function OverView(p: ViewProps) {
  const rep = useReport<any>("/reports/overproduction?" + qs(p, false)); const d = rep.data;
  const lines: any[] = useMemo(() => (d ? d.lines.filter((l: any) => !p.dept || l.dept === p.dept) : []), [d, p.dept]);
  const [price, setPrice] = useState<Record<string, number | null>>({});
  // shortcut: one request per product (at most 40), because the report does not carry prices; upgrade when the report returns a cost.
  useEffect(() => {
    const codes = [...new Set(lines.map((l) => l.productCode as string))].filter((c) => !(c in price)).slice(0, 40); if (!codes.length) return;
    let live = true;
    Promise.all(codes.map((c) => axApi<any>("/products/" + encodeURIComponent(c)).then((x) => [c, x.pricePerM ?? null] as const).catch(() => [c, null] as const))).then((r) => { if (live) setPrice((o) => ({ ...o, ...Object.fromEntries(r) })); });
    return () => { live = false; };
  }, [lines]); // eslint-disable-line react-hooks/exhaustive-deps
  const cost = (l: any) => (price[l.productCode] != null ? l.overM * (price[l.productCode] as number) : null);
  const total = lines.reduce((s, l) => s + (cost(l) || 0), 0);
  const csv: CsvSpec | null = d ? { name: "antex-overproduction", head: ["Order", "Customer", "Product", "Department", "Ordered m", "Made m", "Packed m", "Over m", "Over %", "Cost at selling price (R)"], rows: lines.map((l) => [l.orderNo, l.customer, l.productCode, p.deptName(l.dept), l.ordered, l.made, l.packed, l.overM, l.overPct, cost(l) === null ? "" : Math.round(cost(l) as number)]) } : null;
  return (
    <Frame rep={rep} csv={csv}>
      {d && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Order lines over" value={lines.length} />
            <Stat label="Metres over" value={fmtM(Math.round(lines.reduce((s, l) => s + l.overM, 0) * 10) / 10, 1)} />
            <Stat label="Cost at selling price" value={lines.some((l) => cost(l) !== null) ? fmtRand(total) : "No price set"} sub="Metres over x the price per metre, where a price is set" />
            <Stat label="Flagged" value={lines.filter((l) => l.flag).length} sub={"Over by more than " + d.warnPct + "%"} tone={lines.some((l) => l.flag) ? "bad" : "good"} />
          </div>
          {p.view === "chart" && lines.length > 0 && <div className="mb-4"><HBars labelW={190} rows={lines.slice(0, 12).map((l) => ({ label: l.orderNo + " line " + l.lineNo, value: l.overPct, text: l.overPct + "%", sub: fmtM(l.overM, 1) }))} /></div>}
          <Table head={["Order", "Customer", "Product", "Ordered", "Made", "Packed", "Over", "Over %", "Cost at selling price"]} empty="No order line has more made or packed than was ordered. The report looks at orders from the last 60 days.">
            {lines.map((l) => (
              <tr key={l.orderNo + l.lineNo} className="border-t border-gray-100">
                <td className={td}>{l.orderNo}<span className="text-gray-500"> line {l.lineNo}</span></td><td className={td}>{l.customer}</td><td className={td} title={l.productName}>{l.productCode}</td>
                <td className={tdn}>{fmtM(l.ordered)}</td><td className={tdn}>{fmtM(l.made)}</td><td className={tdn}>{fmtM(l.packed)}</td><td className={tdn}>{fmtM(l.overM, 1)}</td>
                <td className={tdn}>{l.overPct}%{l.flag ? <span className="ml-1 text-xs font-medium" style={{ color: RISK_COLOUR.late }}>Flagged</span> : null}</td>
                <td className={tdn}>{cost(l) === null ? <span className="text-gray-400">{l.productCode in price ? "No price set" : "..."}</span> : fmtRand(cost(l))}</td>
              </tr>
            ))}
          </Table>
        </>
      )}
    </Frame>
  );
}

// ---------------------------------------------------------------- output
export function OutputView(p: ViewProps) {
  const rep = useReport<any>("/reports/output?" + qs(p, false)); const d = rep.data;
  const depts = useMemo(() => (d ? [...new Set<string>(d.depts.map((x: any) => x.dept))].filter((k) => !p.dept || k === p.dept) : []), [d, p.dept]);
  const days = useMemo(() => (d ? [...new Set<string>(d.depts.filter((x: any) => !p.dept || x.dept === p.dept).map((x: any) => x.day))].sort() : []), [d, p.dept]);
  const get = (day: string, k: string) => d.depts.find((x: any) => x.day === day && x.dept === k)?.metres || 0;
  const csv: CsvSpec | null = d ? { name: "antex-output", head: ["Day", ...depts.map(p.deptName), "Total m"], rows: days.map((day) => [day, ...depts.map((k) => get(day, k)), depts.reduce((s, k) => s + get(day, k), 0)]) } : null;
  return (
    <Frame rep={rep} csv={csv}>
      {d && (
        <>
          {!days.length ? <p className="rounded border border-gray-200 bg-white p-3 text-sm text-gray-600">No output was recorded in this range.</p> : (
            <>
              {p.view === "chart" && <><Sub>Metres recorded each day, all departments shown</Sub><Columns rows={days.map((day) => ({ label: day.slice(5), value: depts.reduce((s, k) => s + get(day, k), 0), text: fmtNum(Math.round(depts.reduce((s, k) => s + get(day, k), 0))) }))} /></>}
              <Sub>Metres recorded by each department, each day</Sub>
              <Table head={["Day", ...depts.map(p.deptName), "Total"]}>
                {days.map((day) => <tr key={day} className="border-t border-gray-100"><td className={td}>{day}</td>{depts.map((k) => <td key={k} className={tdn}>{get(day, k) ? fmtNum(Math.round(get(day, k))) : ""}</td>)}<td className={tdn + " font-medium"}>{fmtNum(Math.round(depts.reduce((s, k) => s + get(day, k), 0)))}</td></tr>)}
              </Table>
            </>
          )}
          <Sub>Packed by each packer, each day</Sub>
          <Table head={["Day", "Packer", "Metres", "Units", "Boxes"]} empty="Nothing was packed in this range.">
            {d.packers.map((x: any) => <tr key={x.day + x.packer} className="border-t border-gray-100"><td className={td}>{x.day}</td><td className={td}>{x.packer}</td><td className={tdn}>{fmtNum(x.metres || 0)}</td><td className={tdn}>{x.units}</td><td className={tdn}>{x.boxes}</td></tr>)}
          </Table>
        </>
      )}
    </Frame>
  );
}

// ---------------------------------------------------------------- heads per machine
export function HeadsView(p: ViewProps) {
  const rep = useReport<any>("/reports/heads?" + qs(p, false)); const d = rep.data;
  const rows: any[] = useMemo(() => (d ? d.rows.filter((r: any) => !p.dept || p.machineDept(r.machine) === p.dept) : []), [d, p.dept]);
  const byMachine = useMemo(() => { const m = new Map<string, { w: number; u: number }>(); for (const r of rows) { if (r.util === null) continue; const g = m.get(r.machine) || { w: 0, u: 0 }; g.w += Math.max(1, r.minutes); g.u += r.util * Math.max(1, r.minutes); m.set(r.machine, g); } return [...m.entries()].map(([k, g]) => ({ machine: k, util: Math.round(g.u / g.w) })).sort((a, b) => a.util - b.util); }, [rows]);
  const csv: CsvSpec | null = d ? { name: "antex-heads", head: ["Machine", "Heads on machine", "Product", "Runs", "Average heads used", "Heads in use %", "Metres", "Minutes"], rows: rows.map((r) => [r.machine, r.machineHeads, r.productCode, r.runs, r.avgHeads, r.util, r.metres, r.minutes]) } : null;
  return (
    <Frame rep={rep} csv={csv}>
      {d && (
        <>
          <p className="mb-3 text-sm text-gray-600">How many of a machine's heads were in use while it ran. Head counts on weaving looms are estimates until confirmed (see Masters, machines).</p>
          {p.view === "chart" && byMachine.length > 0 && <div className="mb-4"><Sub>Heads in use, by machine (lowest first)</Sub><HBars max={100} rows={byMachine.slice(0, 15).map((m) => ({ label: m.machine, value: m.util, text: m.util + "%" }))} /></div>}
          <Table head={["Machine", "Heads on machine", "Product", "Runs", "Average heads used", "Heads in use", "Metres", "Minutes"]} empty="No multi-head machine ran in this range.">
            {rows.map((r) => <tr key={r.machine + r.productCode} className="border-t border-gray-100"><td className={td + " font-medium"}>{r.machine}</td><td className={tdn}>{r.machineHeads}</td><td className={td}>{r.productCode}</td><td className={tdn}>{r.runs}</td><td className={tdn}>{r.avgHeads}</td><td className={tdn}>{r.util === null ? "" : r.util + "%"}</td><td className={tdn}>{fmtNum(r.metres, 1)}</td><td className={tdn}>{fmtNum(r.minutes)}</td></tr>)}
          </Table>
        </>
      )}
    </Frame>
  );
}

// ---------------------------------------------------------------- run rates
const SOURCE: Record<string, string> = { default: "Department default (est.)", stopwatch: "Stopwatch", measured: "Measured", "": "Not set" };
export function RatesView(p: ViewProps) {
  const rep = useReport<any[]>("/reports/rates"); const d = rep.data;
  const rows = useMemo(() => (d || []).filter((r) => !p.dept || r.dept === p.dept), [d, p.dept]);
  const csv: CsvSpec | null = d ? { name: "antex-run-rates", head: ["Product", "Name", "Department", "Rate in product list m/min per head", "Source", "Measured m/min per head", "Runs", "Difference %", "Used for planning"], rows: rows.map((r) => [r.code, r.name, p.deptName(r.dept), r.setRate, r.source, r.measured, r.runs, r.diffPct, r.used ? "yes" : "no"]) } : null;
  return (
    <Frame rep={rep} csv={csv}>
      {d && (
        <>
          <p className="mb-3 text-sm text-gray-600">The speed in the product list against the speed measured from finished runs. A measured speed replaces the listed one once a product has enough runs. This report does not use the date range.</p>
          <Table head={["Product", "Department", "Listed speed", "Source", "Measured speed", "Runs", "Difference", "Used for planning"]} empty="No product has a measured run yet.">
            {rows.map((r) => (
              <tr key={r.code} className="border-t border-gray-100">
                <td className={td} title={r.name}>{r.code}</td><td className={td}>{p.deptName(r.dept)}</td><td className={tdn}>{r.setRate ?? "None"}</td><td className={td}>{SOURCE[r.source] ?? r.source}</td>
                <td className={tdn}>{Math.abs(r.diffPct ?? 0) > 500 ? <span title="The recorded run time looks too short to trust">Check run time</span> : r.measured}</td><td className={tdn}>{r.runs}</td>
                <td className={tdn}>{r.diffPct === null || Math.abs(r.diffPct) > 500 ? "" : (r.diffPct > 0 ? "+" : "") + r.diffPct + "%"}</td><td className={td}>{r.used ? "Yes" : "Not yet, needs more runs"}</td>
              </tr>
            ))}
          </Table>
          <p className="mt-2 text-xs text-gray-500">Speeds are metres a minute for one head.</p>
        </>
      )}
    </Frame>
  );
}

// ---------------------------------------------------------------- what one efficiency point is worth
export function ValueView(_p: ViewProps) {
  const rep = useReport<any>("/reports/value"); const d = rep.data;
  const csv: CsvSpec | null = d ? { name: "antex-efficiency-value", head: ["Points", "Value per year (R)"], rows: d.points.map((x: any) => [x.points, x.value]) } : null;
  return (
    <Frame rep={rep} csv={csv}>
      {d && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="One efficiency point is worth" value={fmtRand(d.pointValue) + " a year"} tone="good" />
            <Stat label="Minute rate" value={"R " + d.minuteRate} sub="Cost of one machine minute" />
            <Stat label="Uptime, last 28 days" value={d.last28.uptimePct + "%"} sub="Target 85%" />
            <Stat label="Lost time, last 28 days" value={fmtRand(d.last28.lostCost)} sub={minutesText(d.last28.lostMin) + ", about " + fmtRand(d.last28.annualised) + " a year"} />
          </div>
          <Card title="The working">
            <p className="text-sm">{d.machines} machines x {fmtNum(d.minPerMachineWeek)} minutes a week x {d.weeks} weeks x 1% x R {d.minuteRate} a minute = <strong>{fmtRand(d.pointValue)}</strong> a year for each point of efficiency.</p>
            <p className="mt-2 text-xs text-gray-500">The figures come from Masters, settings: machines counted, minutes per machine a week, weeks a year and the minute rate. {d.basis ? "The minute rate is " + d.basis + "." : ""}</p>
          </Card>
          <Sub>What more points are worth</Sub>
          <Table head={["Points gained", "Worth a year"]}>{d.points.map((x: any) => <tr key={x.points} className="border-t border-gray-100"><td className={td}>{x.points}</td><td className={tdn}>{fmtRand(x.value)}</td></tr>)}</Table>
          <p className="mt-3 text-xs text-gray-500">{d.note} This report does not use the date range.</p>
        </>
      )}
    </Frame>
  );
}

export const REPORTS: { key: string; label: string; View: (p: ViewProps) => ReactElement; noRange?: boolean; noDept?: boolean; noView?: boolean; help: string }[] = [
  { key: "uptime", label: "Uptime", View: UptimeView, help: "How much of the working time the machines ran, against the 85% target." },
  { key: "lost-time", label: "Lost time", View: LostView, help: "Stop reasons ranked by minutes, with the cost in rand." },
  { key: "rejects", label: "Rejects", View: RejectsView, help: "Rejected kilograms by day, type and department." },
  { key: "overproduction", label: "Overproduction", View: OverView, help: "Orders where more was made or packed than was ordered." },
  { key: "output", label: "Output", View: OutputView, help: "Metres recorded and packed each day." },
  { key: "heads", label: "Heads per machine", View: HeadsView, help: "How many heads of a machine were in use." },
  { key: "rates", label: "Run rates", View: RatesView, noRange: true, noView: true, help: "Listed speed against measured speed." },
  { key: "value", label: "Value of efficiency", View: ValueView, noRange: true, noDept: true, noView: true, help: "What one efficiency point is worth in rand." },
];
