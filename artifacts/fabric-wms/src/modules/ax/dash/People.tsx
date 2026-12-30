import { todaySA, useLookups, toneFor } from "../shared";
import { HBars } from "../reports/kit";
import { DashPage, Insights, Kpi, KpiGrid, Panel, get, pct, plural, type InsightItem } from "./kit";

// People view: attendance over 30 days, who is on shift today, and how many operators can run each machine group.
// "Trained" means level 2 (works alone) or above, the same rule the skills page uses for its coverage count.
async function load() {
  const [att, sk, ros, hud] = await Promise.all([get<any>("/hr/attendance/summary"), get<any>("/hr/skills"), get<any>("/hr/roster"), get<any>("/shift/huddle")]);
  if (![att, sk, ros, hud].some(Boolean)) throw new Error("No numbers came back from the server.");
  return { att, sk, ros, hud };
}

export default function People() {
  const { deptName } = useLookups();
  return (
    <DashPage title="People dashboard" sub="Attendance for the last 30 days, today's roster and skills coverage." load={load}>
      {(d) => {
        const today = todaySA();
        const ppl: any[] = (d.att?.people || []).filter((p: any) => p.marked > 0); const everyone: any[] = d.att?.people || [];
        const here = ppl.reduce((a, p) => a + p.here, 0); const marked = ppl.reduce((a, p) => a + p.marked, 0); const rate = marked ? (here / marked) * 100 : null; const attTarget = d.att?.target ?? null;
        const late = ppl.reduce((a, p) => a + p.late, 0); const absent = ppl.reduce((a, p) => a + p.absent, 0); const sick = ppl.reduce((a, p) => a + p.sick, 0);
        const label = (p: any) => (p.name ? p.name + " (" + p.clock + ")" : p.clock);
        const worstAbs = [...ppl].filter((p) => p.absent + p.sick > 0).sort((a, b) => b.absent + b.sick - (a.absent + a.sick)).slice(0, 6);
        const mostLate = [...ppl].filter((p) => p.late > 0).sort((a, b) => b.late - a.late)[0];
        const idx = (d.ros?.days || []).findIndex((x: any) => x.day === today);
        const onToday = idx >= 0 ? (d.ros?.people || []).filter((p: any) => p.cells?.[idx] && p.cells[idx].shift !== "Off") : [];
        const shiftCount = (s: string) => onToday.filter((p: any) => p.cells[idx].shift === s).length;
        const skills: any[] = d.sk?.skills || []; const skPeople: any[] = d.sk?.people || [];
        const cov = skills.map((s) => { const c = (d.sk?.coverage || []).find((x: any) => x.skillId === s.id); return { ...s, can: c ? c.can : skPeople.filter((p) => p.levels?.[s.id] >= 2).length, names: c?.names || [] }; });
        const thin = cov.filter((c) => c.can <= 1).sort((a, b) => a.can - b.can); const none = skPeople.filter((p) => skills.every((s) => !(p.levels?.[s.id] > 0)));
        const blockers: any[] = d.hud?.blockers || []; const actions: any[] = (d.hud?.actions || []).filter((a: any) => a.status === "open"); const lateActions = actions.filter((a) => a.due && a.due < today);

        const insights: InsightItem[] = [];
        const zero = thin.filter((c) => c.can === 0);
        if (zero.length) insights.push({ tone: "bad", text: `No operator can work alone on ${zero.slice(0, 3).map((c) => c.name).join(", ")}${zero.length > 3 ? " and more" : ""}.`, href: "/people" });
        const one = thin.filter((c) => c.can === 1);
        if (one.length) insights.push({ tone: "warn", text: `${one.slice(0, 3).map((c) => c.name + " (" + c.names[0] + ")").join(", ")} depend on one trained operator each.`, href: "/people" });
        if (rate !== null) insights.push({ tone: toneFor(rate, attTarget) ?? "info", text: `Attendance is ${pct(rate, 1)} over 30 days: ${plural(absent, "absence")}, ${plural(sick, "sick day")} and ${plural(late, "late arrival")}.`, href: "/people" });
        if (worstAbs[0]) insights.push({ tone: worstAbs[0].absent + worstAbs[0].sick >= 3 ? "warn" : "info", text: `${label(worstAbs[0])} has missed the most days: ${worstAbs[0].absent} absent and ${worstAbs[0].sick} sick.`, href: "/people" });
        if (mostLate && mostLate.late >= 3) insights.push({ tone: "warn", text: `${label(mostLate)} was late ${mostLate.late} times in 30 days.`, href: "/people" });
        if (none.length) insights.push({ tone: "warn", text: `${plural(none.length, "operator")} with no skills recorded, for example ${none.slice(0, 3).map(label).join(", ")}.`, href: "/people" });
        if (d.hud && blockers.length) insights.push({ tone: "warn", text: `${plural(blockers.length, "blocker")} on the shift huddle, the first is: ${blockers[0].text}.`, href: "/shift" });
        if (lateActions.length) insights.push({ tone: "bad", text: `${plural(lateActions.length, "huddle action")} past due, for example "${lateActions[0].text}" (${lateActions[0].owner}).`, href: "/shift" });
        else if (actions.length) insights.push({ tone: "info", text: `${plural(actions.length, "huddle action")} open, none overdue.`, href: "/shift" });
        if (idx >= 0 && d.ros && !onToday.length) insights.push({ tone: "info", text: "Nobody is rostered on a shift today.", href: "/roster" });

        const attRows = [...ppl].sort((a, b) => a.pct - b.pct).slice(0, 8).map((p) => ({ label: label(p), value: p.pct, text: pct(p.pct, 0) + (p.absent + p.sick ? ", " + (p.absent + p.sick) + " off" : ""), colour: { good: "#006600", warn: "#d97706", bad: "#CC0000" }[toneFor(p.pct, attTarget) ?? "good"] }));
        const covRows = cov.map((c) => ({ label: c.name, value: c.can, text: c.can + " trained", colour: c.can >= 3 ? "#006600" : c.can === 2 ? "#d97706" : "#CC0000", sub: c.dept ? deptName(c.dept) : undefined }));

        return (
          <>
            <KpiGrid cols={6}>
              {d.att && <Kpi label="Headcount" value={everyone.length} sub={ppl.length + " with attendance marked"} href="/people" />}
              {d.ros && idx >= 0 && <Kpi label="On shift today" value={onToday.length} sub={["Day A", "Day B", "Night"].map((s) => s + " " + shiftCount(s)).join(", ")} href="/roster" />}
              {rate !== null && <Kpi label="Attendance, 30 days" value={pct(rate, 1)} tone={toneFor(rate, attTarget)} target={attTarget ? attTarget.value + "%" : undefined} href="/people" />}
              {rate !== null && <Kpi label="Late and absent" value={late + " / " + (absent + sick)} sub={late + " late, " + absent + " absent, " + sick + " sick"} tone={absent + sick + late ? "warn" : "good"} href="/people" />}
              {d.sk && <Kpi label="Skills at risk" value={thin.length} sub={plural(cov.length, "machine group") + " checked"} tone={zero.length ? "bad" : thin.length ? "warn" : "good"} href="/people" />}
              {d.sk && <Kpi label="No skills recorded" value={none.length} sub={"of " + plural(skPeople.length, "operator")} tone={none.length ? "warn" : "good"} href="/people" />}
            </KpiGrid>

            <Insights items={insights} />

            <div className="grid gap-4 lg:grid-cols-2">
              <Panel title="Lowest attendance" sub="Share of marked days the person was here, last 30 days.">
                {attRows.length ? <HBars rows={attRows} max={100} marker={attTarget?.value} markerLabel={attTarget ? attTarget.value + "%" : undefined} labelW={140} /> : <p className="py-6 text-center text-sm text-gray-500">No attendance recorded yet.</p>}
              </Panel>
              <Panel title="Skills coverage" sub="Operators who can work alone (level 2 or higher) per machine group. Aim for three or more.">
                {covRows.length ? <HBars rows={covRows} max={Math.max(5, ...covRows.map((r) => r.value))} labelW={160} /> : <p className="py-6 text-center text-sm text-gray-500">No skills recorded yet.</p>}
              </Panel>
            </div>
            {d.hud && (blockers.length > 0 || actions.length > 0) && (
              <Panel title="Shift huddle" sub={`${plural(blockers.length, "blocker")}, ${plural(actions.length, "open action")}.`} className="mt-4">
                <ul className="space-y-1 text-sm text-gray-900">
                  {blockers.slice(0, 5).map((b, i) => <li key={"b" + i}><span className="mr-2 text-xs font-medium text-amber-700">{b.kind}</span>{b.text}</li>)}
                  {actions.slice(0, 5).map((a) => <li key={"a" + a.id}><span className="mr-2 text-xs font-medium text-gray-500">Due {String(a.due || "").slice(5)}</span>{a.text}{a.owner ? <span className="text-gray-500">, {a.owner}</span> : null}</li>)}
                </ul>
              </Panel>
            )}
          </>
        );
      }}
    </DashPage>
  );
}
