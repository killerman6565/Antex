import { Link } from "wouter";
import { fmtM, fmtNum, fmtRand, useLookups, targetOf, toneFor } from "../shared";
import { HBars } from "../reports/kit";
import { DashPage, Insights, Kpi, KpiGrid, Panel, get, pct, plural, toneVs, type InsightItem } from "./kit";

// Management view: every department side by side, then the factory totals, then sentences that say what to look at first.
// The numbers are the last 7 days unless a tile says otherwise. Each department row links to that department's own pages.
async function load() {
  const [home, up, lost, rej, out, orders, tv, calls, care, qual, fin, cover] = await Promise.all([
    get<any>("/home"), get<any>("/reports/uptime"), get<any>("/reports/lost-time"), get<any>("/reports/rejects"), get<any>("/reports/output"),
    get<any[]>("/orders?status=open&limit=5000"), get<any>("/tv"), get<any>("/calls/open"), get<any>("/care/overview"), get<any>("/quality/overview"), get<any>("/finished/summary"), get<any>("/materials/cover"),
  ]);
  if (![home, up, lost, rej, out, orders, tv].some(Boolean)) throw new Error("No numbers came back from the server.");
  return { home, up, lost, rej, out, orders: orders || [], tv, calls, care, qual, fin, cover };
}

export default function Management() {
  const { deptName, deptColour, lookups } = useLookups();
  return (
    <DashPage title="Management dashboard" sub="How each department is doing, the last 7 days." load={load}>
      {(d) => {
        const depts = (lookups?.departments || []).map((x: any) => x.key) as string[];
        const sum = (rows: any[] | undefined, k: string, f: (r: any) => number) => (rows || []).filter((r) => r[k] === undefined || true).reduce((a, r) => a + f(r), 0);
        const rows = depts.map((k) => {
          const u = (d.up?.depts || []).find((x: any) => x.dept === k); const l = (d.lost?.byDept || []).find((x: any) => x.dept === k); const r = (d.rej?.byDept || []).find((x: any) => x.dept === k);
          const m = (d.tv?.machines || []).filter((x: any) => x.dept === k); const mine = d.orders.filter((o: any) => (o.depts || []).includes(k));
          return {
            key: k, name: deptName(k), colour: deptColour(k), target: (u?.target ?? targetOf(lookups, "uptime_pct", k)?.value ?? null) as number | null, uptime: u && u.plannedMin ? u.uptimePct : null,
            machines: m.length, running: m.filter((x: any) => x.state === "running").length, stopped: m.filter((x: any) => x.state === "stopped" || x.state === "down").length,
            open: mine.length, late: mine.filter((o: any) => o.risk === "late").length, atRisk: mine.filter((o: any) => o.risk === "at_risk").length,
            lostMin: l?.minutes ?? 0, lostCost: l?.cost ?? 0, rejKg: r?.kg ?? 0, metres: sum((d.out?.depts || []).filter((x: any) => x.dept === k), "dept", (x) => x.metres),
          };
        });
        const late = d.orders.filter((o: any) => o.risk === "late"); const atRisk = d.orders.filter((o: any) => o.risk === "at_risk");
        const totalM = rows.reduce((a, r) => a + r.metres, 0); const upTot = d.up?.total; const tgt = targetOf(lookups, "uptime_pct"); const target = tgt?.value ?? null;
        const worst = [...rows].filter((r) => r.uptime !== null).sort((a, b) => a.uptime! - b.uptime!)[0];
        const topLost = d.lost?.pareto?.[0]; const topRej = (d.rej?.byReason || [])[0];
        const calls = d.calls; const q = d.qual; const c = d.care; const f = d.fin; const lowCover = (d.cover?.rows || []).filter((x: any) => ["out", "order_now", "soon"].includes(x.state));
        const insights: InsightItem[] = [];
        const below = worst && worst.target !== null && worst.uptime! < worst.target;
        if (upTot) insights.push({ tone: toneVs(upTot.uptimePct, tgt), text: `Factory uptime is ${pct(upTot.uptimePct, 1)}` + (target === null ? "." : ` against the ${target}% target.` + (below ? ` ${worst.name} is lowest at ${pct(worst.uptime, 1)}.` : " Every department is at or above its target.")), href: "/reports/uptime" });
        if (late.length) insights.push({ tone: "bad", text: `${plural(late.length, "order")} late.` + (late[0] ? ` The first is ${late[0].no} for ${late[0].customer}.` : "") + (atRisk.length ? ` ${plural(atRisk.length, "more order")} at risk.` : ""), href: "/orders?late=1" });
        else if (atRisk.length) insights.push({ tone: "warn", text: `${plural(atRisk.length, "order")} at risk of being late. None late yet.`, href: "/orders" });
        else insights.push({ tone: "good", text: "No orders are late or at risk.", href: "/orders" });
        if (topLost && d.lost.totalMin) insights.push({ tone: "warn", text: `Stops cost ${fmtNum(d.lost.totalMin, 0)} minutes (${fmtRand(d.lost.totalCost)}) this week. ${topLost.reason} is the biggest cause at ${pct(topLost.pct, 0)} of it.`, href: "/reports/lost-time" });
        if (topRej && d.rej.totalKg) insights.push({ tone: d.rej.totalKg > 0 ? "warn" : "good", text: `${fmtNum(d.rej.totalKg, 0)} kg rejected this week. ${topRej.reason} leads with ${fmtNum(topRej.kg, 0)} kg.`, href: "/reports/rejects" });
        if (calls?.count) insights.push({ tone: calls.red ? "bad" : "warn", text: `${plural(calls.count, "call")} open on the floor` + (calls.red ? `, ${calls.red} escalated to a manager.` : "."), href: "/care/calls" });
        if (q) insights.push({ tone: toneFor(q.firstPassPct, q.firstPassTarget) ?? "info", text: `First-pass quality is ${pct(q.firstPassPct, 0)} over 30 days with ${plural(q.openNcrs, "open NCR")} and ${plural(q.openHolds, "hold")}.`, href: "/quality" });
        if (c && c.breakdowns) insights.push({ tone: c.mttrMin > 180 ? "warn" : "info", text: `${plural(c.breakdowns, "breakdown")} in ${c.days} days, ${fmtNum(c.hoursDown, 1)} hours down, ${fmtNum(c.mttrMin, 0)} minutes to repair on average.`, href: "/care" });
        if (lowCover.length) insights.push({ tone: "warn", text: `${plural(lowCover.length, "material")} low on cover: ${lowCover.slice(0, 3).map((x: any) => x.code).join(", ")}${lowCover.length > 3 ? " and more" : ""}.`, href: "/materials?tab=cover" });
        if (f?.totals?.belowMin) insights.push({ tone: "warn", text: `${plural(f.totals.belowMin, "product")} below the minimum finished stock.`, href: "/stock" });
        if (d.home?.orders?.unplanned) insights.push({ tone: "info", text: `${plural(d.home.orders.unplanned, "order line")} not planned onto a machine yet.`, href: "/planning" });

        return (
          <>
            <KpiGrid cols={6}>
              <Kpi label="Uptime" value={upTot ? pct(upTot.uptimePct, 1) : "-"} tone={upTot ? toneVs(upTot.uptimePct, tgt) : undefined} target={target === null ? undefined : target + "%"} href="/reports/uptime" />
              <Kpi label="Metres, 7 days" value={fmtM(totalM)} sub={d.home?.finished ? fmtM(d.home.finished.metres) + " in finished stock" : undefined} href="/reports/output" />
              <Kpi label="Late orders" value={late.length} sub={atRisk.length + " at risk, " + d.orders.length + " open"} tone={late.length ? "bad" : "good"} href="/orders?late=1" />
              <Kpi label="Lost time" value={d.lost ? fmtRand(d.lost.totalCost) : "-"} sub={d.lost ? fmtNum(d.lost.totalMin, 0) + " min" : undefined} tone={d.lost?.totalCost ? "warn" : "good"} href="/reports/lost-time" />
              <Kpi label="Rejects" value={d.rej ? fmtNum(d.rej.totalKg, 0) + " kg" : "-"} tone={d.rej?.totalKg ? "warn" : "good"} href="/reports/rejects" />
              <Kpi label="Machines running" value={d.tv ? d.tv.kpis.running : "-"} sub={d.tv ? "of " + (d.tv.machines || []).filter((m: any) => m.state !== "idle").length + " in use, " + (d.tv.machines || []).filter((m: any) => m.state === "stopped" || m.state === "down").length + " stopped or down" : undefined} href="/tv" />
            </KpiGrid>

            <Insights items={insights} />

            <Panel title="Departments side by side" sub="One row each. Uptime is run time over planned time; late counts open orders with a line in that department.">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="border-b text-left text-xs text-gray-500"><th className="py-1.5 pr-3 font-medium">Department</th><th className="px-2 text-right font-medium">Uptime</th><th className="px-2 text-right font-medium">Running</th><th className="px-2 text-right font-medium">Open orders</th><th className="px-2 text-right font-medium">Late</th><th className="px-2 text-right font-medium">Lost time</th><th className="px-2 text-right font-medium">Rejects</th><th className="px-2 text-right font-medium">Metres</th></tr></thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.key} className="border-b border-gray-100 last:border-0">
                        <td className="py-2 pr-3"><Link href={"/planning?dept=" + r.key} className="inline-flex items-center gap-2 font-medium text-gray-900 hover:underline"><span aria-hidden className="inline-block h-3 w-3 rounded-sm" style={{ background: r.colour }} />{r.name}</Link></td>
                        <td className="px-2 text-right tabular-nums"><span className={r.uptime === null || r.target === null ? "text-muted-foreground" : { good: "font-semibold text-green-700", warn: "font-semibold text-amber-700", bad: "font-semibold text-red-700" }[toneFor(r.uptime, targetOf(lookups, "uptime_pct", r.key)) ?? "good"]}>{pct(r.uptime, 1)}</span></td>
                        <td className="px-2 text-right tabular-nums">{r.running} of {r.machines}{r.stopped ? <span className="ml-1 text-xs text-red-700">{r.stopped} stopped</span> : null}</td>
                        <td className="px-2 text-right tabular-nums">{r.open}</td>
                        <td className="px-2 text-right tabular-nums">{r.late ? <span className="font-semibold text-red-700">{r.late}</span> : <span className="text-muted-foreground">0</span>}{r.atRisk ? <span className="ml-1 text-xs text-amber-700">+{r.atRisk} at risk</span> : null}</td>
                        <td className="px-2 text-right tabular-nums">{fmtNum(r.lostMin, 0)} min<span className="ml-1 text-xs text-gray-500">{fmtRand(r.lostCost)}</span></td>
                        <td className="px-2 text-right tabular-nums">{fmtNum(r.rejKg, 0)} kg</td>
                        <td className="px-2 text-right tabular-nums">{fmtM(r.metres)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>

            <div className="mt-5 grid gap-4 lg:grid-cols-2">
              <Panel title="Uptime by department" sub={target === null ? "No uptime target set." : "The line marks the " + target + "% factory target."}>
                <HBars rows={rows.filter((r) => r.uptime !== null).map((r) => ({ label: r.name, value: r.uptime!, text: pct(r.uptime, 1), colour: r.target === null || r.uptime! >= r.target ? "#006600" : "#CC0000" }))} max={100} marker={target ?? undefined} markerLabel={target === null ? undefined : target + "%"} labelW={110} />
              </Panel>
              <Panel title="Biggest causes of lost time" sub="Minutes lost this week, all departments.">
                {(d.lost?.pareto || []).length ? <HBars rows={d.lost.pareto.slice(0, 6).map((p: any) => ({ label: p.reason, value: p.minutes, text: fmtNum(p.minutes, 0) + " min", colour: "#d97706" }))} labelW={130} /> : <p className="py-6 text-center text-sm text-gray-500">No stops recorded this week.</p>}
              </Panel>
            </div>
          </>
        );
      }}
    </DashPage>
  );
}
