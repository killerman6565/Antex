import { fmtM, fmtNum, fmtRand, useLookups, targetOf } from "../shared";
import { Columns, HBars } from "../reports/kit";
import { DashPage, Insights, Kpi, KpiGrid, Panel, get, pct, plural, toneVs, type InsightItem } from "./kit";

// Performance view: what an hour of machine time is worth, where uptime is lost, what it costs, and which jobs earn or lose money.
// What a point of uptime is worth comes from /reports/value, the one place that works it out.
async function load() {
  const [up, lost, val, waste, over, out, margin, jobs, lk, home] = await Promise.all([
    get<any>("/reports/uptime"), get<any>("/reports/lost-time"), get<any>("/reports/value"), get<any>("/reports/waste"), get<any>("/reports/overproduction"),
    get<any>("/reports/output"), get<any>("/costing/margin"), get<any>("/costing/jobs"), get<any>("/lookups"), get<any>("/home"),
  ]);
  if (![up, lost, val, waste, over, out, margin, jobs].some(Boolean)) throw new Error("No numbers came back from the server.");
  return { up, lost, val, waste, over, out, margin, jobs, lk, home };
}

export default function Performance() {
  const { deptName } = useLookups();
  return (
    <DashPage title="Performance dashboard" sub="Uptime, the cost of stops and waste, output and job margins. Uptime and stops cover the last 7 days." load={load}>
      {(d) => {
        const tgt = targetOf(d.lk, "uptime_pct"); const target = tgt?.value ?? null;
        const rate: number | null = d.val?.minuteRate ?? d.lost?.minuteRate ?? null; const tot = d.up?.total;
        const pointYear = d.val?.pointValue ?? null; const counted: string = d.val?.counted ?? "";
        const depts: any[] = (d.up?.depts || []).filter((x: any) => x.plannedMin > 0).sort((a: any, b: any) => a.uptimePct - b.uptimePct); const worst = depts[0];
        const top = d.lost?.pareto?.[0]; const topDept = [...(d.lost?.byDept || [])].sort((a: any, b: any) => b.cost - a.cost)[0]; const topMachine = d.lost?.byMachine?.[0];
        const wasteKg = d.waste?.loggedKg; const topWaste = d.waste?.byCategory?.[0]; const overCost = d.over?.totalCost; const overM = d.over?.totalOverM;
        // output by day, summed over departments, newest 7 days
        const byDay = new Map<string, number>(); for (const r of d.out?.depts || []) byDay.set(r.day, (byDay.get(r.day) || 0) + (r.metres || 0));
        const days = [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-7); const outTotal = days.reduce((a, x) => a + x[1], 0);
        const mrows: any[] = d.margin?.rows || []; const mCost = mrows.reduce((a, r) => a + (r.costPriced ?? 0), 0); const mRev = mrows.reduce((a, r) => a + r.revenue, 0);
        const marginPct = mRev > 0 ? ((mRev - mCost) / mRev) * 100 : null; const lowMargin = [...mrows].filter((r) => r.revenue > 0).sort((a, b) => a.marginPct - b.marginPct)[0];
        const jrows: any[] = (d.jobs?.rows || []).filter((j: any) => j.variance !== null && j.variance !== undefined && j.quotedTotal > 0);
        const overQuote = jrows.filter((j) => j.variance > 0).sort((a, b) => b.variance - a.variance);

        const insights: InsightItem[] = [];
        if (tot) insights.push({ tone: toneVs(tot.uptimePct, tgt), text: `Factory uptime is ${pct(tot.uptimePct, 1)}` + (target === null ? "." : ` against ${target}%.`) + (d.val?.gapCostWeek ? ` On the ${counted}, closing the ${fmtNum(d.val.gap, 1)} point gap is worth about ${fmtRand(d.val.gapCostWeek)} a week.` : ""), href: "/reports/uptime" });
        if (worst && target !== null && worst.uptimePct < target) insights.push({ tone: toneVs(worst.uptimePct, tgt), text: `${worst.name} is the weakest department at ${pct(worst.uptimePct, 1)} uptime, ${fmtNum(target - worst.uptimePct, 1)} points short.`, href: "/reports/uptime" });
        if (d.lost?.totalMin) insights.push({ tone: "warn", text: `Stops cost ${fmtRand(d.lost.totalCost)} this week (${fmtNum(d.lost.totalMin, 0)} minutes), about ${fmtRand(d.lost.annualCost)} a year at this pace.`, href: "/reports/lost-time" });
        if (top && d.lost?.totalMin) insights.push({ tone: "warn", text: `${top.reason} is the biggest cause of lost time: ${fmtNum(top.minutes, 0)} minutes, ${pct(top.pct, 0)} of all stops, costing ${fmtRand(top.cost)}.`, href: "/reports/lost-time" });
        if (topMachine && topMachine.minutes) insights.push({ tone: "info", text: `${topMachine.machine} lost the most time of any machine: ${fmtNum(topMachine.minutes, 0)} minutes, ${fmtRand(topMachine.cost)}.`, href: "/reports/lost-time" });
        if (overCost) insights.push({ tone: "warn", text: `Overproduction put ${fmtM(overM)} over order, costing ${fmtRand(overCost)}.`, href: "/reports/overproduction" });
        else if (d.over) insights.push({ tone: "good", text: "No order was run over its quantity.", href: "/reports/overproduction" });
        if (wasteKg && topWaste) insights.push({ tone: "info", text: `${fmtNum(wasteKg, 1)} kg of yarn waste logged this week. ${topWaste.category} leads with ${fmtNum(topWaste.kg, 1)} kg.`, href: "/reports/waste" });
        if (overQuote.length) insights.push({ tone: "warn", text: `${plural(overQuote.length, "job")} ran over the quoted cost. ${overQuote[0].no} for ${overQuote[0].customer} is ${fmtRand(overQuote[0].variance)} over (${pct(overQuote[0].variancePct, 0)}).`, href: "/costing" });
        if (lowMargin && lowMargin.marginPct < 15) insights.push({ tone: lowMargin.marginPct < 0 ? "bad" : "warn", text: `${lowMargin.customer} has the thinnest margin at ${pct(lowMargin.marginPct, 1)} over ${plural(lowMargin.jobs, "job")}.`, href: "/costing" });
        if (topDept && topDept.cost && pointYear) insights.push({ tone: "info", text: `The biggest lever is ${topDept.name}: it lost ${fmtRand(topDept.cost)} to stops this week. Each uptime point on the ${counted} is worth about ${fmtRand(pointYear)} a year.`, href: "/reports/lost-time" });

        return (
          <>
            <KpiGrid cols={6}>
              {tot && <Kpi label="Uptime" value={pct(tot.uptimePct, 1)} tone={toneVs(tot.uptimePct, tgt)} target={target === null ? undefined : target + "%"} href="/reports/uptime" />}
              {rate !== null && <Kpi label="Minute rate" value={"R " + fmtNum(rate, 2)} sub={pointYear ? "1 point on " + counted + " = " + fmtRand(pointYear) + " a year" : undefined} href="/reports/value" />}
              {d.lost && <Kpi label="Lost time cost" value={fmtRand(d.lost.totalCost)} sub={fmtNum(d.lost.totalMin, 0) + " min, " + fmtRand(d.lost.annualCost) + " a year"} tone={d.lost.totalCost ? "warn" : "good"} href="/reports/lost-time" />}
              {d.waste && <Kpi label="Yarn waste" value={fmtNum(wasteKg || 0, 1) + " kg"} sub={d.over ? "Overproduction " + fmtRand(overCost || 0) : undefined} tone={wasteKg ? "warn" : "good"} href="/reports/waste" />}
              {days.length > 0 && <Kpi label="Output, 7 days" value={fmtM(outTotal)} sub={fmtM(outTotal / days.length) + " a day"} href="/reports/output" />}
              {marginPct !== null && <Kpi label="Job margin" value={pct(marginPct, 1)} sub={fmtRand(mRev - mCost) + " on " + fmtRand(mRev)} tone={marginPct < 0 ? "bad" : marginPct < 15 ? "warn" : "good"} href="/costing" />}
            </KpiGrid>

            <Insights items={insights} />

            <div className="grid gap-4 lg:grid-cols-2">
              <Panel title="Uptime by department" sub={target === null ? "No uptime target set." : "The line marks the " + target + "% factory target."}>
                {depts.length ? <HBars rows={depts.map((x) => ({ label: deptName(x.dept) || x.name, value: x.uptimePct, text: pct(x.uptimePct, 1), colour: (x.target ?? target) === null || x.uptimePct >= (x.target ?? target) ? "#006600" : "#CC0000" }))} max={100} marker={target ?? undefined} markerLabel={target === null ? undefined : target + "%"} labelW={110} /> : <p className="py-6 text-center text-sm text-gray-500">No planned machine time recorded yet.</p>}
              </Panel>
              <Panel title="Output by day" sub="Metres made, all departments.">
                {days.length ? <Columns rows={days.map(([day, m]) => ({ label: day.slice(5), value: m, text: fmtNum(m, 0) }))} /> : <p className="py-6 text-center text-sm text-gray-500">No output recorded yet.</p>}
              </Panel>
            </div>
          </>
        );
      }}
    </DashPage>
  );
}
