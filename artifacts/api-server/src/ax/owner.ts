// The owner's page: are we delivering on time, are we losing money and where. The last whole week against the average of the four before it.
// Every figure comes with the numbers it was worked out from, so it can be redone by hand. Rand is under keys that ax/money.ts removes for people without ax.money.
import { Router, type IRouter } from "express";
import { query } from "../lib/pg";
import { requirePerm } from "./perm";
import { pickTarget, rejectPct, saDay, saToday, wholeWeeks, onTimeShare } from "@workspace/production-calc/antex";
import { fail, r1, r2 } from "./util";
import { loadCtx, type Ctx } from "./engine";
import { loadTargets } from "./targets";
import { lostReport, rejectSums, span, uptimeReport } from "./reports";
import { totalOf, yarnBalanceFor } from "./yarnBalance";

const router: IRouter = Router();
const view = requirePerm("ax.view");
type Week = { from: string; to: string };

async function delivery(w: Week) {
  const rows = await query(`SELECT o.due::text AS due, o.closed_at, (SELECT max(s.last_at) FROM ax_line_sent s WHERE s.order_id = o.id) AS sent_at
    FROM ax_orders o WHERE o.status <> 'cancelled' AND NOT o.stock_order AND o.due BETWEEN $1::date AND $2::date`, [w.from, w.to]);
  return onTimeShare(rows.map((r: any) => ({ due: r.due.slice(0, 10), sentOn: r.closed_at && r.sent_at ? saDay(new Date(r.sent_at)) : null })));
}

/** The figures of one period. weeks is how many whole weeks it covers: kg, minutes and rand are given for one week. */
async function figures(ctx: Ctx, w: Week, weeks: number) {
  const s = span(w);
  const [lost, yarn, rej, up] = await Promise.all([lostReport(ctx, s), yarnBalanceFor(s.lo, s.hi, ""), rejectSums(s.lo, s.hi, ""), uptimeReport(ctx, s)]);
  const add = (rows: any[], k: string) => rows.reduce((t, x) => t + (Number(x[k]) || 0), 0);
  const rejects = (dept?: string) => {
    const made = rej.made.filter((x: any) => !dept || x.dept === dept), split = rej.split.filter((x: any) => !dept || x.dept === dept);
    const metres = add(made, "metres"), kg = add(made, "kg"), coverage = metres > 0 ? Math.round((add(made, "weighed") / metres) * 100) : 0, running = add(split, "running"), setup = add(split, "setup");
    return { kg: r2((running + setup) / weeks), runningKg: r2(running / weeks), setupKg: r2(setup / weeks), madeKg: r1(kg / weeks), coverage, pct: coverage >= 60 && kg > 0 ? rejectPct(running, kg) : null };
  };
  const yarnOf = (dept?: string) => {
    const lines = yarn.lines.filter((l) => !dept || l.dept === dept), t = totalOf(lines);
    return { issuedKg: r2(t.issuedKg / weeks), returnedKg: r2(t.returnedKg / weeks), goodKg: r2(t.goodKg / weeks), lossKg: r2(t.lossKg / weeks), pct: t.pct, cost: t.cost === null || !lines.length ? null : r2(t.cost / weeks), lines: lines.length };
  };
  return { lost, up, rejects, yarnOf, waiting: yarn.waiting.length, noIssue: yarn.noIssue };
}

router.get("/", view, async (_req, res) => {
  try {
    const today = saToday(); const [last, ...earlier] = wholeWeeks(today, 5);
    const ctx = await loadCtx(); const targets = await loadTargets();
    // a week before counts only if the factory was recording for all of it
    const [first] = await query("SELECT min(started_at) AS at FROM ax_runs");
    const since = first?.at ? saDay(new Date(first.at)) : null;
    const counted = earlier.filter((w) => since !== null && w.from >= since);
    const before = counted.length ? { from: counted[counted.length - 1].from, to: counted[0].to, weeks: counted.length } : null;
    // before the system was recording, an order with no despatch on file is not the same as an order that went out late: say nothing
    const recording = since !== null && last.from >= since;
    // what is late today comes from /orders/summary, the same answer the Orders page gets, so it is not worked out a second time here
    const [now, then, onNow, onThen] = await Promise.all([
      figures(ctx, last, 1), before ? figures(ctx, before, before.weeks) : Promise.resolve(null),
      delivery(last), before ? delivery(before) : Promise.resolve(null),
    ]);
    const target = (kind: string, dept = "") => pickTarget(targets, kind, dept ? { dept } : {}, last.to)?.value ?? null;
    const per = before?.weeks ?? 1;
    const lostWeek = (x: typeof now, n: number) => ({ minutes: Math.round(x.lost.totalMin / n), cost: Math.round(x.lost.totalCost / n), uncostedMin: Math.round(x.lost.uncostedMin / n) });
    const upWeek = (x: typeof now) => (x.up.total.plannedMin && x.up.total.runMin ? { pct: x.up.total.uptimePct, runMin: x.up.total.runMin, plannedMin: x.up.total.plannedMin, offStdMin: x.up.total.offStdMin } : null);
    const depts = [...ctx.depts.values()].map((d: any) => {
      const up = now.up.depts.find((x) => x.dept === d.key), lost = now.lost.byDept.find((x) => x.dept === d.key), y = now.yarnOf(d.key), r = now.rejects(d.key);
      return { dept: d.key, name: d.name, uptimePct: up && up.runMin ? up.uptimePct : null, uptimeTarget: target("uptime_pct", d.key), lostMin: lost?.minutes ?? 0, lostCost: lost?.cost ?? null,
        yarnKg: y.lines ? y.lossKg : null, yarnPct: y.pct, yarnCost: y.cost, yarnTarget: target("waste_pct", d.key), rejectKg: r.kg, rejectPct: r.pct, rejectTarget: target("reject_pct", d.key) };
    }).filter((d) => d.uptimePct !== null || d.lostMin || d.yarnKg !== null || d.rejectKg);
    res.json({
      today, week: last, before, recording,
      delivery: { week: onNow, before: onThen?.due ? onThen : null },
      lost: { week: lostWeek(now, 1), before: then ? lostWeek(then, per) : null, counted: now.lost.counted, minuteRate: now.lost.minuteRate, top: now.lost.pareto.slice(0, 3).map((p) => ({ reason: p.reason, minutes: p.minutes, cost: p.cost })) },
      yarn: { week: { ...now.yarnOf(), waiting: now.waiting, noIssue: now.noIssue }, before: then && then.yarnOf().lines ? then.yarnOf() : null, target: target("waste_pct") },
      rejects: { week: now.rejects(), before: then ? then.rejects() : null, target: target("reject_pct") },
      uptime: { week: upWeek(now), before: then ? upWeek(then) : null, target: now.up.total.target },
      // the figures above are judged against the target in force that week; this says if it has been changed since
      targetsNow: { uptime: pickTarget(targets, "uptime_pct", {}, today)?.value ?? null, waste: pickTarget(targets, "waste_pct", {}, today)?.value ?? null, reject: pickTarget(targets, "reject_pct", {}, today)?.value ?? null },
      depts,
    });
  } catch (e) { fail(res, e); }
});

export default router;
