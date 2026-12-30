import { Link } from "wouter";
import { fmtNum, fmtRand, useLookups, targetOf } from "../shared";
import { HBars } from "../reports/kit";
import { DashPage, Insights, Kpi, KpiGrid, Panel, get, pct, plural, toneVs, type InsightItem } from "./kit";

// Shop floor view: what the machines are doing right now, the last 7 days of uptime and lost time, and the maintenance picture from Care.
async function load() {
  const [tv, up, lost, calls, care, due, spares] = await Promise.all([
    get<any>("/tv"), get<any>("/reports/uptime"), get<any>("/reports/lost-time"), get<any>("/calls/open"), get<any>("/care/overview"), get<any[]>("/care/services/due"), get<any[]>("/care/spares"),
  ]);
  if (![tv, up, lost, calls, care].some(Boolean)) throw new Error("No numbers came back from the server.");
  return { tv, up, lost, calls, care, due: due || null, spares: spares || null };
}

export default function Floor() {
  const { deptName, lookups } = useLookups();
  return (
    <DashPage title="Shop floor dashboard" sub="Machines right now, and the last 7 days of uptime, stops and breakdowns." load={load}>
      {(d) => {
        const machines: any[] = d.tv?.machines || [];
        const n = (s: string) => machines.filter((m) => m.state === s).length;
        const stoppedNow = n("stopped") + n("down"); const running = d.tv?.kpis?.running ?? n("running");
        const tgt = targetOf(lookups, "uptime_pct"); const target = tgt?.value ?? null;
        const today = d.tv?.kpis?.uptimeToday; const week = d.up?.total?.plannedMin ? d.up.total.uptimePct : null;
        const stops = machines.filter((m) => m.stop).sort((a, b) => b.stop.minutes - a.stop.minutes);
        const callCount = d.calls?.count ?? null; const escalated = d.calls?.red ?? 0;
        const topLost = d.lost?.pareto?.[0]; const byMachine: any[] = d.lost?.byMachine || [];
        const c = d.care; const overdue = (d.due || []).filter((x) => x.state === "overdue"); const soon = (d.due || []).filter((x) => x.state === "soon");
        const low = (d.spares || c?.spares || []).filter((x: any) => x.low); const repeat: any[] = c?.repeat || [];
        const worstUp = [...(d.up?.machines || [])].sort((a: any, b: any) => a.uptimePct - b.uptimePct).slice(0, 8);

        const insights: InsightItem[] = [];
        if (stops[0]) insights.push({ tone: stops[0].stop.minutes > 120 ? "bad" : "warn", text: `${stops[0].code} has been stopped for ${fmtNum(stops[0].stop.minutes, 0)} minutes: ${stops[0].stop.reason}.` + (stops.length > 1 ? ` ${plural(stops.length - 1, "other machine")} also stopped.` : ""), href: "/tv" });
        if (callCount) insights.push({ tone: escalated ? "bad" : "warn", text: `${plural(callCount, "help call")} open` + (escalated ? `, ${escalated} escalated to a manager` + (d.calls.calls?.find((x: any) => x.escalated) ? ` (${d.calls.calls.find((x: any) => x.escalated).machine}, waiting ${fmtNum(d.calls.calls.find((x: any) => x.escalated).waitingMin, 0)} minutes).` : ".") : "."), href: "/care/calls" });
        else if (d.calls) insights.push({ tone: "good", text: "No help calls are open.", href: "/care/calls" });
        if (week !== null) insights.push({ tone: toneVs(week, tgt), text: `Uptime over the last 7 days is ${pct(week, 1)}` + (target === null ? "." : ` against the ${target}% target.`) + (worstUp[0] ? ` ${worstUp[0].machine} is lowest at ${pct(worstUp[0].uptimePct, 1)}.` : ""), href: "/reports/uptime" });
        if (topLost && d.lost.totalMin) insights.push({ tone: "warn", text: `${topLost.reason} cost ${fmtNum(topLost.minutes, 0)} minutes this week, ${pct(topLost.pct, 0)} of all lost time (${fmtRand(d.lost.totalCost)} in total).`, href: "/reports/lost-time" });
        if (byMachine.length) insights.push({ tone: "info", text: `The worst three machines for lost time are ${byMachine.slice(0, 3).map((x) => `${x.machine} (${fmtNum(x.minutes, 0)} min)`).join(", ")}.`, href: "/reports/lost-time" });
        if (overdue.length) insights.push({ tone: "bad", text: `${plural(overdue.length, "service")} overdue, starting with ${overdue[0].machine} (${overdue[0].name}, ${fmtNum(Math.abs(overdue[0].left), 0)} days late).`, href: "/care" });
        else if (soon.length) insights.push({ tone: "warn", text: `${plural(soon.length, "service")} due soon, the first on ${soon[0].machine}.`, href: "/care" });
        if (repeat.length) insights.push({ tone: "warn", text: `${repeat[0].machine} keeps breaking: ${repeat[0].count} breakdowns in ${c.days} days, ${fmtNum(repeat[0].minutes, 0)} minutes down.`, href: "/care" });
        if (low.length) insights.push({ tone: "warn", text: `${plural(low.length, "spare")} below minimum: ${low.slice(0, 3).map((x: any) => x.name).join(", ")}${low.length > 3 ? " and more" : ""}.`, href: "/care/spares" });
        if (c?.breakdowns) insights.push({ tone: c.mttrMin > 180 ? "warn" : "info", text: `${plural(c.breakdowns, "breakdown")} in ${c.days} days, ${fmtNum(c.hoursDown, 1)} hours down, ${fmtNum(c.mttrMin, 0)} minutes to repair on average.`, href: "/care" });

        return (
          <>
            <KpiGrid cols={6}>
              <Kpi label="Running now" value={d.tv ? running + " of " + machines.length : "-"} sub={d.tv ? `${stoppedNow} stopped or down, ${n("idle")} idle` : undefined} tone={d.tv ? (stoppedNow ? "warn" : "good") : undefined} href="/tv" />
              <Kpi label="Uptime today" value={today !== undefined && today !== null ? pct(today, 1) : "-"} tone={today !== undefined && today !== null ? toneVs(today, tgt) : undefined} target={target === null ? undefined : target + "%"} href="/reports/uptime" />
              <Kpi label="Uptime, 7 days" value={pct(week, 1)} tone={week !== null ? toneVs(week, tgt) : undefined} target={target === null ? undefined : target + "%"} href="/reports/uptime" />
              <Kpi label="Help calls open" value={callCount ?? "-"} sub={callCount !== null ? escalated + " escalated" : undefined} tone={callCount === null ? undefined : escalated ? "bad" : callCount ? "warn" : "good"} href="/care/calls" />
              {c ? <Kpi label="Breakdowns" value={c.breakdowns} sub={`${fmtNum(c.hoursDown, 1)} h down, repair ${fmtNum(c.mttrMin, 0)} min, ${fmtNum(c.mtbfHours, 0)} h between`} tone={c.breakdowns ? "warn" : "good"} href="/care" /> : null}
              {d.due ? <Kpi label="Services overdue" value={overdue.length} sub={soon.length + " due soon, " + low.length + " spares low"} tone={overdue.length ? "bad" : soon.length ? "warn" : "good"} href="/care" /> : null}
            </KpiGrid>

            <Insights items={insights} />

            <div className="grid gap-4 lg:grid-cols-2">
              <Panel title="Longest current stops" sub="Machines stopped right now, longest first.">
                {stops.length ? (
                  <table className="w-full text-sm"><tbody>
                    {stops.slice(0, 8).map((m) => (
                      <tr key={m.code} className="border-b border-gray-100 last:border-0">
                        <td className="py-1.5 pr-2 font-medium"><Link href="/tv" className="hover:underline">{m.code}</Link><span className="ml-1 text-xs text-gray-500">{deptName(m.dept)}</span></td>
                        <td className="px-2 text-gray-700">{m.stop.reason}</td>
                        <td className="px-2 text-right tabular-nums font-semibold text-red-700">{fmtNum(m.stop.minutes, 0)} min</td>
                      </tr>
                    ))}
                  </tbody></table>
                ) : <p className="py-6 text-center text-sm text-gray-500">No machine is stopped right now.</p>}
              </Panel>
              <Panel title="Lowest uptime machines" sub={"Last 7 days." + (target === null ? "" : " The line marks the " + target + "% target.")}>
                {worstUp.length ? <HBars rows={worstUp.map((m: any) => ({ label: m.machine, value: m.uptimePct, text: pct(m.uptimePct, 1), colour: target === null || m.uptimePct >= target ? "#006600" : "#CC0000" }))} max={100} marker={target ?? undefined} markerLabel={target === null ? undefined : target + "%"} labelW={110} /> : <p className="py-6 text-center text-sm text-gray-500">No uptime recorded yet.</p>}
              </Panel>
              <Panel title="Biggest causes of lost time" sub="Minutes lost over the last 7 days.">
                {(d.lost?.pareto || []).length ? <HBars rows={d.lost.pareto.slice(0, 6).map((p: any) => ({ label: p.reason, value: p.minutes, text: fmtNum(p.minutes, 0) + " min", colour: "#d97706" }))} labelW={150} /> : <p className="py-6 text-center text-sm text-gray-500">No stops recorded this week.</p>}
              </Panel>
              <Panel title="Lost time by machine" sub="The worst machines, minutes lost over the last 7 days.">
                {byMachine.length ? <HBars rows={byMachine.slice(0, 6).map((m) => ({ label: m.machine, value: m.minutes, text: fmtNum(m.minutes, 0) + " min", colour: "#d97706" }))} labelW={110} /> : <p className="py-6 text-center text-sm text-gray-500">No stops recorded this week.</p>}
              </Panel>
            </div>
          </>
        );
      }}
    </DashPage>
  );
}
