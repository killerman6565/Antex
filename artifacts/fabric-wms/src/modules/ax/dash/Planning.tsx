import { Link } from "wouter";
import { fmtDay, fmtNum, saDayOf, targetOf, todaySA, toneFor, useLookups } from "../shared";
import { HBars } from "../reports/kit";
import { DashPage, Insights, Kpi, KpiGrid, Panel, get, pct, plural, type InsightItem } from "./kit";

// Planning view: how full each department is over the next 2 weeks, and which jobs and machines need attention.
// Booked time is the metres still to make divided by the job's rate. Available time is the production machines that are working, times the department's working minutes a day, times its working days.
async function load() {
  const board = await get<any>("/plan/board");
  if (!board) throw new Error("The plan board did not come back from the server.");
  return board;
}

const HORIZON_DAYS = 14;
const addDays = (day: string, n: number) => { const d = new Date(day + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/** Working days between two dates (start included, end excluded) for a department that works workDays days from Monday. */
const workingDays = (from: string, to: string, workDays: number) => { let n = 0; for (let d = from; d < to; d = addDays(d, 1)) { const w = (new Date(d + "T00:00:00Z").getUTCDay() + 6) % 7; if (w < workDays) n++; } return n; };
const hours = (min: number) => min / 60;
const LOAD_COLOUR = { good: "#006600", warn: "#d97706", bad: "#CC0000" };

export default function Planning() {
  const { lookups } = useLookups();
  // Settings, Targets: how full is too full
  const full_ = targetOf(lookups, "load_pct"); const fullAt = full_?.value ?? null, overAt = full_?.warn ?? 100;
  const loadTone = (p: number) => toneFor(p, full_, false) ?? (p > overAt ? "bad" : "good");
  return (
    <DashPage title="Planning dashboard" sub="How full each department is over the next 2 weeks, and what needs planning attention." load={load}>
      {(b) => {
        const today = todaySA(); const end = addDays(today, HORIZON_DAYS); const weekEnd = addDays(today, 7);
        const machines: any[] = b.machines || []; const cal = b.calendar || {};
        const jobs: any[] = (b.jobs || []).filter((j: any) => j.status !== "done" && j.status !== "cancelled");
        const queue: any[] = b.queue || [];
        const bookMin = (j: any) => (j.rateMpm > 0 ? Math.max(0, j.metres - (j.producedM || 0)) / j.rateMpm : 0);
        const inWindow = (j: any) => !!j.plannedStart && saDayOf(j.plannedStart) < end;
        const booked = jobs.filter((j) => j.machine && inWindow(j));

        const depts = Object.keys(cal).map((k) => {
          const ms = machines.filter((m) => m.dept === k && m.kind === "production" && m.status === "ok");
          const availMin = ms.length * (cal[k].minutesPerDay || 0) * workingDays(today, end, cal[k].workDays ?? 5);
          const bookedMin = booked.filter((j) => j.dept === k).reduce((a, j) => a + bookMin(j), 0);
          const waitMin = queue.filter((j) => j.dept === k).reduce((a, j) => a + bookMin(j), 0);
          return { key: k, name: cal[k].name || k, machines: ms.length, availMin, bookedMin, waitMin, load: availMin > 0 ? (bookedMin / availMin) * 100 : null as number | null };
        });
        const loaded = depts.filter((x) => x.load !== null);
        const totAvail = depts.reduce((a, x) => a + x.availMin, 0); const totBooked = depts.reduce((a, x) => a + x.bookedMin, 0);
        const totLoad = totAvail > 0 ? (totBooked / totAvail) * 100 : null;
        const full = [...loaded].sort((a, b) => b.load! - a.load!)[0]; const quiet = [...loaded].sort((a, b) => a.load! - b.load!)[0];

        const pastDue = jobs.filter((j) => j.plannedEnd && j.due && saDayOf(j.plannedEnd) > j.due).sort((a, b) => String(a.due).localeCompare(String(b.due)));
        const draft = [...jobs, ...queue].filter((j) => j.draft); const draftN = Math.max(draft.length, b.counts?.draft || 0);
        const down = machines.filter((m) => m.status && m.status !== "ok");
        const blocks: any[] = (b.blocks || []).filter((x: any) => saDayOf(x.endsAt) >= today && saDayOf(x.startsAt) <= weekEnd);
        const blockMachines = Array.from(new Set(blocks.map((x) => x.machine)));
        const timed = jobs.filter((j) => j.rateMpm > 0); const avgH = timed.length ? hours(timed.reduce((a, j) => a + j.metres / j.rateMpm, 0) / timed.length) : null;

        const perMachine = machines.filter((m) => m.kind === "production" && m.status === "ok").map((m) => {
          const mine = booked.filter((j) => j.machine === m.code);
          return { code: m.code, name: m.name, dept: m.dept, jobs: mine.length, min: mine.reduce((a, j) => a + bookMin(j), 0), late: mine.filter((j) => j.risk === "late").length };
        });
        const busiest = [...perMachine].filter((x) => x.jobs).sort((a, b) => b.min - a.min); const idle = perMachine.filter((x) => !x.jobs);

        const ins: InsightItem[] = [];
        depts.filter((x) => x.load !== null && x.load > overAt).forEach((x) => ins.push({ tone: "bad", text: `${x.name} is overbooked: ${fmtNum(hours(x.bookedMin), 0)} hours booked against ${fmtNum(hours(x.availMin), 0)} available (${pct(x.load, 0)}).`, href: "/planning?dept=" + x.key }));
        depts.filter((x) => x.load !== null && fullAt !== null && x.load >= fullAt && x.load <= overAt).forEach((x) => ins.push({ tone: "warn", text: `${x.name} is nearly full at ${pct(x.load, 0)} of its next 2 weeks.`, href: "/planning?dept=" + x.key }));
        if (pastDue.length) ins.push({ tone: "bad", text: `${plural(pastDue.length, "job")} planned to finish after the order due date. ${pastDue[0].no} on ${pastDue[0].machine} ends ${fmtDay(pastDue[0].plannedEnd)} against a due date of ${fmtDay(pastDue[0].due + "T12:00:00")}.`, href: "/planning" });
        else if (jobs.length) ins.push({ tone: "good", text: "Every planned job finishes on or before its order due date.", href: "/planning" });
        if (queue.length) ins.push({ tone: queue.length >= 10 ? "bad" : "warn", text: `${plural(queue.length, "job")} not planned onto a machine yet` + (queue[0].dept && cal[queue[0].dept] ? `, ${plural(queue.filter((j) => j.dept === queue[0].dept).length, "job")} of them in ${cal[queue[0].dept].name}.` : "."), href: "/planning" });
        else ins.push({ tone: "good", text: "Every job is planned onto a machine.", href: "/planning" });
        if (draftN) ins.push({ tone: "warn", text: `${plural(draftN, "draft job")} waiting for approval before the floor can see ${draftN === 1 ? "it" : "them"}.`, href: "/planning" });
        if (down.length) ins.push({ tone: "bad", text: `${plural(down.length, "machine")} down or stopped now: ${down.slice(0, 3).map((m) => m.code).join(", ")}${down.length > 3 ? " and more" : ""}.`, href: "/care" });
        if (blocks.length) ins.push({ tone: "info", text: `${plural(blockMachines.length, "machine")} blocked for service or other work in the next 7 days: ${blockMachines.slice(0, 3).join(", ")}${blockMachines.length > 3 ? " and more" : ""}.`, href: "/planning" });
        if (idle.length && perMachine.length) ins.push({ tone: "info", text: `${idle.length} of ${perMachine.length} production machines have nothing booked in the next 2 weeks` + (quiet && quiet.load !== null ? `. ${quiet.name} is quietest at ${pct(quiet.load, 0)}.` : "."), href: "/planning" });

        return (
          <>
            <KpiGrid cols={6}>
              <Kpi label="Booked, next 2 weeks" value={totLoad === null ? "-" : pct(totLoad, 0)} sub={fmtNum(hours(totBooked), 0) + " of " + fmtNum(hours(totAvail), 0) + " hours"} tone={totLoad === null ? undefined : loadTone(totLoad)} href="/planning" />
              <Kpi label="Not planned" value={queue.length} sub={fmtNum(hours(queue.reduce((a, j) => a + bookMin(j), 0)), 0) + " hours waiting"} tone={queue.length ? "warn" : "good"} href="/planning" />
              <Kpi label="Planned past due date" value={pastDue.length} tone={pastDue.length ? "bad" : "good"} href="/planning" />
              <Kpi label="Machines down or in service" value={down.length + blockMachines.filter((c) => !down.some((m) => m.code === c)).length} sub={down.length + " down now, " + blocks.length + " blocks this week"} tone={down.length ? "bad" : blocks.length ? "warn" : "good"} href="/planning" />
              <Kpi label="Draft jobs" value={draftN} sub="waiting for approval" tone={draftN ? "warn" : "good"} href="/planning" />
              <Kpi label="Average job length" value={avgH === null ? "-" : fmtNum(avgH, 1) + " h"} sub={timed.length + " jobs on the board"} href="/planning" />
            </KpiGrid>

            <Insights items={ins} />

            <div className="grid gap-4 lg:grid-cols-2">
              <Panel title="Load by department" sub="Booked hours as a percentage of available hours. The line marks 100%, a full plan.">
                {loaded.length ? <HBars rows={loaded.map((x) => ({ label: x.name, value: x.load!, text: pct(x.load, 0) + " (" + fmtNum(hours(x.bookedMin), 0) + " of " + fmtNum(hours(x.availMin), 0) + " h)", colour: LOAD_COLOUR[loadTone(x.load!)] }))} max={Math.max(120, ...loaded.map((x) => x.load!))} marker={100} markerLabel="100%" labelW={110} /> : <p className="py-6 text-center text-sm text-gray-500">No working machines to measure against.</p>}
                {full && quiet && full.key !== quiet.key && <p className="mt-3 text-xs text-gray-600">Busiest: {full.name} at {pct(full.load, 0)}. Quietest: {quiet.name} at {pct(quiet.load, 0)}.</p>}
              </Panel>
              <Panel title="Busiest machines" sub="Hours booked in the next 2 weeks.">
                {busiest.length ? (
                  <table className="w-full text-sm">
                    <thead><tr className="border-b text-left text-xs text-gray-500"><th className="py-1.5 pr-3 font-medium">Machine</th><th className="px-2 font-medium">Department</th><th className="px-2 font-medium">Jobs</th><th className="px-2 text-right font-medium">Hours</th></tr></thead>
                    <tbody>
                      {busiest.slice(0, 6).map((m) => (
                        <tr key={m.code} className="border-b border-gray-100 last:border-0">
                          <td className="py-2 pr-3"><Link href={"/planning?dept=" + m.dept} className="font-medium text-gray-900 hover:underline">{m.code}</Link></td>
                          <td className="px-2">{cal[m.dept]?.name || m.dept}</td>
                          <td className="px-2 tabular-nums">{m.jobs}{m.late ? <span className="ml-1 text-xs text-red-700">{m.late} late</span> : null}</td>
                          <td className="px-2 text-right tabular-nums">{fmtNum(hours(m.min), 1)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : <p className="py-6 text-center text-sm text-gray-500">No jobs are booked onto machines.</p>}
              </Panel>
            </div>
          </>
        );
      }}
    </DashPage>
  );
}
