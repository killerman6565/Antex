import { say } from "@/lib/words";
import { useMoney } from "../money";
import { useMemo, useState, type ReactElement, type ReactNode } from "react";
import { Link } from "wouter";
import { Card, Notice, Table } from "@/components/erp";
import { Stat, axApi, send, fmtM, fmtNum, fmtRand, minutesText, RISK_COLOUR, toneFor } from "../shared";
import { judge } from "@workspace/production-calc/antex";
import { AsAtStamp, Columns, CsvButton, HBars, Pareto, useReport, type CsvSpec } from "./kit";

// One component per report. Each asks the server for the range it was given, shows a chart or a table, and offers the table as a CSV file.
export type ViewProps = { from: string; to: string; dept: string; view: "chart" | "table"; deptName: (k: string) => string; machineDept: (code: string) => string };
const td = "p-2"; const tdn = "whitespace-nowrap p-2 text-right tabular-nums";
const qs = (p: ViewProps, withDept = true) => "from=" + p.from + "&to=" + p.to + (withDept && p.dept ? "&dept=" + encodeURIComponent(p.dept) : "");

function Frame({ rep, csv, csvLater, children }: { rep: { loading: boolean; err: string; at: string; reload: () => void }; csv: CsvSpec | null; csvLater?: () => Promise<CsvSpec>; children: ReactNode }) {
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><AsAtStamp at={rep.at} onRefresh={rep.reload} busy={rep.loading} /><CsvButton spec={csv} later={csvLater} /></div>
      <Notice>{rep.err}</Notice>
      {rep.loading && !rep.at ? <p className="text-sm text-gray-500" role="status">Loading...</p> : children}
    </div>
  );
}
const Sub = ({ children }: { children: ReactNode }) => <h2 className="mb-2 mt-5 text-xs font-semibold text-muted-foreground">{say(children)}</h2>;
const Word = ({ pct, target, warn }: { pct: number; target: number | null; warn?: number | null }) => {
  const v = target === null ? null : judge(pct, { value: target, warn: warn ?? null }, true);
  if (!v) return <span className="text-xs text-gray-500">No target</span>;
  const colour = { good: RISK_COLOUR.on_track, warn: RISK_COLOUR.at_risk, bad: RISK_COLOUR.late }[v];
  return <span className="inline-flex items-center gap-1.5 text-xs font-medium" style={{ color: colour }}><span className="inline-block h-2 w-2 rounded-full" style={{ background: colour }} />{{ good: "On target", warn: "Near target", bad: "Below target" }[v]}</span>;
};

// ---------------------------------------------------------------- uptime
export function UptimeView(p: ViewProps) {
  const rep = useReport<any>("/reports/uptime?" + qs(p)); const d = rep.data;
  const csv: CsvSpec | null = d ? { name: "antex-uptime", head: ["Machine", "Department", "Planned min", "Run min", "Stop min", "Off-standard min", "Uptime %", "Target %"], rows: d.machines.map((m: any) => [m.machine, p.deptName(m.dept), m.plannedMin, m.runMin, m.stopMin, m.offStdMin, m.uptimePct, m.target]) } : null;
  return (
    <Frame rep={rep} csv={csv}>
      {d && (d.total.plannedMin === 0 ? <p className="rounded-xl border border-gray-200 bg-white shadow-sm p-3 text-sm text-gray-600">There was no working time in this range yet (a weekend, or before the day started). Pick a longer range.</p> : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Uptime, all machines" value={d.total.uptimePct + "%"} sub={d.total.target === null ? "No target set" : "Target " + d.total.target + "%"} tone={toneFor(d.total.uptimePct, d.total.target === null ? null : { value: d.total.target, warn: d.total.warn })} />
            <Stat label="Planned time" value={minutesText(d.total.plannedMin)} sub="Working minutes, all machines" />
            <Stat label="Run time" value={minutesText(d.total.runMin)} />
            <Stat label="Off-standard time" value={minutesText(d.total.offStdMin)} sub="Power cuts and management stops, not counted against uptime" />
          </div>
          {p.view === "chart" ? (
            <>
              <Sub>By department, against the target line</Sub>
              <HBars rows={d.depts.map((x: any) => ({ label: x.name, value: x.uptimePct, text: x.uptimePct + "%" }))} max={100} marker={d.total.target ?? undefined} markerLabel={d.total.target === null ? undefined : "Target " + d.total.target + "%"} />
              <Sub>The ten machines with the lowest uptime</Sub>
              <HBars rows={d.machines.filter((m: any) => m.plannedMin > 0).slice(0, 10).map((m: any) => ({ label: m.machine + " " + p.deptName(m.dept), value: m.uptimePct, text: m.uptimePct + "%" }))} max={100} marker={d.total.target ?? undefined} labelW={190} />
            </>
          ) : (
            <>
              <Sub>By department</Sub>
              <Table head={["Department", "Machines", "Planned min", "Run min", "Stop min", "Off-standard min", "Uptime", "Against target"]} empty="No departments.">
                {d.depts.map((x: any) => <tr key={x.dept} className="border-t border-gray-100"><td className={td}>{x.name}</td><td className={tdn}>{x.machines}</td><td className={tdn}>{fmtNum(x.plannedMin)}</td><td className={tdn}>{fmtNum(x.runMin)}</td><td className={tdn}>{fmtNum(x.stopMin)}</td><td className={tdn}>{fmtNum(x.offStdMin)}</td><td className={tdn}>{x.uptimePct}%</td><td className={td}><Word pct={x.uptimePct} target={x.target} warn={x.warn} /></td></tr>)}
              </Table>
              <Sub>By machine, lowest first</Sub>
              <Table head={["Machine", "Department", "Planned min", "Run min", "Stop min", "Off-standard min", "Uptime", "Against target"]} empty="No machines.">
                {d.machines.map((m: any) => <tr key={m.machine} className="border-t border-gray-100"><td className={td + " font-medium"}>{m.machine}</td><td className={td}>{p.deptName(m.dept)}</td><td className={tdn}>{fmtNum(m.plannedMin)}</td><td className={tdn}>{fmtNum(m.runMin)}</td><td className={tdn}>{fmtNum(m.stopMin)}</td><td className={tdn}>{fmtNum(m.offStdMin)}</td><td className={tdn}>{m.uptimePct}%</td><td className={td}><Word pct={m.uptimePct} target={m.target} warn={m.warn} /></td></tr>)}
              </Table>
            </>
          )}
        </>
      ))}
    </Frame>
  );
}

// ---------------------------------------------------------------- changeovers
const SIZE_WORD: Record<string, string> = { small: "Small", medium: "Medium", big: "Big", restart: "Restart" };
const mins = (v: number | null) => (v === null ? "Cannot say" : fmtNum(v) + " min");
export function ChangeoverView(p: ViewProps) {
  const rep = useReport<any>("/reports/changeovers?" + qs(p)); const d = rep.data; const { money } = useMoney();
  const csv: CsvSpec | null = d ? { name: "antex-changeovers", head: ["Day", "Machine", "From", "To", "Size", "Waiting min", "Setting up min", "Total min", "Target min", "Setter", "Why it ran long", "Set-up rejects kg", ...(money ? ["Cost (R)"] : [])],
    rows: d.list.map((x: any) => [x.day, x.machine, x.from, x.to, SIZE_WORD[x.size] || x.size, x.waiting ?? "", x.setup ?? "", x.total, x.target ?? "", x.setter, x.reason, x.rejectKg, ...(money ? [x.cost ?? ""] : [])]) } : null;
  const groupRows = (rows: any[], name: (k: string) => string) => rows.map((x: any) => <tr key={x.key} className="border-t border-gray-100"><td className={td}>{name(x.key)}</td><td className={tdn}>{x.n}</td><td className={tdn}>{mins(x.avg)}</td><td className={tdn}>{mins(x.waiting)}</td><td className={tdn}>{mins(x.setup)}</td><td className={tdn}>{x.late}</td>{money && <td className={tdn}>{x.cost === null ? "Cannot say" : fmtRand(x.cost)}</td>}</tr>);
  const head = (first: string) => [first, "Changeovers", "Average", "Waiting", "Setting up", "Ran long", ...(money ? ["Cost"] : [])];
  return (
    <Frame rep={rep} csv={csv}>
      {d && (d.list.length === 0 ? <p className="rounded-xl border border-gray-200 bg-white shadow-sm p-3 text-sm text-gray-600">No changeovers were timed in this range. The clock starts when a job is finished on the tablet and the next one is planned on that machine.</p> : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Average changeover" value={mins(d.total.avg)} sub={d.total.n + " timed" + (d.total.restarts ? ", " + d.total.restarts + " restarts left out" : "")} />
            <Stat label="Of which waiting" value={mins(d.total.waiting)} sub="Before anyone started the set-up" />
            <Stat label="Of which setting up" value={mins(d.total.setup)} sub="Set-up to first good metre" />
            <Stat label="Ran long" value={String(d.total.late)} sub="Half as long again as the target" tone={d.total.late ? "bad" : undefined} />
          </div>
          <Sub>Machines, most time first</Sub><Table head={head("Machine")}>{groupRows(d.byMachine, (k) => k)}</Table>
          <Sub>By week (week starting)</Sub><Table head={head("Week")}>{groupRows(d.byWeek, (k) => k)}</Table>
          <Sub>By setter</Sub><Table head={head("Setter")}>{groupRows(d.bySetter, (k) => k)}</Table>
          <Sub>Each one</Sub>
          <Table head={["Day", "Machine", "From", "To", "Size", "Waiting", "Setting up", "Total", "Target", "Why it ran long"]}>
            {d.list.map((x: any) => <tr key={x.id} className="border-t border-gray-100"><td className={td}>{x.day}</td><td className={td}>{x.machine}</td><td className={td}>{x.from}</td><td className={td}>{x.to}</td><td className={td}>{SIZE_WORD[x.size] || x.size}</td><td className={tdn}>{mins(x.waiting)}</td><td className={tdn}>{mins(x.setup)}</td><td className={tdn + (x.late ? " font-semibold text-red-700" : "")}>{mins(x.total)}</td><td className={tdn}>{x.target ? x.target + " est." : ""}</td><td className={td}>{x.reason}</td></tr>)}
          </Table>
          <p className="mt-3 text-xs text-gray-500">Working minutes only: nights, closed days and breakdowns are left out. Waiting is a planning matter (setter, beam, yarn); setting up is a method matter.</p>
        </>
      ))}
    </Frame>
  );
}

// ---------------------------------------------------------------- lost time
export function LostView(p: ViewProps) {
  const rep = useReport<any>("/reports/lost-time?" + qs(p)); const d = rep.data; const { money } = useMoney();
  const csv: CsvSpec | null = d ? { name: "antex-lost-time", head: ["Reason", "Minutes", "Stops", "Share %", "Cumulative %", "Cost (R)", "Off standard"], rows: d.pareto.map((x: any) => [x.reason, x.minutes, x.count, x.pct, x.cumPct, x.cost, x.offStandard ? "yes" : "no"]) } : null;
  return (
    <Frame rep={rep} csv={csv}>
      {d && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Lost time" value={minutesText(d.totalMin)} />
            {money && <><Stat label="Cost of lost time" value={fmtRand(d.totalCost)} sub={"On " + d.counted + (d.uncostedMin ? "; " + fmtNum(d.uncostedMin) + " other minutes have no rate" : "")} tone={d.totalCost > 0 ? "warn" : undefined} />
            <Stat label="Cost over a year" value={fmtRand(d.annualCost)} sub="This range scaled to 365 days (an estimate)" /></>}
            <Stat label="Biggest reason" value={d.pareto[0]?.reason || "None"} sub={d.pareto[0] ? d.pareto[0].pct + "% of lost time" : undefined} />
          </div>
          {!d.pareto.length ? <p className="rounded-xl border border-gray-200 bg-white shadow-sm p-3 text-sm text-gray-600">No stops were recorded in this range.</p> : p.view === "chart" ? <Pareto rows={d.pareto.slice(0, 12)} /> : (
            <Table head={["Reason", "Minutes", "Stops", "Share", "Cumulative", "Cost"]}>
              {d.pareto.map((x: any) => <tr key={x.reason} className="border-t border-gray-100"><td className={td}>{x.reason}{x.offStandard ? <span className="ml-2 text-xs text-gray-500">off standard</span> : null}</td><td className={tdn}>{fmtNum(x.minutes)}</td><td className={tdn}>{x.count}</td><td className={tdn}>{x.pct}%</td><td className={tdn}>{x.cumPct}%</td><td className={tdn}>{fmtRand(x.cost)}</td></tr>)}
            </Table>
          )}
          {d.pareto.length > 0 && (
            <div className="mt-5 grid gap-4 lg:grid-cols-2">
              <Card title="By department"><Table head={["Department", "Minutes", "Cost"]}>{d.byDept.map((x: any) => <tr key={x.dept} className="border-t border-gray-100"><td className={td}>{x.name}</td><td className={tdn}>{fmtNum(x.minutes)}</td><td className={tdn}>{x.cost === null ? "No rate" : fmtRand(x.cost)}</td></tr>)}</Table></Card>
              <Card title="Machines losing the most"><Table head={["Machine", "Minutes", "Cost"]}>{d.byMachine.map((x: any) => <tr key={x.machine} className="border-t border-gray-100"><td className={td}>{x.machine}</td><td className={tdn}>{fmtNum(x.minutes)}</td><td className={tdn}>{x.cost === null ? "No rate" : fmtRand(x.cost)}</td></tr>)}</Table></Card>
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
  const csv: CsvSpec | null = d ? { name: "antex-rejects", head: ["Section", "Name", "Kg", "Entries", "Reject rate %", "Target %", "Running reject kg", "Set-up kg", "Made kg", "Metres covered %"], rows: [
    ...d.byDept.map((x: any) => ["Department", p.deptName(x.dept), x.kg, x.n, x.pct ?? "", x.target ?? "", x.runningKg, x.setupKg, x.madeKg, x.coveragePct]), ...d.byReason.map((x: any) => ["Reason", x.reason, x.kg, x.n, "", ""]),
    ...d.byMachine.map((x: any) => ["Machine", x.machine, x.kg, x.n, "", ""]), ...d.daily.map((x: any) => ["Day", x.day, x.kg, x.n, "", ""])] } : null;
  const knit = d?.byDept.find((x: any) => x.dept === "knitting");
  const over = d ? d.weekly.byMachine.filter((x: any) => x.over) : []; // the weekly kg target is checked for each machine
  return (
    <Frame rep={rep} csv={csv}>
      {d && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Rejected" value={fmtNum(d.totalKg, 1) + " kg"} sub={d.from + " to " + d.to} />
            <Stat label="Knitting reject rate" value={knit?.pct === null || knit?.pct === undefined ? "Cannot say yet" : knit.pct + "%"} sub={knit ? (knit.target === null ? "No target" : "Target " + knit.target + "%" + (knit.targetEst ? " est." : "")) + ", on " + knit.coveragePct + "% of metres" : "Nothing made in this range"} tone={knit?.pct === null || knit?.pct === undefined || knit.target === null ? undefined : knit.pct > knit.target ? "bad" : "good"} />
            <Stat label="Weekly target per machine" value={d.weekly.capKg === null ? "No target" : d.weekly.capKg + " kg"} sub={"Week from " + d.weekly.from} />
            <Stat label="Machines over the weekly cap" value={over.length ? over.map((x: any) => x.machine).join(", ") : "None"} tone={over.length ? "bad" : "good"} />
          </div>
          {!d.byDept.length ? <p className="rounded-xl border border-gray-200 bg-white shadow-sm p-3 text-sm text-gray-600">No rejects were recorded in this range.</p> : p.view === "chart" ? (
            <div className="grid gap-5 lg:grid-cols-2">
              <div><Sub>Kilograms rejected each day</Sub><Columns rows={d.daily.map((x: any) => ({ label: x.day.slice(5), value: x.kg, text: fmtNum(x.kg, 1) }))} /></div>
              <div><Sub>By type of reject (kg)</Sub><HBars rows={d.byReason.map((x: any) => ({ label: x.reason, value: x.kg, text: fmtNum(x.kg, 1) + " kg" }))} /></div>
              <div className="lg:col-span-2"><Sub>Reject rate by department</Sub>
                <HBars rows={d.byDept.filter((x: any) => x.pct !== null).map((x: any) => ({ label: p.deptName(x.dept), value: x.pct, text: x.pct + "%", sub: x.target ? "target " + x.target + "%" : undefined }))} max={Math.max(5, ...d.byDept.map((x: any) => x.pct || 0))} marker={d.byDept.find((x: any) => x.target !== null)?.target ?? undefined} markerLabel="Reject target" /></div>
            </div>
          ) : (
            <>
              <Sub>By department</Sub>
              <Table head={["Department", "Rejected kg", "Running kg", "Set-up kg", "Rework kg", "Made kg", "Reject rate", "Target", "Entries"]}>
                {d.byDept.map((x: any) => <tr key={x.dept} className="border-t border-gray-100"><td className={td}>{p.deptName(x.dept)}</td><td className={tdn}>{fmtNum(x.kg, 1)}</td><td className={tdn}>{fmtNum(x.runningKg, 1)}</td><td className={tdn}>{fmtNum(x.setupKg, 1)}</td><td className={tdn}>{fmtNum(x.reworkKg || 0, 1)}</td><td className={tdn}>{fmtNum(x.madeKg, 1)}</td><td className={tdn}>{x.pct === null ? "Cannot say yet" : x.pct + "%"}<div className="text-xs text-gray-500">on {x.coveragePct}% of metres</div></td><td className={tdn}>{x.target ? x.target + "%" : "None set"}</td><td className={tdn}>{x.n}</td></tr>)}
              </Table>
              <p className="mt-2 text-xs text-gray-500">Reject rate = running reject kg / kg made. Set-up rejects (before the job was set up or started) and rework are shown apart. Metres of products with no weight a metre are left out of both sides.{d.noWeight.length ? " No weight yet: " + d.noWeight.slice(0, 8).join(", ") + (d.noWeight.length > 8 ? " and " + (d.noWeight.length - 8) + " more" : "") + "." : ""}</p>
              <Sub>By type</Sub>
              <Table head={["Reason", "Kg", "Entries"]}>{d.byReason.map((x: any) => <tr key={x.reason} className="border-t border-gray-100"><td className={td}>{x.reason}</td><td className={tdn}>{fmtNum(x.kg, 1)}</td><td className={tdn}>{x.n}</td></tr>)}</Table>
              <Sub>By day</Sub>
              <Table head={["Day", "Kg", "Entries"]}>{d.daily.map((x: any) => <tr key={x.day} className="border-t border-gray-100"><td className={td}>{x.day}</td><td className={tdn}>{fmtNum(x.kg, 1)}</td><td className={tdn}>{x.n}</td></tr>)}</Table>
              <Sub>By machine</Sub>
              <Table head={["Machine", "Kg", "Entries"]}>{d.byMachine.map((x: any) => <tr key={x.machine} className="border-t border-gray-100"><td className={td}>{x.machine}</td><td className={tdn}>{fmtNum(x.kg, 1)}</td><td className={tdn}>{x.n}</td></tr>)}</Table>
            </>
          )}
          {d.weekly.byMachine.length > 0 && <><Sub>Week from {d.weekly.from} by machine, against the {d.weekly.capKg} kg weekly cap</Sub><Table head={["Machine", "Department", "Kg this week", "Against the cap"]}>{d.weekly.byMachine.filter((x: any, i: number) => x.over || i < 15).map((x: any) => <tr key={x.machine} className="border-t border-gray-100"><td className={td}>{x.machine}</td><td className={td}>{p.deptName(x.dept)}</td><td className={tdn}>{fmtNum(x.kg, 1)}</td><td className={td}>{x.over ? <span className="font-medium" style={{ color: RISK_COLOUR.late }}>Over the cap</span> : "Within the cap"}</td></tr>)}</Table>{d.weekly.byMachine.length > Math.max(15, over.length) && <p className="mt-1 text-xs text-gray-500">The {Math.max(15, over.length)} worst of {d.weekly.byMachine.length} machines with rejects this week. The CSV has every entry.</p>}</>}
        </>
      )}
    </Frame>
  );
}

// ---------------------------------------------------------------- overproduction
export function OverView(p: ViewProps) {
  const where = "/reports/overproduction?" + qs(p, false) + "&dept=" + encodeURIComponent(p.dept || "");
  const rep = useReport<any>(where); const d = rep.data;
  const lines: any[] = d?.lines || [];
  const cost = (l: any): number | null => (l.cost === undefined ? null : l.cost); // the report carries the cost (metres over times the product's price per metre)
  const csv: CsvSpec | null = d && d.lines_over ? { name: "antex-overproduction", head: ["Order", "Customer", "Product", "Department", "Ordered m", "Made m", "Packed m", "Over m", "Over %", "Cost at selling price (R)"], rows: [] } : null;
  const all = async () => ({ ...csv!, rows: (await axApi<{ lines: any[] }>(where + "&all=1")).lines.map((l) => [l.orderNo, l.customer, l.productCode, p.deptName(l.dept), l.ordered, l.made, l.packed, l.overM, l.overPct, cost(l)]) });
  return (
    <Frame rep={rep} csv={csv} csvLater={all}>
      {d && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Order lines over" value={d.lines_over} />
            <Stat label="Metres over" value={fmtM(d.totalOverM, 1)} />
            <Stat label="Cost at selling price" value={d.priced && d.totalCost !== undefined ? fmtRand(d.totalCost) : "No price set"} sub="Metres over x the price per metre, where a price is set" />
            <Stat label="Flagged" value={d.flagged} sub={"Over by more than " + d.warnPct + "%"} tone={d.flagged ? "bad" : "good"} />
          </div>
          {p.view === "chart" && lines.length > 0 && <div className="mb-4"><HBars labelW={190} rows={lines.slice(0, 12).map((l) => ({ label: l.orderNo + " line " + l.lineNo, value: l.overPct, text: l.overPct + "%", sub: fmtM(l.overM, 1) }))} /></div>}
          <Table head={["Order", "Customer", "Product", "Ordered", "Made", "Packed", "Over", "Over %", "Cost at selling price"]} empty="No order line has more made or packed than was ordered. The report looks at orders from the last 60 days.">
            {lines.map((l) => (
              <tr key={l.orderNo + l.lineNo} className="border-t border-gray-100">
                <td className={td}>{l.orderNo}<span className="text-gray-500"> line {l.lineNo}</span></td><td className={td}>{l.customer}</td><td className={td} title={l.productName}>{l.productCode}</td>
                <td className={tdn}>{fmtM(l.ordered)}</td><td className={tdn}>{fmtM(l.made)}</td><td className={tdn}>{fmtM(l.packed)}</td><td className={tdn}>{fmtM(l.overM, 1)}</td>
                <td className={tdn}>{l.overPct}%{l.flag ? <span className="ml-1 text-xs font-medium" style={{ color: RISK_COLOUR.late }}>Flagged</span> : null}</td>
                <td className={tdn}>{cost(l) === null ? <span className="text-muted-foreground">No price set</span> : fmtRand(cost(l))}</td>
              </tr>
            ))}
          </Table>
          {lines.length < d.lines_over ? <p className="mt-2 text-xs text-gray-500">The {lines.length} furthest over are shown. The download has all {d.lines_over}.</p> : null}
        </>
      )}
    </Frame>
  );
}

// ---------------------------------------------------------------- output
export function CountersView(p: ViewProps) {
  const rep = useReport<any>("/reports/counters?" + qs(p)); const d = rep.data;
  const csv: CsvSpec | null = d && d.machines.length ? { name: "antex-counters", head: ["Machine", "Jobs", "Counter m", "Scale m", "Counter against scale %"], rows: d.machines.map((m: any) => [m.machine, m.jobs, m.counterM, m.weighedM, m.pct]) } : null;
  return (
    <Frame rep={rep} csv={csv}>
      {d && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat label="Counters to check" value={d.flagged} sub={"Out by " + d.flagPct + "% or more"} tone={d.flagged ? "bad" : "good"} />
            <Stat label="Machines judged" value={d.machines.filter((m: any) => m.pct !== null).length} sub="Three finished, weighed jobs or more" />
            <Stat label="Jobs left out" value={d.unweighedJobs} sub="Something packed with no weight" />
          </div>
          <Table head={["Machine", "Jobs", "Counter says", "Scale says", "Counter against scale"]} empty="No finished job has been packed and weighed in this range.">
            {d.machines.map((m: any) => (
              <tr key={m.machine} className="border-t border-gray-100">
                <td className={td}>{m.machine}</td><td className={tdn}>{m.jobs}</td><td className={tdn}>{fmtM(m.counterM)}</td><td className={tdn}>{fmtM(m.weighedM)}</td>
                <td className={tdn}>{m.pct === null ? <span className="text-muted-foreground">Cannot say yet</span> : <>{m.pct > 0 ? "+" : ""}{fmtNum(m.pct, 1)}%{Math.abs(m.pct) >= d.flagPct ? <span className="ml-1 text-xs font-medium" style={{ color: RISK_COLOUR.late }}>Check</span> : null}</>}</td>
              </tr>
            ))}
          </Table>
          <p className="mt-2 text-xs text-gray-500">The scale side is what was packed, weighed, plus rejects and waste. A wrong weight a metre on a product would move every machine that made it, so check that first. Elastic measured under tension reads differently from elastic lying loose.</p>
        </>
      )}
    </Frame>
  );
}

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
          {!days.length ? <p className="rounded-xl border border-gray-200 bg-white shadow-sm p-3 text-sm text-gray-600">No output was recorded in this range.</p> : (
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
  const [take, setTake] = useState(60);
  const where = (more: string) => "/reports/rates?dept=" + encodeURIComponent(p.dept || "") + more;
  const rep = useReport<{ rows: any[]; total: number; suspect: number }>(where("&limit=" + take)); const d = rep.data;
  const rows = d?.rows || [];
  const csv: CsvSpec | null = d && d.total ? { name: "antex-run-rates", head: ["Product", "Name", "Department", "Rate in product list m/min per head", "Source", "Measured m/min per head", "Runs", "Difference %", "Used for planning"], rows: [] } : null;
  const all = async () => ({ ...csv!, rows: (await axApi<{ rows: any[] }>(where("&all=1"))).rows.map((r) => [r.code, r.name, p.deptName(r.dept), r.setRate, r.source, r.measured, r.runs, r.diffPct, r.used ? "yes" : "no"]) });
  return (
    <Frame rep={rep} csv={csv} csvLater={all}>
      {d && (
        <>
          <p className="mb-3 text-sm text-gray-600">The speed in the product list against the speed measured from finished runs. A measured speed (the middle one of the last ten runs, working minutes less stops) replaces the listed one once a product has enough runs. One more than twice or less than half the listed speed waits for somebody to say it is right. This report does not use the date range.</p>
          <Table head={["Product", "Department", "Listed speed", "Source", "Measured speed", "Runs", "Difference", "Used for planning"]} empty="No product has a measured run yet.">
            {rows.map((r) => (
              <tr key={r.code} className="border-t border-gray-100">
                <td className={td} title={r.name}>{r.code}</td><td className={td}>{p.deptName(r.dept)}</td><td className={tdn}>{r.setRate ?? "None"}</td><td className={td}>{SOURCE[r.source] ?? r.source}</td>
                <td className={tdn}>{Math.abs(r.diffPct ?? 0) > 500 ? <span title="The recorded run time looks too short to trust">Check run time</span> : r.measured}</td><td className={tdn}>{r.runs}</td>
                <td className={tdn}>{r.diffPct === null || Math.abs(r.diffPct) > 500 ? "" : (r.diffPct > 0 ? "+" : "") + r.diffPct + "%"}</td><td className={td}>{r.used ? (r.accepted ? "Yes, accepted" : "Yes") : r.suspect ? <span>No: far from the listed speed. <button type="button" className="text-primary underline" onClick={() => void axApi("/reports/rates/" + encodeURIComponent(r.code) + "/accept", send("POST", {})).then(rep.reload)}>It is right, use it</button></span> : "Not yet, needs more runs"}</td>
              </tr>
            ))}
          </Table>
          <p className="mt-2 text-xs text-gray-500">Speeds are metres a minute for one head. Showing {rows.length} of {d.total}: those waiting to be checked first, then the biggest differences. {rows.length < d.total ? <button type="button" className="text-primary underline" onClick={() => setTake(take + 40)}>Show more</button> : null}</p>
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
            <Stat label="One efficiency point is worth" value={fmtRand(d.pointValue) + " a year"} sub={fmtRand(d.pointWeek) + " a week, on " + d.counted} tone="good" />
            <Stat label="Minute rate" value={d.minuteRate === null ? "Cannot say" : "R " + d.minuteRate} sub="Cost of one machine minute" />
            <Stat label="Uptime of those machines, 28 days" value={d.uptimePct === null ? "Cannot say" : d.uptimePct + "%"} sub={d.target === null ? undefined : "Target " + d.target + "%"} />
            <Stat label="What the gap to target costs" value={d.gapCostWeek === null ? "Cannot say" : fmtRand(d.gapCostWeek) + " a week"} sub={d.gap === null ? undefined : d.gap + " points, " + fmtRand(d.gapCostYear) + " a year"} tone={d.gapCostWeek ? "warn" : "good"} />
          </div>
          <Card title="The working">
            {d.minuteRate === null ? <p className="text-sm">No machine is ticked "counts in the minute rate". Tick the machines the yearly cost covers, under Settings, Machines.</p> : <>
              <p className="text-sm">Minute rate: R {fmtNum(d.yearlyCost)} a year / ({fmtNum(d.weekMinutes)} machine minutes a week on {d.sharedMachines} machines x {d.weeks} weeks x {d.effPct}%) = <strong>R {d.minuteRate}</strong>.</p>
              <p className="mt-1 text-sm">One point: 1% of those minutes at that rate = <strong>{fmtRand(d.pointWeek)}</strong> a week, x {d.weeks} weeks = <strong>{fmtRand(d.pointValue)}</strong> a year.</p>
              {d.departments.map((x: any) => <p key={x.dept} className="mt-1 text-sm">{x.name} has its own rate: R {fmtNum(x.yearlyCost)} a year over {x.machines} machines = R {x.rate} a minute.</p>)}
            </>}
            <p className="mt-2 text-xs text-gray-500">Change the yearly cost, weeks and efficiency under Settings, General. Tick the machines it covers under Settings, Machines.</p>
          </Card>
          <Sub>What more points are worth</Sub>
          <Table head={["Points gained", "Worth a year"]}>{d.points.map((x: any) => <tr key={x.points} className="border-t border-gray-100"><td className={td}>{x.points}</td><td className={tdn}>{fmtRand(x.value)}</td></tr>)}</Table>
          <p className="mt-3 text-xs text-gray-500">{d.note} This report does not use the date range.</p>
        </>
      )}
    </Frame>
  );
}

// ---------------------------------------------------------------- yarn waste
// What the issued yarn became, as one bar: good product, rejects, waste weighed, not explained.
const PARTS = [["goodKg", "Good product", "#267a50"], ["rejectKg", "Rejects", "#d97706"], ["wasteKg", "Waste weighed", "#8a5a00"], ["unexplainedKg", "Not explained", "#c0392b"]] as const;
function Split({ label, b }: { label: string; b: any }) {
  const total = PARTS.reduce((s, [k]) => s + Math.max(0, b[k] || 0), 0);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <div className="w-32 shrink-0 text-sm">{label}</div>
      <div className="flex h-4 min-w-[180px] flex-1 overflow-hidden rounded bg-gray-100" role="img" aria-label={label + ": " + PARTS.map(([k, n]) => n + " " + fmtNum(b[k], 1) + " kg").join(", ")}>
        {total > 0 && PARTS.map(([k, n, c]) => (b[k] > 0 ? <div key={k} title={n + " " + fmtNum(b[k], 1) + " kg"} style={{ width: (b[k] / total) * 100 + "%", background: c }} /> : null))}
      </div>
      <div className="w-36 shrink-0 text-right text-sm tabular-nums">{b.pct === null ? "Cannot say" : b.pct + "% of " + fmtNum(b.netKg, 0) + " kg"}</div>
    </div>
  );
}
const Legend = () => <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">{PARTS.map(([k, n, c]) => <span key={k} className="inline-flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: c }} />{n}</span>)}</div>;

export function WasteView(p: ViewProps) {
  const rep = useReport<any>("/reports/waste?" + qs(p)); const d = rep.data;
  const rand = (x: number | null | undefined) => (x === null || x === undefined ? "" : fmtRand(x));
  const csv: CsvSpec | null = d ? { name: "antex-yarn-balance", head: ["Order", "Customer", "Product", "Department", "Jobs", "Machines", "Issued kg", "Returned kg", "Good kg", "Reject kg", "Waste kg", "Not explained kg", "Waste %"],
    rows: d.lines.map((x: any) => [x.orderNo, x.customer, x.product, p.deptName(x.dept), x.jobs, x.machines, x.issuedKg, x.returnedKg, x.goodKg, x.rejectKg, x.wasteKg, x.unexplainedKg, x.pct ?? ""]) } : null;
  return (
    <Frame rep={rep} csv={csv}>
      {d && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Not explained" value={d.lineCount ? fmtNum(d.total.unexplainedKg, 1) + " kg" : "Nothing to judge"} sub={d.total.cost !== null && d.total.cost !== undefined && d.lineCount ? "All yarn lost: " + rand(d.total.cost) : d.from + " to " + d.to} />
            <Stat label="Yarn waste, % of issued" value={d.pct === null ? "Cannot say" : d.pct + "%"} sub={d.lineCount + " finished order line" + (d.lineCount === 1 ? "" : "s")} tone={d.pct === null || d.targetPct === null ? undefined : d.pct > d.targetPct ? "bad" : "good"} />
            <Stat label="Issued, less returned" value={fmtNum(d.total.netKg, 0) + " kg"} sub={fmtNum(d.total.goodKg, 0) + " kg packed as good product"} />
            <Stat label={<>Target{d.targetEst && <span className="ml-1 text-xs text-amber-700">est.</span>}</>} value={d.targetPct === null ? "No target" : d.targetPct + "%"} sub="Set in Settings, Targets" />
          </div>
          {(d.waiting.length > 0 || d.noIssue > 0 || d.looseKg > 0) && (
            <p className="mb-3 rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
              {d.waiting.length > 0 && <>{d.waiting.length} finished line{d.waiting.length === 1 ? " is" : "s are"} not packed yet and not judged. </>}
              {d.noIssue > 0 && <>{d.noIssue} finished line{d.noIssue === 1 ? " has" : "s have"} no yarn issued in the system. </>}
              {d.looseKg > 0 && <>{fmtNum(d.looseKg, 1)} kg of waste was weighed with no job, so it is not counted against any job here.</>}
            </p>
          )}
          {!d.lineCount ? <p className="rounded-xl border border-gray-200 bg-white shadow-sm p-3 text-sm text-gray-600">No order line was finished, packed and had yarn issued to it in this range.</p> : p.view === "chart" ? (
            <div className="space-y-5">
              <div><Sub>Where the issued yarn went, by department</Sub><Legend /><div className="space-y-2">{d.byDept.map((x: any) => <Split key={x.dept} label={p.deptName(x.dept)} b={x} />)}</div></div>
              <div><Sub>The ten jobs with the most yarn not explained</Sub><Legend /><div className="space-y-2">{d.lines.slice(0, 10).map((x: any) => <Split key={x.lineId} label={x.orderNo + " " + x.machines} b={x} />)}</div></div>
              <div><Sub>Waste weighed at the machines, by type (kg)</Sub><HBars rows={d.byCategory.map((x: any) => ({ label: x.category, value: x.kg, text: fmtNum(x.kg, 1) + " kg" }))} /></div>
            </div>
          ) : (
            <>
              <Sub>By department</Sub>
              <Table head={["Department", "Net issued kg", "Good kg", "Reject kg", "Waste kg", "Not explained kg", "Waste %", "Target", "Rand"]}>
                {d.byDept.map((x: any) => <tr key={x.dept} className="border-t border-gray-100"><td className={td}>{p.deptName(x.dept)}</td><td className={tdn}>{fmtNum(x.netKg, 1)}</td><td className={tdn}>{fmtNum(x.goodKg, 1)}</td><td className={tdn}>{fmtNum(x.rejectKg, 1)}</td><td className={tdn}>{fmtNum(x.wasteKg, 1)}</td><td className={tdn}>{fmtNum(x.unexplainedKg, 1)}</td><td className={tdn + (x.over ? " font-semibold text-red-700" : "")}>{x.pct === null ? "Cannot say" : x.pct + "%"}</td><td className={tdn}>{x.target === null ? "" : x.target + "%"}</td><td className={tdn}>{rand(x.cost)}</td></tr>)}
              </Table>
              <Sub>By order line, most not explained first</Sub>
              <Table head={["Order", "Product", "Machines", "Net issued kg", "Not explained kg", "Waste %", "Rand"]}>
                {d.lines.map((x: any) => <tr key={x.lineId} className="border-t border-gray-100"><td className={td}><span className="font-medium">{x.orderNo}</span><div className="text-xs text-gray-500">{x.customer}</div></td><td className={td}>{x.product}</td><td className={td}>{x.machines}</td><td className={tdn}>{fmtNum(x.netKg, 1)}</td><td className={tdn}>{fmtNum(x.unexplainedKg, 1)}</td><td className={tdn}>{x.moreOut ? <span className="text-amber-800">More came out than went in. Check the piece weight or the issue.</span> : x.pct + "%"}</td><td className={tdn}>{rand(x.cost)}</td></tr>)}
              </Table>
              {d.materials.length > 0 && <><Sub>By yarn</Sub><Table head={["Yarn", "Net issued kg", "Share of not explained, est. kg", "Rand"]}>{d.materials.map((x: any) => <tr key={x.code} className="border-t border-gray-100"><td className={td}>{x.name}</td><td className={tdn}>{fmtNum(x.netKg, 1)}</td><td className={tdn}>{fmtNum(x.unexplainedKg, 1)}</td><td className={tdn}>{rand(x.cost)}</td></tr>)}</Table></>}
              {d.waiting.length > 0 && <><Sub>Finished, not packed yet</Sub><Table head={["Order", "Product", "Department", "Jobs"]}>{d.waiting.slice(0, 40).map((x: any) => <tr key={x.orderNo + x.jobs} className="border-t border-gray-100"><td className={td}>{x.orderNo}</td><td className={td}>{x.product}</td><td className={td}>{p.deptName(x.dept)}</td><td className={td}>{x.jobs}</td></tr>)}</Table></>}
              <Sub>Waste weighed at the machines, by week (Monday)</Sub><Table head={["Week starting", "Kg"]}>{d.byWeek.map((x: any) => <tr key={x.week} className="border-t border-gray-100"><td className={td}>{x.week}</td><td className={tdn}>{fmtNum(x.kg, 1)}</td></tr>)}</Table>
            </>
          )}
          <p className="mt-3 text-xs text-gray-500">{d.note}</p>
        </>
      )}
    </Frame>
  );
}

// ---------------------------------------------------------------- advanced: days of cover
export function CoverView(p: ViewProps) {
  const rep = useReport<any>("/materials/cover"); const d = rep.data; const rows: any[] = d ? d.rows.filter((r: any) => r.state !== "no_use").slice(0, 60) : [];
  const csv: CsvSpec | null = d ? { name: "antex-days-of-cover", head: ["Code", "Name", "Available kg", "Use a day kg", "Days of cover", "On order kg", "Lead days", "State", "Suggested kg"], rows: d.rows.map((r: any) => [r.code, r.name, r.available, r.kgPerDay, r.coverDays ?? "", r.onOrder, r.leadDays, r.state, r.suggestKg]) } : null;
  return (
    <Frame rep={rep} csv={csv}>
      {d && (
        <>
          <p className="mb-3 text-sm text-gray-600">Days of cover is the available kg divided by the daily use of the last {d.windowDays} days. The lowest cover is first. To order, use <Link href="/materials?tab=cover" className="text-primary underline">Raw materials, Cover and reorder</Link>.</p>
          <Table head={["Material", "Available", "Use a day", "Days of cover", "On order", "Lead time", "Suggested order"]} empty="No yarn has been used recently.">
            {rows.map((r) => <tr key={r.code} className="border-t border-gray-100"><td className={td}>{r.name}<div className="text-xs text-gray-500">{r.code}</div></td><td className={tdn}>{fmtNum(r.available, 0)} kg</td><td className={tdn}>{fmtNum(r.kgPerDay, 1)} kg</td><td className={tdn + (r.coverDays !== null && r.coverDays < r.leadDays ? " font-semibold text-red-700" : "")}>{r.coverDays === null ? "" : fmtNum(r.coverDays, 0)}</td><td className={tdn}>{r.onOrder ? fmtNum(r.onOrder, 0) + " kg" : ""}</td><td className={tdn}>{r.leadDays} days{r.leadEst ? " est." : ""}</td><td className={tdn}>{r.suggestKg ? fmtNum(r.suggestKg, 0) + " kg" : ""}</td></tr>)}
          </Table>
        </>
      )}
    </Frame>
  );
}

// ---------------------------------------------------------------- advanced: suppliers
export function SupplierView(_p: ViewProps) {
  const rep = useReport<any>("/purchasing/scorecard"); const d = rep.data;
  const csv: CsvSpec | null = d ? { name: "antex-supplier-scorecard", head: ["Supplier", "Orders", "Delivered", "On time %", "Right quantity %", "Avg days late", "Receipts", "Failed inspections", "Lead days set", "Lead days measured"], rows: d.rows.map((r: any) => [r.supplier, r.pos, r.delivered, r.onTimePct ?? "", r.quantityAccuracyPct ?? "", r.avgDaysLate ?? "", r.receipts, r.inspectionFails, r.leadDaysSet ?? "", r.leadDaysMeasured ?? ""]) } : null;
  return (
    <Frame rep={rep} csv={csv}>
      {d && <><p className="mb-3 text-sm text-gray-600">{d.note} Orders from {d.from} to {d.to}.</p>
        <Table head={["Supplier", "Orders", "Delivered", "On time", "Right quantity", "Days late (avg)", "Failed inspections"]} empty="No delivered orders yet.">
          {d.rows.map((r: any) => <tr key={r.supplier} className="border-t border-gray-100"><td className={td}>{r.supplier}</td><td className={tdn}>{r.pos}</td><td className={tdn}>{r.delivered}</td><td className={tdn}>{r.onTimePct === null ? "" : r.onTimePct + "%"}</td><td className={tdn}>{r.quantityAccuracyPct === null ? "" : r.quantityAccuracyPct + "%"}</td><td className={tdn}>{r.avgDaysLate ?? ""}</td><td className={tdn}>{r.inspectionFails} of {r.receipts}</td></tr>)}
        </Table></>}
    </Frame>
  );
}

// ---------------------------------------------------------------- advanced: cost
export function CostView(_p: ViewProps) {
  const rep = useReport<any>("/costing/products"); const d = rep.data; const mg = useReport<any>("/costing/margin"); const m = mg.data;
  const csv: CsvSpec | null = d ? { name: "antex-cost-per-metre", head: ["Code", "Name", "Yarn a metre", "Machine a metre", "Cost a metre", "Selling price", "Margin %"], rows: d.rows.map((r: any) => [r.code, r.name, r.yarnPerM, r.machinePerM, r.costPerM, r.pricePerM ?? "", r.marginPct ?? ""]) } : null;
  const R = (n: number | null) => (n === null || n === undefined ? "" : "R " + n.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 4 }));
  return (
    <Frame rep={rep} csv={csv}>
      {d && <>
        <p className="mb-3 text-sm text-gray-600">Cost per metre of products with a recipe, at the minute rate{d.minuteRate === null ? "" : " of R " + d.minuteRate + ", worked out over " + d.counted}. A department with no minute rate shows no machine cost. Details and quotes are under <Link href="/costing" className="text-primary underline">Costing</Link>. A cost marked est. rests on a default speed, assumed heads or a yarn with no price.</p>
        <Table head={["Product", "Yarn a metre", "Machine a metre", "Cost a metre", "Selling price", "Margin"]} empty="No product has a recipe yet.">
          {d.rows.map((r: any) => <tr key={r.code} className="border-t border-gray-100"><td className={td}>{r.name}<div className="text-xs text-gray-500">{r.code}</div></td><td className={tdn}>{R(r.yarnPerM)}{r.est.prices ? " est." : ""}</td><td className={tdn}>{r.machinePerM === null ? "Cannot say" : R(r.machinePerM)}{r.machinePerM !== null && (r.est.speed || r.est.heads) ? " est." : ""}</td><td className={tdn}>{R(r.costPerM)}</td><td className={tdn}>{R(r.pricePerM)}</td><td className={tdn}>{r.marginPct === null ? "" : r.marginPct + "%"}</td></tr>)}
        </Table>
        {m && m.rows.length > 0 && <><Sub>Margin by customer (finished jobs, {m.from} to {m.to})</Sub><Table head={["Customer", "Jobs", "Cost", "Revenue", "Margin"]}>{m.rows.map((r: any) => <tr key={r.customer} className="border-t border-gray-100"><td className={td}>{r.customer}</td><td className={tdn}>{r.jobs}{r.uncosted ? " (" + r.uncosted + " cannot be costed)" : ""}</td><td className={tdn}>{fmtRand(r.cost)}{r.est ? " est." : ""}</td><td className={tdn}>{r.revenue ? fmtRand(r.revenue) : ""}</td><td className={tdn}>{r.marginPct === null ? "" : r.marginPct + "%"}</td></tr>)}</Table></>}
      </>}
    </Frame>
  );
}

export const REPORTS: { key: string; label: string; View: (p: ViewProps) => ReactElement; noRange?: boolean; noDept?: boolean; noView?: boolean; help: string; advanced?: boolean; money?: boolean }[] = [
  { key: "uptime", label: "Uptime", View: UptimeView, help: "How much of the working time the machines ran, against the target in Settings." },
  { key: "lost-time", label: "Lost time", View: LostView, help: "Stop reasons ranked by minutes, with the cost in rand." },
  { key: "changeovers", label: "Changeovers", View: ChangeoverView, noView: true, help: "How long it takes from one job to the next: waiting against setting up, by machine and setter." },
  { key: "rejects", label: "Rejects", View: RejectsView, help: "Rejected kilograms by day, type and department." },
  { key: "overproduction", label: "Overproduction", View: OverView, help: "Orders where more was made or packed than was ordered." },
  { key: "output", label: "Output", View: OutputView, help: "Metres recorded and packed each day." },
  { key: "value", label: "Value of efficiency", View: ValueView, money: true, noRange: true, noDept: true, noView: true, help: "What one efficiency point is worth in rand." },
  { key: "waste", label: "Yarn waste", View: WasteView, help: "Where the issued yarn went: good product, rejects, waste, and what is not explained." },
  // advanced mode adds these
  { key: "counters", label: "Counters", View: CountersView, advanced: true, noView: true, help: "Each machine counter against the scale: the ones to have calibrated." },
  { key: "heads", label: "Heads per machine", View: HeadsView, advanced: true, help: "How many heads of a machine were in use." },
  { key: "rates", label: "Run rates", View: RatesView, advanced: true, noRange: true, noView: true, help: "Listed speed against measured speed." },
  { key: "cover", label: "Days of cover", View: CoverView, advanced: true, noRange: true, noDept: true, noView: true, help: "How long each yarn lasts at the recent rate of use." },
  { key: "supplier", label: "Suppliers", View: SupplierView, advanced: true, noRange: true, noDept: true, noView: true, help: "On time, right quantity and failed inspections for each supplier." },
  { key: "cost", label: "Cost", View: CostView, money: true, advanced: true, noRange: true, noDept: true, noView: true, help: "Cost per metre and margin by customer." },
];
