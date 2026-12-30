import { fmtNum, useLookups, toneFor } from "../shared";
import { HBars } from "../reports/kit";
import { DashPage, Insights, Kpi, KpiGrid, Panel, get, pct, plural, type InsightItem } from "./kit";

// Quality view: first-pass quality, rejects, holds, NCRs, complaints and checks, plus where the rejects come from.
// Checks due are asked per running machine because the server only answers one machine at a time.
async function load() {
  const [q, rej, tv] = await Promise.all([get<any>("/quality/overview"), get<any>("/reports/rejects"), get<any>("/tv")]);
  if (![q, rej].some(Boolean)) throw new Error("No numbers came back from the server.");
  const running: string[] = (tv?.machines || []).filter((m: any) => m.state === "running").map((m: any) => m.code);
  const dues = tv ? await Promise.all(running.map((m) => get<any>("/quality/checks/due?machine=" + encodeURIComponent(m)))) : [];
  const checksDue: any[] | null = tv ? dues.flatMap((x) => x?.due || []) : null;
  return { q, rej, checksDue };
}

export default function Quality() {
  const { deptName } = useLookups();
  return (
    <DashPage title="Quality dashboard" sub="First-pass quality, rejects, holds and checks. Quality figures are the last 30 days; rejects by machine are the last 7." load={load}>
      {(d) => {
        const q = d.q; const r = d.rej;
        const share = q && q.madeM > 0 ? (q.rejectedM / q.madeM) * 100 : null;
        const causes: any[] = (q?.rejectsByCause || r?.byReason || []).slice(0, 5);
        const depts: any[] = r?.byDept || []; const over: any[] = (r?.weekly?.byMachine || []).filter((m: any) => m.over);
        const nearCap = (r?.weekly?.byMachine || []).filter((m: any) => !m.over && m.capKg && m.kg >= 0.9 * m.capKg);
        const outPct = q && q.checksThisWeek > 0 ? (q.checksOutOfLimitWeek / q.checksThisWeek) * 100 : null;
        const fp = q?.firstPassPct; const fpTarget = q?.firstPassTarget ?? null; const fpTone = toneFor(fp, fpTarget);
        const checksDue = d.checksDue; const firstRun = (checksDue || []).filter((x) => x.firstOfRun).length;

        const insights: InsightItem[] = [];
        if (q) {
          if (fpTone) insights.push({ tone: fpTone, text: `First-pass quality is ${pct(fp, 0)} over 30 days` + (share !== null ? `, with ${fmtNum(q.rejectedM, 0)} m of ${fmtNum(q.madeM, 0)} m rejected (${pct(share, 0)}).` : "."), href: "/reports/rejects" });
          if (q.openHolds > 0) insights.push({ tone: q.oldestHoldHours > 24 ? "bad" : "warn", text: `${plural(q.openHolds, "hold")} open, the oldest for ${fmtNum(q.oldestHoldHours, 0)} hours.`, href: "/quality" });
          else insights.push({ tone: "good", text: "Nothing is on hold.", href: "/quality" });
          if (q.overdueActions > 0) insights.push({ tone: "bad", text: `${plural(q.overdueActions, "corrective action")} overdue across ${plural(q.openNcrs, "open NCR")}.`, href: "/quality" });
          else if (q.openNcrs > 0) insights.push({ tone: "warn", text: `${plural(q.openNcrs, "NCR")} open, none overdue.`, href: "/quality" });
          if (q.complaintsThisMonth > 0) insights.push({ tone: "warn", text: `${plural(q.complaintsThisMonth, "customer complaint")} logged this month.`, href: "/quality" });
          if (outPct !== null && q.checksOutOfLimitWeek > 0) insights.push({ tone: outPct > 5 ? "bad" : "warn", text: `${q.checksOutOfLimitWeek} of ${q.checksThisWeek} checks were out of limit this week (${pct(outPct, 1)}).`, href: "/quality" });
          else if (outPct !== null) insights.push({ tone: "good", text: `All ${q.checksThisWeek} checks this week were within limits.`, href: "/quality" });
          if (causes[0] && q.rejectedKg) insights.push({ tone: "warn", text: `${causes[0].reason} is the biggest reject cause at ${fmtNum(causes[0].kg, 0)} kg of ${fmtNum(q.rejectedKg, 0)} kg over 30 days.`, href: "/reports/rejects" });
        }
        if (over.length) insights.push({ tone: "bad", text: `${plural(over.length, "machine")} over the weekly reject target: ${over.slice(0, 3).map((m) => `${m.machine} (${fmtNum(m.kg, 1)} kg)`).join(", ")}.`, href: "/reports/rejects" });
        else if (nearCap.length) insights.push({ tone: "warn", text: `${nearCap[0].machine} is at ${fmtNum(nearCap[0].kg, 1)} kg, close to its ${nearCap[0].capKg} kg weekly reject target.`, href: "/reports/rejects" });
        if (checksDue && checksDue.length) insights.push({ tone: "warn", text: `${plural(checksDue.length, "check")} due now on running machines` + (firstRun ? `, ${firstRun} not yet read this run.` : "."), href: "/quality" });

        return (
          <>
            <KpiGrid cols={6}>
              {q ? <Kpi label="First-pass quality" value={pct(fp, 0)} sub={share !== null ? pct(share, 0) + " of metres rejected" : undefined} tone={fpTone} target={fpTarget ? fpTarget.value + "%" : undefined} href="/reports/rejects" /> : null}
              {r ? <Kpi label="Rejects, 7 days" value={fmtNum(r.totalKg, 0) + " kg"} sub={q ? fmtNum(q.rejectedKg, 0) + " kg over 30 days" : undefined} tone={r.totalKg ? "warn" : "good"} href="/reports/rejects" /> : null}
              {q ? <Kpi label="Open holds" value={q.openHolds} sub={q.openHolds ? "Oldest " + fmtNum(q.oldestHoldHours, 0) + " h" : "Nothing held"} tone={q.openHolds ? (q.oldestHoldHours > 24 ? "bad" : "warn") : "good"} href="/quality" /> : null}
              {q ? <Kpi label="Open NCRs" value={q.openNcrs} sub={q.overdueActions + " overdue actions"} tone={q.overdueActions ? "bad" : q.openNcrs ? "warn" : "good"} href="/quality" /> : null}
              {q ? <Kpi label="Complaints, this month" value={q.complaintsThisMonth} tone={q.complaintsThisMonth ? "warn" : "good"} href="/quality" /> : null}
              {q ? <Kpi label="Checks out of limit" value={`${q.checksOutOfLimitWeek} of ${q.checksThisWeek}`} sub={outPct !== null ? pct(outPct, 1) + " this week" : undefined} tone={q.checksOutOfLimitWeek ? (outPct !== null && outPct > 5 ? "bad" : "warn") : "good"} href="/quality" /> : null}
            </KpiGrid>

            <Insights items={insights} />

            <div className="grid gap-4 lg:grid-cols-2">
              <Panel title="Rejects by cause" sub="Top 5, kilograms over the last 30 days.">
                {causes.length ? <HBars rows={causes.map((c) => ({ label: c.reason, value: c.kg, text: fmtNum(c.kg, 0) + " kg", colour: "#CC0000" }))} labelW={130} /> : <p className="py-6 text-center text-sm text-gray-500">No rejects recorded.</p>}
              </Panel>
              <Panel title="Rejects by department" sub="Kilograms over the last 7 days.">
                {depts.length ? <HBars rows={depts.map((x) => ({ label: deptName(x.dept), value: x.kg, text: fmtNum(x.kg, 0) + " kg", colour: "#d97706" }))} labelW={110} /> : <p className="py-6 text-center text-sm text-gray-500">No rejects recorded this week.</p>}
              </Panel>
              <Panel title="Machines against the weekly reject target" sub={r?.weekly?.capKg ? `The line marks the ${r.weekly.capKg} kg target. Top 8 machines, last 7 days.` : "Top 8 machines, last 7 days."} className="lg:col-span-2">
                {(r?.weekly?.byMachine || []).length ? <HBars rows={r.weekly.byMachine.slice(0, 8).map((m: any) => ({ label: m.machine, value: m.kg, text: fmtNum(m.kg, 1) + " kg" + (m.over ? " (over)" : ""), colour: m.over ? "#CC0000" : "#d97706" }))} marker={r.weekly.capKg || undefined} markerLabel={r.weekly.capKg ? r.weekly.capKg + " kg" : undefined} max={Math.max(r.weekly.capKg || 0, ...r.weekly.byMachine.slice(0, 8).map((m: any) => m.kg)) * 1.1} labelW={110} /> : <p className="py-6 text-center text-sm text-gray-500">No machine rejects this week.</p>}
              </Panel>
            </div>
          </>
        );
      }}
    </DashPage>
  );
}
