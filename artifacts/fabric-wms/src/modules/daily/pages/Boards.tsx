import { useState } from "react";
import { Link } from "wouter";
import { PageHead, Notice, Card, inputCls, useLoad } from "@/components/erp";
import { rootApi } from "@/lib/erpApi";
import { JobLink } from "@/components/JobLink";

// The three meeting boards. Each is one screen, in the order quality, cost, delivery, safety, people, built from yesterday's data.
const Tile = ({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) => <div className={"rounded border p-3 " + (tone || "border-gray-200 bg-white")}><div className="text-xs text-gray-500">{label}</div><div className="text-2xl font-semibold tabular-nums">{value}</div>{sub && <div className="text-xs text-gray-600">{sub}</div>}</div>;
const age = (m: number) => (m < 60 ? m + " min" : Math.floor(m / 60) + " h " + (m % 60) + " min");

function LineBoard() {
  const cfg = useLoad<any>(() => rootApi("/robot/config"), []);
  const lines: { id: string; name: string }[] = cfg.data ? cfg.data.lines : [];
  const [line, setLine] = useState("");
  const id = line || (lines[0] ? lines[0].id : "");
  const d = useLoad<any>(() => (id ? rootApi("/improve/boards/line/" + id) : Promise.resolve(null)), [id]);
  const b = d.data;
  return (
    <div data-testid="board-line">
      <div className="mb-3"><select className={inputCls + " !w-56"} value={id} onChange={(e) => setLine(e.target.value)} aria-label="Line">{lines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></div>
      <Notice>{d.err}</Notice>
      {b && (
        <div className="space-y-3">
          <div className="text-sm text-gray-600">{b.lineName}. Yesterday: {b.yesterday || "no scored day yet"}. Five minutes, in this order.</div>
          <div className="grid gap-3 md:grid-cols-5">
            <Tile label="Quality: rejects" value={b.quality.rejectPct === null ? "-" : b.quality.rejectPct + "%"} sub={b.quality.topDefect ? "Top defect: " + b.quality.topDefect[0] + " (" + b.quality.topDefect[1] + ")" : "Nothing checked"} />
            <Tile label="Cost: efficiency on standard" value={b.cost && b.cost.efficiencyOnStandard !== null ? b.cost.efficiencyOnStandard + "%" : "-"} sub={b.cost && b.cost.topLoss ? "Biggest loss: " + b.cost.topLoss.reason + ", " + b.cost.topLoss.minutes + " min" : ""} />
            <Tile label="Delivery: units" value={b.delivery ? b.delivery.units + " of " + b.delivery.targetUnits : "-"} sub={b.delivery ? "Job " + (b.delivery.order || "") : ""} />
            <Tile label="Today's target" value={b.today_.target !== null ? Math.round(b.today_.target) + " an hour" : "-"} sub={b.today_.garment} />
            <Tile label="People" value={b.people.absent.length + " away"} sub={"of " + b.people.crew + " on the crew"} tone={b.people.absent.length > 2 ? "border-amber-300 bg-amber-50" : undefined} />
          </div>
          <Card title="Next style change">{b.nextChange ? <div><div className="text-sm"><span className={"mr-2 inline-block h-3 w-3 rounded-full " + (b.nextChange.light === "green" ? "bg-green-500" : b.nextChange.light === "amber" ? "bg-amber-400" : "bg-red-600")} />Changes to <JobLink id={b.nextChange.orderId} no={b.nextChange.orderNo} /> on {b.nextChange.startDay}</div><ul className="mt-1 text-sm">{b.nextChange.checks.filter((c: any) => !c.ok).map((c: any) => <li key={c.key} className="text-red-700">{c.text}</li>)}{b.nextChange.checks.every((c: any) => c.ok) && <li className="text-green-700">Everything is ready.</li>}</ul></div> : <div className="text-sm text-gray-500">No change of style in the next three working days.</div>}</Card>
          <div className="grid gap-3 md:grid-cols-2">
            <Card title="Open calls for this line"><ul className="text-sm">{b.calls.map((c: any) => <li key={c.id}>{c.label} ({age(c.ageMinutes)}){c.note ? ": " + c.note : ""}</li>)}{b.calls.length === 0 && <li className="text-gray-500">None.</li>}</ul></Card>
            <Card title="Actions"><ul className="text-sm">{b.actions.map((a: any) => <li key={a.id}>{a.title} <span className="text-xs text-gray-500">{a.owner} {a.due}</span></li>)}{b.actions.length === 0 && <li className="text-gray-500">None.</li>}</ul></Card>
          </div>
          {b.people.absent.length > 0 && <Card title="Who is away today"><ul className="text-sm">{b.people.absent.map((p: any, i: number) => <li key={i}>{p.name}: {p.status}{p.reason ? " (" + p.reason + ")" : ""}</li>)}</ul></Card>}
        </div>
      )}
    </div>
  );
}

function FloorBoard() {
  const d = useLoad<any>(() => rootApi("/improve/boards/floor"), []); const b = d.data;
  return (
    <div data-testid="board-floor">
      <Notice>{d.err}</Notice>
      {b && (
        <div className="grid gap-3 lg:grid-cols-2">
          <Card title={"Lines behind their planning efficiency (" + b.behind.length + ")"}><ul className="text-sm">{b.behind.map((l: any) => <li key={l.lineId}>{l.name}: {l.efficiency}% against {l.planned}% planned</li>)}{b.behind.length === 0 && <li className="text-gray-500">Every line is within 5 points of plan.</li>}</ul></Card>
          <Card title={"Lines short of cut work (" + b.shortOfCutWork.length + ")"}><ul className="text-sm">{b.shortOfCutWork.map((l: any) => <li key={l.lineId}>{l.name}: {l.waiting} units waiting, a day is {l.dailyUnits}</li>)}{b.shortOfCutWork.length === 0 && <li className="text-gray-500">None.</li>}</ul></Card>
          <Card title={"Material shortages raised from the floor (" + b.shortages.length + ")"}><ul className="text-sm">{b.shortages.map((s: any, i: number) => <li key={i}><JobLink id={s.orderId} no={s.orderNo} />: {s.what}. {s.note}</li>)}{b.shortages.length === 0 && <li className="text-gray-500">None.</li>}</ul></Card>
          <Card title={"Machines down now (" + b.breakdowns.length + "), services overdue " + b.servicesOverdue}><ul className="text-sm">{b.breakdowns.map((m: any) => <li key={m.brNo}>{m.asset} ({m.type}) on {m.line}: {age(m.ageMinutes)}</li>)}{b.breakdowns.length === 0 && <li className="text-gray-500">None.</li>}</ul></Card>
          <Card title="Quality holds"><div className="text-sm">{b.qualityHolds.failedAudits} jobs held by a failed audit. {b.qualityHolds.openNcs} open non-conformances.</div></Card>
          <Card title="Critical path steps late, by owner"><ul className="text-sm">{b.lateSteps.map((s: any) => <li key={s.role}>{s.label}: {s.steps} steps</li>)}{b.lateSteps.length === 0 && <li className="text-gray-500">None late.</li>}</ul></Card>
          <Card title={"Calls: " + b.openCalls + " open, " + b.unansweredCalls + " not answered in time"}><Link href="~/calls" className="text-sm text-primary underline">Open the calls inbox</Link></Card>
          <Card title="Actions raised to this level"><ul className="text-sm">{b.actions.map((a: any) => <li key={a.id}>{a.title} <span className="text-xs text-gray-500">{a.owner} {a.due}</span></li>)}{b.actions.length === 0 && <li className="text-gray-500">None.</li>}</ul></Card>
        </div>
      )}
    </div>
  );
}

function SiteBoard() {
  const d = useLoad<any>(() => rootApi("/improve/boards/site"), []); const b = d.data;
  const T = (m: any, unit = "%") => (m && m.value !== null ? m.value + unit : "-");
  return (
    <div data-testid="board-site">
      <Notice>{d.err}</Notice>
      {b && (
        <div className="space-y-3">
          <div className="grid gap-3 md:grid-cols-3 lg:grid-cols-7">
            <Tile label="Days since the last incident" value={b.safety && b.safety.daysSinceLastIncident !== null ? String(b.safety.daysSinceLastIncident) : "-"} sub="Safety" />
            <Tile label="On time and in full" value={T(b.onTimeInFull)} />
            <Tile label="Jobs predicted late" value={String(b.jobsAtRisk.late)} sub={b.jobsAtRisk.atRisk + " at risk"} tone={b.jobsAtRisk.late > 0 ? "border-red-300 bg-red-50" : undefined} />
            <Tile label="Efficiency on standard" value={T(b.efficiency)} />
            <Tile label="Quality" value={b.quality ? b.quality.headline.value + " " + (b.quality.headline.unit || "") : "-"} sub={b.quality ? b.quality.headline.label : ""} />
            <Tile label="Cash in stock" value={b.stock ? "R " + Number(b.stock.headline.value).toLocaleString("en-ZA") : "-"} />
            <Tile label="Cash cycle" value={b.cashCycle && b.cashCycle.cycleDays !== null ? b.cashCycle.cycleDays + " days" : "-"} sub={b.cashCycle ? "paid in " + (b.cashCycle.daysToGetPaid ?? "-") + ", stock " + (b.cashCycle.daysOfStock ?? "-") + ", we pay in " + (b.cashCycle.daysToPay ?? "-") : ""} />
            <Tile label="Receivables late" value={b.receivables ? "R " + Number(b.receivables.headline.value).toLocaleString("en-ZA") : "-"} />
          </div>
          <Card title="The three problems that matter most"><ol className="list-decimal pl-5 text-sm">{b.topProblems.map((p: any, i: number) => <li key={i}><Link href={"~" + p.link} className="text-primary underline">{p.what}</Link> <span className="text-xs text-gray-500">Owner: {p.owner}</span></li>)}{b.topProblems.length === 0 && <li className="list-none text-gray-500">Nothing stands out.</li>}</ol></Card>
        </div>
      )}
    </div>
  );
}

export default function Boards() {
  const [level, setLevel] = useState<1 | 2 | 3>(2);
  return (
    <div className="p-4 md:p-6" data-testid="boards">
      <PageHead title="Meeting boards" sub="Built from yesterday's data, each on one screen: the line (supervisor, five minutes), the floor (manager, ten minutes, exceptions first) and the site (executive)." />
      <div className="mb-4 inline-flex overflow-hidden rounded border border-gray-300">{([[1, "1 The line"], [2, "2 The floor"], [3, "3 The site"]] as [1 | 2 | 3, string][]).map(([n, l]) => <button key={n} onClick={() => setLevel(n)} data-testid={"level-" + n} className={"px-4 py-2 text-sm " + (level === n ? "bg-primary text-primary-foreground" : "bg-white hover:bg-gray-50")}>{l}</button>)}</div>
      {level === 1 && <LineBoard />}{level === 2 && <FloorBoard />}{level === 3 && <SiteBoard />}
    </div>
  );
}
