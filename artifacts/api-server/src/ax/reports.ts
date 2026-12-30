import { Router, type IRouter } from "express";
import { query } from "../lib/pg";
import { requirePerm } from "./perm";
import { counterDriftPct, workingMinutesBetween, runMinutes, chooseRate, speedSuspect, uptimePct, lostCost, rejectPct, planStatus, saDay, saToday, addDays, daysBetween, type Cal, pickTarget } from "@workspace/production-calc/antex";
import { text, fail, int, dayStr, settings, settingNum, r1, r2, missing, actor, event, perMetre } from "./util";
import { ratesOf, countedLabel } from "./rates";
import { weightSql } from "./weight";
import { loadTargets } from "./targets";
import { totalOf, yarnBalanceFor } from "./yarnBalance";
import { mondayOf } from "./hr";
import { weeklyReport } from "./weekly";
import { loadCtx, freshen, type Ctx } from "./engine";
import { stopsAround, refreshSpeeds } from "./speeds";
import { tiles } from "./floor";
import { jobOut } from "./plan";
import { changeoverReport } from "./changeovers";
import { readiness } from "./readiness";
import { lastHealth } from "./health";
import { DEMO_MODE } from "../lib/demo";
import { hasPerm } from "../lib/permissionMap";

// Reports and the numbers behind the dashboards and the factory-floor screens. Everything is worked out from what the tablets recorded.
// Time is working time: only the hours a department works count (see departments), so a job left open overnight does not look like a night of production. Mounted at /api/ax/reports, /api/ax/tv and /api/ax/home.
const router: IRouter = Router();
const view = requirePerm("ax.view"), seesMoney = requirePerm("ax.money");
const edit = requirePerm("ax.edit");

type Iv = [number, number];
const merge = (a: Iv[]): Iv[] => { const s = a.filter((x) => x[1] > x[0]).sort((p, q) => p[0] - q[0]); const out: Iv[] = []; for (const x of s) { const l = out[out.length - 1]; if (l && x[0] <= l[1]) l[1] = Math.max(l[1], x[1]); else out.push([x[0], x[1]]); } return out; };
const clamp = (s: number, e: number, lo: number, hi: number): Iv => [Math.max(s, lo), Math.min(e, hi)];
const work = (a: Iv[], cal: Cal) => a.reduce((s, [x, y]) => s + workingMinutesBetween(new Date(x), new Date(y), cal), 0);

/** The reporting window: from/to as SA days. Default is the last 7 days up to now. */
export function span(q: Record<string, unknown>) {
  const today = saToday(); const to = dayStr(q.to) || today; const from = dayStr(q.from) || addDays(to, -6);
  const lo = new Date(from + "T00:00:00+02:00").getTime(), hi = Math.min(Date.now(), new Date(to + "T23:59:59+02:00").getTime());
  return { from, to, lo, hi, days: Math.max(1, daysBetween(from, to) + 1) };
}

const uptimeTarget = (ctx: Ctx, day: string, at: { machine?: string; group?: string; dept?: string }) => {
  const t = pickTarget(ctx.targets, "uptime_pct", at, day); return { target: t ? t.value : null, warn: t ? t.warn : null };
};

export async function uptimeReport(ctx: Ctx, w: { lo: number; hi: number; from: string; to: string }, dept = "") {
  const mach = [...ctx.machines.values()].filter((m: any) => m.kind === "production" && (!dept || m.dept === dept));
  const codes = mach.map((m: any) => m.code);
  const [runs, stops] = await Promise.all([
    query("SELECT machine, extract(epoch FROM started_at)*1000 AS s, extract(epoch FROM coalesce(ended_at, now()))*1000 AS e FROM ax_runs WHERE machine = ANY($1::text[]) AND started_at < to_timestamp($3/1000.0) AND coalesce(ended_at, now()) > to_timestamp($2/1000.0)", [codes, w.lo, w.hi]),
    query("SELECT machine, off_standard, extract(epoch FROM started_at)*1000 AS s, extract(epoch FROM coalesce(ended_at, now()))*1000 AS e FROM ax_stops WHERE machine = ANY($1::text[]) AND scope = 'machine' AND started_at < to_timestamp($3/1000.0) AND coalesce(ended_at, now()) > to_timestamp($2/1000.0)", [codes, w.lo, w.hi]),
  ]);
  const rows = mach.map((m: any) => {
    const d: any = ctx.depts.get(m.dept); const cal = ctx.cal(m.dept);
    const R = merge(runs.filter((r: any) => r.machine === m.code).map((r: any) => clamp(Number(r.s), Number(r.e), w.lo, w.hi)));
    const S = merge(stops.filter((s: any) => s.machine === m.code).map((s: any) => clamp(Number(s.s), Number(s.e), w.lo, w.hi)));
    const O = merge(stops.filter((s: any) => s.machine === m.code && s.off_standard).map((s: any) => clamp(Number(s.s), Number(s.e), w.lo, w.hi)));
    const planned = workingMinutesBetween(new Date(w.lo), new Date(w.hi), cal);
    const stopSpans = S.map(([a, b]) => ({ start: new Date(a), end: new Date(b) }));
    const runMin = R.reduce((t, [a, b]) => t + runMinutes({ start: new Date(a), end: new Date(b) }, stopSpans, cal, "ignore"), 0), stopMin = work(S, cal), offMin = Math.min(work(O, cal), planned);
    return { machine: m.code, dept: m.dept, plannedMin: Math.round(planned), runMin: Math.round(runMin), stopMin: Math.round(stopMin), offStdMin: Math.round(offMin), uptimePct: uptimePct(runMin, planned, offMin), ...uptimeTarget(ctx, w.to, { machine: m.code, group: m.grp, dept: m.dept }) };
  });
  const depts = [...new Set(rows.map((r) => r.dept))].map((k) => { const rs = rows.filter((r) => r.dept === k); const planned = rs.reduce((s, r) => s + r.plannedMin, 0), run = rs.reduce((s, r) => s + r.runMin, 0), off = rs.reduce((s, r) => s + r.offStdMin, 0), stop = rs.reduce((s, r) => s + r.stopMin, 0); const d: any = ctx.depts.get(k); return { dept: k, name: d ? d.name : k, ...uptimeTarget(ctx, w.to, { dept: k }), machines: rs.length, plannedMin: planned, runMin: run, stopMin: stop, offStdMin: off, uptimePct: uptimePct(run, planned, off) }; });
  const all = { plannedMin: rows.reduce((s, r) => s + r.plannedMin, 0), runMin: rows.reduce((s, r) => s + r.runMin, 0), offStdMin: rows.reduce((s, r) => s + r.offStdMin, 0) };
  return { from: w.from, to: w.to, depts, machines: rows.sort((a, b) => a.uptimePct - b.uptimePct), total: { ...all, uptimePct: uptimePct(all.runMin, all.plannedMin, all.offStdMin), ...uptimeTarget(ctx, w.to, dept ? { dept } : {}) } };
}

router.get("/uptime", view, async (req, res) => { try { res.json(await uptimeReport(await loadCtx(), span(req.query), text(req.query.dept, 30))); } catch (e) { fail(res, e); } });

// Lost time by reason (the Pareto), costed at the minute rate. A head stop counts as its share of the machine (one head of eight is an eighth).
export async function lostReport(ctx: Ctx, w: { lo: number; hi: number; from: string; to: string; days: number }, dept = "") {
  const rates = ratesOf(ctx);
  const rows = await query("SELECT s.machine, s.dept, s.scope, s.reason, s.off_standard, m.heads, extract(epoch FROM s.started_at)*1000 AS s, extract(epoch FROM coalesce(s.ended_at, now()))*1000 AS e FROM ax_stops s JOIN ax_machines m ON m.code = s.machine WHERE s.started_at < to_timestamp($2/1000.0) AND coalesce(s.ended_at, now()) > to_timestamp($1/1000.0) AND ($3::text = '' OR s.dept = $3)", [w.lo, w.hi, dept]);
  const by = new Map<string, any>(), byM = new Map<string, number>(), byD = new Map<string, { m: number; cost: number; costed: number }>();
  let uncostedMin = 0; const uncosted = new Set<string>();
  for (const r of rows) {
    const [a, b] = clamp(Number(r.s), Number(r.e), w.lo, w.hi); if (b <= a) continue;
    const share = r.scope === "head" ? 1 / Math.max(1, Number(r.heads)) : 1; const mins = workingMinutesBetween(new Date(a), new Date(b), ctx.cal(r.dept)) * share;
    if (mins <= 0) continue;
    // a machine that is not ticked "counts in the rate" has no rate: its minutes are shown, its rand is not made up
    const rate = rates.machine(r.machine); const cost = rate === null ? 0 : mins * rate; if (rate === null) { uncostedMin += mins; uncosted.add(r.machine); }
    const g = by.get(r.reason) || { reason: r.reason, minutes: 0, count: 0, cost: 0, offStandard: r.off_standard }; g.minutes += mins; g.count += 1; g.cost += cost; by.set(r.reason, g);
    byM.set(r.machine, (byM.get(r.machine) || 0) + mins); const d = byD.get(r.dept) || { m: 0, cost: 0, costed: 0 }; d.m += mins; d.cost += cost; if (rate !== null) d.costed += mins; byD.set(r.dept, d);
  }
  const list = [...by.values()].sort((x, y) => y.minutes - x.minutes); const total = list.reduce((s, x) => s + x.minutes, 0); let cum = 0;
  const pareto = list.map((x) => { cum += x.minutes; return { reason: x.reason, minutes: Math.round(x.minutes), count: x.count, offStandard: x.offStandard, cost: Math.round(x.cost), pct: total ? r1((x.minutes / total) * 100) : 0, cumPct: total ? r1((cum / total) * 100) : 0 }; });
  const cost = Math.round(list.reduce((s, x) => s + x.cost, 0)); const counted = countedLabel(ctx);
  const money = (m: number, machine: string) => { const r = rates.machine(machine); return r === null ? null : lostCost(m, r); };
  return { from: w.from, to: w.to, minuteRate: rates.shared ? Math.round(rates.shared.rate * 1000) / 1000 : null, counted, totalMin: Math.round(total), totalCost: cost, annualCost: Math.round((cost * 365) / w.days), uncostedMin: Math.round(uncostedMin), uncostedMachines: uncosted.size, pareto,
    byMachine: [...byM.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([machine, m]) => ({ machine, minutes: Math.round(m), cost: money(m, machine) })),
    byDept: [...byD.entries()].map(([k, d]) => ({ dept: k, name: (ctx.depts.get(k) as any)?.name || k, minutes: Math.round(d.m), cost: d.costed ? Math.round(d.cost) : null })),
    note: "Rand is worked out over " + counted + " only" + (uncostedMin ? "; " + Math.round(uncostedMin) + " minutes on " + uncosted.size + " other machines have no minute rate" : "") + ". The yearly figure is this period's cost scaled to a year, an estimate that gets better with more weeks of data." };
}
router.get("/changeovers", view, async (req, res) => { try { res.json(await changeoverReport(await loadCtx(), span(req.query), text(req.query.dept, 30))); } catch (e) { fail(res, e); } });
router.get("/lost-time", view, async (req, res) => { try { res.json(await lostReport(await loadCtx(), span(req.query), text(req.query.dept, 30))); } catch (e) { fail(res, e); } });

/** Metres and kg made by department, and rejects while running and at set-up. Metres with no weight are counted but give no kg. */
export async function rejectSums(lo: number, hi: number, dept: string) {
  const weighed = weightSql("j", "l", "pr"), p = [lo, hi, dept];
  const [made, split] = await Promise.all([
    query("SELECT m.dept, sum(o.metres)::float AS metres, coalesce(sum(o.metres) FILTER (WHERE " + weighed + " IS NOT NULL), 0)::float AS weighed, coalesce(sum(o.metres * " + weighed + "), 0)::float / 1000 AS kg FROM ax_output o JOIN ax_machines m ON m.code = o.machine LEFT JOIN ax_jobs j ON j.id = o.job_id LEFT JOIN ax_order_lines l ON l.id = j.line_id LEFT JOIN ax_products pr ON pr.code = j.product_code WHERE o.kind = 'metres' AND o.at >= to_timestamp($1/1000.0) AND o.at <= to_timestamp($2/1000.0) AND ($3::text = '' OR m.dept = $3) GROUP BY 1", p),
    query("SELECT r.dept, coalesce(sum(r.kg) FILTER (WHERE NOT r.rework AND NOT x.setup AND NOT x.noweight), 0)::float AS running, coalesce(sum(r.kg) FILTER (WHERE NOT r.rework AND x.setup), 0)::float AS setup FROM ax_rejects r LEFT JOIN ax_jobs j ON j.id = r.job_id LEFT JOIN ax_order_lines l ON l.id = j.line_id LEFT JOIN ax_products pr ON pr.code = r.product_code CROSS JOIN LATERAL (SELECT (j.id IS NOT NULL AND (greatest(j.setup_at, j.actual_start) IS NULL OR r.at < greatest(j.setup_at, j.actual_start))) AS setup, (r.product_code <> '' AND " + weighed + " IS NULL) AS noweight) x WHERE r.at >= to_timestamp($1/1000.0) AND r.at <= to_timestamp($2/1000.0) AND ($3::text = '' OR r.dept = $3) GROUP BY 1", p),
  ]);
  return { made, split };
}

// Rejects and rework: by day, department, machine, reason and stage, against the targets in Settings (percent by department, kg a week for each machine).
// Reject % = running reject kg / kg made. Set-up rejects (before the job's set-up was signed off or it was started) and rework are shown apart.
// Products with no weight a metre are left out of both sides, and the figure says how much of the metres it covers; under 60% it is not given.
export async function rejectReport(w: ReturnType<typeof span>, dept = "") {
    const st = await settings();
    const base = "FROM ax_rejects r WHERE r.at >= to_timestamp($1/1000.0) AND r.at <= to_timestamp($2/1000.0) AND ($3::text = '' OR r.dept = $3)"; const p = [w.lo, w.hi, dept];
    const monday = mondayOf(w.to), weekLo = new Date(monday + "T00:00:00+02:00").getTime(), weekHi = weekLo + 7 * 86400000;
    const weighed = weightSql("j", "l", "pr");
    const [daily, byDept, byReason, byMachine, byStage, sums, noWeight, week] = await Promise.all([
      query("SELECT to_char(r.at AT TIME ZONE 'Africa/Johannesburg', 'YYYY-MM-DD') AS day, sum(kg)::float AS kg, count(*)::int AS n " + base + " GROUP BY 1 ORDER BY 1", p),
      query("SELECT r.dept, sum(kg)::float AS kg, sum(metres)::float AS metres, count(*)::int AS n, sum(kg) FILTER (WHERE rework)::float AS \"reworkKg\" " + base + " GROUP BY 1 ORDER BY 2 DESC", p),
      query("SELECT r.reason, sum(kg)::float AS kg, count(*)::int AS n " + base + " GROUP BY 1 ORDER BY 2 DESC", p),
      query("SELECT r.machine, sum(kg)::float AS kg, count(*)::int AS n " + base + " AND r.machine <> '' GROUP BY 1 ORDER BY 2 DESC LIMIT 15", p),
      query("SELECT r.stage, sum(kg)::float AS kg, count(*)::int AS n " + base + " GROUP BY 1", p),
      rejectSums(w.lo, w.hi, dept),
      query("SELECT DISTINCT j.product_code AS code FROM ax_output o JOIN ax_machines m ON m.code = o.machine JOIN ax_jobs j ON j.id = o.job_id LEFT JOIN ax_order_lines l ON l.id = j.line_id LEFT JOIN ax_products pr ON pr.code = j.product_code WHERE o.kind = 'metres' AND " + weighed + " IS NULL AND o.at >= to_timestamp($1/1000.0) AND o.at <= to_timestamp($2/1000.0) AND ($3::text = '' OR m.dept = $3) ORDER BY 1 LIMIT 100", p),
      query("SELECT r.machine, r.dept, sum(kg)::float AS kg FROM ax_rejects r WHERE r.at >= to_timestamp($1/1000.0) AND r.at < to_timestamp($2/1000.0) AND r.machine <> '' AND ($3::text = '' OR r.dept = $3) GROUP BY 1, 2 ORDER BY 3 DESC", [weekLo, weekHi, dept]),
    ]);
    const { made, split } = sums; const targets = await loadTargets();
    const pctOf = (d?: string) => pickTarget(targets, "reject_pct", d ? { dept: d } : {}, w.to);
    // the kg cap is for each machine: its own if it has one, else its group's, department's or the factory's
    const machines = await query("SELECT code, grp, dept FROM ax_machines");
    const capOf = (machine: string, d: string) => pickTarget(targets, "reject_kg_week", { machine, group: (machines.find((x: any) => x.code === machine) as any)?.grp, dept: d }, w.to)?.value ?? null;
    const cap = pickTarget(targets, "reject_kg_week", dept ? { dept } : {}, w.to)?.value ?? null;
    const depts = [...new Set([...byDept.map((d: any) => d.dept), ...made.map((m: any) => m.dept)])].map((k) => {
      const d: any = byDept.find((x: any) => x.dept === k) || { kg: 0, metres: 0, n: 0, reworkKg: 0 }, m: any = made.find((x: any) => x.dept === k) || { metres: 0, weighed: 0, kg: 0 }, sp: any = split.find((x: any) => x.dept === k) || { running: 0, setup: 0 };
      const coverage = m.metres > 0 ? Math.round((m.weighed / m.metres) * 100) : 0;
      return { dept: k, kg: r2(d.kg), n: d.n, reworkKg: r2(d.reworkKg || 0), runningKg: r2(sp.running), setupKg: r2(sp.setup), madeKg: r1(m.kg), madeM: r1(m.metres), coveragePct: coverage, pct: coverage >= 60 && m.kg > 0 ? rejectPct(sp.running, m.kg) : null, target: pctOf(k)?.value ?? null, targetEst: !!pctOf(k)?.est };
    }).sort((a, b) => b.kg - a.kg);
    return { from: w.from, to: w.to, daily, byReason, byMachine, byStage, byDept: depts, noWeight: noWeight.map((x: any) => x.code),
      // the weekly kg target is checked for each machine over Monday to Sunday; a department is over when any of its machines is
      weekly: { capKg: cap, basis: "machine", from: monday, byMachine: week.map((x: any) => { const c = capOf(x.machine, x.dept); return { machine: x.machine, dept: x.dept, kg: r2(x.kg), capKg: c, over: c !== null && x.kg > c }; }), byDept: [...new Set(week.map((x: any) => x.dept))].map((d) => { const ms = week.filter((x: any) => x.dept === d); return { dept: d, kg: r2(ms.reduce((s: number, x: any) => s + x.kg, 0)), machinesOver: ms.filter((x: any) => x.kg > (capOf(x.machine, x.dept) ?? Infinity)).length, over: ms.some((x: any) => x.kg > (capOf(x.machine, x.dept) ?? Infinity)) }; }) }, totalKg: r2(byDept.reduce((s: number, d: any) => s + Number(d.kg), 0)) };
}
router.get("/rejects", view, async (req, res) => { try { res.json(await rejectReport(span(req.query), text(req.query.dept, 30))); } catch (e) { fail(res, e); } });

// Overproduction: lines where more was made or packed than was ordered.
router.get("/overproduction", view, async (req, res) => {
  try {
    const w = span(req.query); const st = await settings(); const warn = settingNum(st, "overrunWarnPct", 25);
    const rows = await query(`SELECT o.no AS "orderNo", o.customer, l.line_no AS "lineNo", l.product_code AS "productCode", l.product_name AS "productName", l.dept, l.qty::float AS ordered, (SELECT ${perMetre("p")}::float FROM ax_products p WHERE p.code = l.product_code) AS "pricePerM",
      coalesce((SELECT sum(produced_m) FROM ax_jobs j WHERE j.line_id = l.id AND j.kind = 'main' AND j.status <> 'cancelled'),0)::float AS made,
      coalesce((SELECT sum(metres) FROM ax_units u WHERE u.line_id = l.id AND u.kind = 'unit' AND u.status <> 'void'),0)::float AS packed
      FROM ax_order_lines l JOIN ax_orders o ON o.id = l.order_id WHERE NOT l.cancelled AND o.status <> 'cancelled' AND o.created_at >= to_timestamp($1/1000.0) - interval '60 days' AND l.qty > 0`, [w.lo]);
    const out = rows.map((r: any) => { const m = Math.max(r.made, r.packed); return { ...r, overM: r1(Math.max(0, m - r.ordered)), overPct: r1((Math.max(0, m - r.ordered) / r.ordered) * 100), cost: r.pricePerM ? Math.round(Math.max(0, m - r.ordered) * r.pricePerM) : null, flag: m - r.ordered > r.ordered * warn / 100 }; }).filter((r: any) => r.overM > 0.5).sort((a: any, b: any) => b.overPct - a.overPct);
    // the figures cover every line over, in the department asked for; the screen gets the worst few, the download (all=1) gets them all
    const dept = text(req.query.dept, 30); const mine = dept ? out.filter((r: any) => r.dept === dept) : out;
    const limit = req.query.all === "1" ? mine.length : Math.min(100, Math.max(0, int(req.query.lines, 100)));
    res.json({ lines: mine.slice(0, limit), flagged: mine.filter((r: any) => r.flag).length, priced: mine.filter((r: any) => r.cost !== null).length, totalOverM: r1(mine.reduce((s: number, r: any) => s + r.overM, 0)), totalCost: Math.round(mine.reduce((s: number, r: any) => s + (r.cost || 0), 0)), unpriced: mine.filter((r: any) => r.cost === null).length, lines_over: mine.length, warnPct: warn });
  } catch (e) { fail(res, e); }
});

// Output: metres packed per packer per day, and metres recorded per department per day.
export async function outputReport(w: ReturnType<typeof span>) {
    const [packers, depts] = await Promise.all([
      query("SELECT to_char(packed_at AT TIME ZONE 'Africa/Johannesburg', 'YYYY-MM-DD') AS day, packer, sum(metres) FILTER (WHERE kind = 'unit')::float AS metres, count(*) FILTER (WHERE kind = 'unit')::int AS units, count(*) FILTER (WHERE kind = 'box')::int AS boxes FROM ax_units WHERE status <> 'void' AND packed_at >= to_timestamp($1/1000.0) AND packed_at <= to_timestamp($2/1000.0) GROUP BY 1, 2 ORDER BY 1 DESC, 3 DESC", [w.lo, w.hi]),
      query("SELECT to_char(o.at AT TIME ZONE 'Africa/Johannesburg', 'YYYY-MM-DD') AS day, m.dept, sum(o.metres)::float AS metres FROM ax_output o JOIN ax_machines m ON m.code = o.machine WHERE o.kind = 'metres' AND o.at >= to_timestamp($1/1000.0) AND o.at <= to_timestamp($2/1000.0) GROUP BY 1, 2 ORDER BY 1, 2", [w.lo, w.hi]),
    ]);
    return { from: w.from, to: w.to, packers, depts };
}
// Each machine's counter against the scale. The weighed side of a finished job is what was packed (net weight over grams a metre), plus rejects and waste weighed for it.
router.get("/counters", view, async (req, res) => {
  try {
    const w = span(req.query); const dept = text(req.query.dept, 30);
    const jobs = await query(`SELECT j.machine, j.produced_m::float AS counter, u.m AS packed, u.gpm, u.unweighed,
        coalesce((SELECT sum(r.kg) FROM ax_rejects r WHERE r.job_id = j.id AND NOT r.rework), 0)::float + coalesce((SELECT sum(x.kg) FROM ax_waste x WHERE x.job_id = j.id), 0)::float AS kg
      FROM ax_jobs j CROSS JOIN LATERAL (SELECT sum(n.net_g / nullif(n.piece_weight_gpm, 0))::float AS m, avg(nullif(n.piece_weight_gpm, 0))::float AS gpm,
        count(*) FILTER (WHERE coalesce(n.net_g, 0) <= 0 OR coalesce(n.piece_weight_gpm, 0) <= 0)::int AS unweighed
        FROM ax_units n WHERE n.job_id = j.id AND n.kind = 'unit' AND n.status <> 'void') u
      WHERE j.kind = 'main' AND j.status = 'done' AND j.machine <> '' AND j.produced_m > 0 AND u.m > 0 AND j.actual_end >= to_timestamp($1/1000.0) AND j.actual_end <= to_timestamp($2/1000.0) AND ($3::text = '' OR j.dept = $3)`, [w.lo, w.hi, dept]);
    const by = new Map<string, { counterM: number; weighedM: number }[]>(); let skipped = 0;
    for (const j of jobs as any[]) {
      if (j.unweighed || !j.gpm) { skipped++; continue; } // a unit with no weight would make the counter look high
      (by.get(j.machine) || by.set(j.machine, []).get(j.machine)!).push({ counterM: j.counter, weighedM: j.packed + (j.kg * 1000) / j.gpm });
    }
    const machines = [...by.entries()].map(([machine, list]) => ({ machine, jobs: list.length, pct: counterDriftPct(list), counterM: r1(list.reduce((s, x) => s + x.counterM, 0)), weighedM: r1(list.reduce((s, x) => s + x.weighedM, 0)) }))
      .sort((a, b) => Math.abs(b.pct ?? -1) - Math.abs(a.pct ?? -1) || a.machine.localeCompare(b.machine));
    res.json({ from: w.from, to: w.to, flagPct: 3, machines, flagged: machines.filter((m) => m.pct !== null && Math.abs(m.pct) >= 3).length, unweighedJobs: skipped });
  } catch (e) { fail(res, e); }
});
// the weekly sheet: the six reports on one page (ax/weekly.ts)
router.get("/weekly", view, async (req, res) => { try { res.json(await weeklyReport(dayStr(req.query.week) || "", saToday())); } catch (e) { fail(res, e); } });
router.get("/output", view, async (req, res) => { try { res.json(await outputReport(span(req.query))); } catch (e) { fail(res, e); } });

/** Waste written off at the machines, by department, category and week (Monday), for a span. */
export async function wasteRows(lo: number, hi: number, dept: string) {
  return { rows: await query("SELECT dept, category, to_char(date_trunc('week', at AT TIME ZONE 'Africa/Johannesburg'), 'YYYY-MM-DD') AS week, sum(kg)::float AS kg, count(*)::int AS n FROM ax_waste WHERE at >= to_timestamp($1/1000.0) AND at <= to_timestamp($2/1000.0) AND ($3::text = '' OR dept = $3) GROUP BY 1, 2, 3", [lo, hi, dept]) };
}

// Yarn waste: the yarn balance for order lines finished in the range (ax/yarnBalance.ts), against the target in Settings, Targets, beside the waste weighed at the machines.
// Weeks start on Monday.
export async function wasteReport(w: ReturnType<typeof span>, dept = "") {
    const targets = await loadTargets();
    const t = pickTarget(targets, "waste_pct", dept ? { dept } : {}, w.to), target = t ? t.value : null;
    const [bal, { rows }, loose] = await Promise.all([
      yarnBalanceFor(w.lo, w.hi, dept), wasteRows(w.lo, w.hi, dept),
      query("SELECT coalesce(sum(kg), 0)::float AS kg FROM ax_waste WHERE job_id IS NULL AND at >= to_timestamp($1/1000.0) AND at <= to_timestamp($2/1000.0) AND ($3::text = '' OR dept = $3)", [w.lo, w.hi, dept]),
    ]);
    const total = totalOf(bal.lines);
    const byDept = [...new Set(bal.lines.map((l) => l.dept))].map((d) => {
      const mine = bal.lines.filter((l) => l.dept === d), sum = totalOf(mine), own = pickTarget(targets, "waste_pct", { dept: d }, w.to)?.value ?? null;
      return { dept: d, ...sum, lines: mine.length, target: own, over: own !== null && sum.pct !== null && sum.pct > own };
    }).sort((a, b) => b.unexplainedKg - a.unexplainedKg);
    const agg = (key: (x: any) => string) => { const m = new Map<string, number>(); for (const r of rows as any[]) m.set(key(r), (m.get(key(r)) || 0) + r.kg); return m; };
    const byCategory = [...agg((x) => x.category)].map(([category, kg]) => ({ category, kg: r2(kg) })).sort((a, b) => b.kg - a.kg);
    const byWeek = [...agg((x) => x.week)].map(([week, kg]) => ({ week, kg: r2(kg) })).sort((a, b) => a.week.localeCompare(b.week));
    return { from: w.from, to: w.to, dept, targetPct: target, targetEst: !!t?.est, pct: total.pct, total, byDept, lines: bal.lines.slice(0, 60), lineCount: bal.lines.length, materials: bal.materials, waiting: bal.waiting, noIssue: bal.noIssue,
      loggedKg: r2((rows as any[]).reduce((s, x) => s + x.kg, 0)), looseKg: r2((loose[0] as any).kg), byCategory, byWeek, matrix: (rows as any[]).map((x) => ({ week: x.week, dept: x.dept, category: x.category, kg: r2(x.kg), n: x.n })),
      note: "Issued less returned = good product packed + rejects weighed + waste weighed + not explained. Waste % is everything but the good product, out of what was issued. Only order lines whose jobs are all finished and packed are judged." };
}
router.get("/waste", view, async (req, res) => { try { res.json(await wasteReport(span(req.query), text(req.query.dept, 30))); } catch (e) { fail(res, e); } });

// Heads per machine: how many of a machine's heads were in use while it ran, by product.
router.get("/heads", view, async (req, res) => {
  try {
    const w = span(req.query); const ctx = await loadCtx();
    const runs = await query(`SELECT r.machine, m.heads AS "machineHeads", m.dept, j.product_code AS "productCode", greatest(1, r.heads)::int AS heads, r.metres::float AS metres, r.started_at, coalesce(r.ended_at, now()) AS ended_at
      FROM ax_runs r JOIN ax_machines m ON m.code = r.machine JOIN ax_jobs j ON j.id = r.job_id WHERE r.started_at >= to_timestamp($1/1000.0) AND r.started_at <= to_timestamp($2/1000.0) AND m.heads > 1`, [w.lo, w.hi]);
    const stops = await stopsAround((q, p) => query(q, p as unknown[]), runs as any);
    const by = new Map<string, any>();
    runs.forEach((r: any, k: number) => {
      const min = runMinutes({ start: new Date(r.started_at), end: new Date(r.ended_at) }, stops.filter((x) => x.i === k + 1).map((x) => ({ start: new Date(x.started_at), end: x.ended_at ? new Date(x.ended_at) : null, share: x.scope === "head" ? 1 / r.heads : 1 })), ctx.cal(r.dept));
      const key = r.machine + "|" + r.productCode;
      const g = by.get(key) || { machine: r.machine, machineHeads: r.machineHeads, productCode: r.productCode, runs: 0, headSum: 0, metres: 0, minutes: 0, headMin: 0 }; by.set(key, g);
      g.runs++; g.headSum += r.heads; g.metres += r.metres; g.minutes += min; g.headMin += min * r.heads;
    });
    const rows = [...by.values()].map(({ headSum, headMin, ...g }) => ({ ...g, avgHeads: r1(headSum / g.runs), util: g.minutes > 0 ? Math.round((headMin / (g.minutes * g.machineHeads)) * 100) : null, minutes: Math.round(g.minutes), metres: r1(g.metres) }))
      .sort((a, b) => a.machine.localeCompare(b.machine) || b.metres - a.metres);
    res.json({ from: w.from, to: w.to, rows });
  } catch (e) { fail(res, e); }
});

// Speeds the system measured against the speed in the product list (and the stopwatch).
router.get("/rates", view, async (req, res) => {
  try {
    const ctx = await loadCtx(); if (!ctx.rates.size) { res.json({ rows: [], total: 0, suspect: 0 }); return; }
    const codes = [...ctx.rates.keys()];
    const prods = await query("SELECT code, name, dept, run_rate_mpm::float AS rate, rate_source FROM ax_products WHERE code = ANY($1::text[])", [codes]);
    const dept = text(req.query.dept, 30);
    // those waiting for somebody to say they are right come first, then the biggest differences
    const all = prods.map((p: any) => { const m = ctx.rates.get(p.code)!; return { code: p.code, name: p.name, dept: p.dept, setRate: p.rate, source: p.rate_source, measured: r2(m.rate), runs: m.runs, diffPct: p.rate ? r1(((m.rate - p.rate) / p.rate) * 100) : null, suspect: speedSuspect(m.rate, p.rate) && !m.accepted, accepted: m.accepted, used: chooseRate(m, p.rate, 0, settingNum(ctx.st, "minRunsForMeasured", 3)).source === "measured" }; }).sort((a: any, b: any) => Math.abs(b.diffPct || 0) - Math.abs(a.diffPct || 0));
    const mine = all.filter((r: any) => !dept || r.dept === dept).sort((a: any, b: any) => Number(b.suspect && !b.used) - Number(a.suspect && !a.used) || Math.abs(b.diffPct ?? 0) - Math.abs(a.diffPct ?? 0) || a.code.localeCompare(b.code));
    const limit = req.query.all === "1" ? mine.length : Math.min(100, Math.max(1, int(req.query.limit, 60))), offset = Math.max(0, int(req.query.offset, 0));
    res.json({ rows: mine.slice(offset, offset + limit), total: mine.length, suspect: mine.filter((r: any) => r.suspect && !r.used).length });
  } catch (e) { fail(res, e); }
});

// Works every measured speed out again (after history has been loaded or corrected; a finished job does its own).
router.post("/rates/refresh", edit, async (_req, res) => { try { res.json({ products: await refreshSpeeds() }); } catch (e) { fail(res, e); } });

// A measured speed far from the product's own speed is only used once somebody has said it is right.
router.post("/rates/:code/accept", edit, async (req, res) => {
  try {
    const r = await query("UPDATE ax_speeds SET accepted_at = now() WHERE product_code = $1 RETURNING product_code", [text(req.params.code, 60)]);
    if (!r.length) throw missing("Measured speed");
    await event("plan", actor(req), "Measured speed accepted for " + r[0].product_code);
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// The value of an efficiency point, and what stops cost. The same machines, minutes, weeks and rate everywhere (ax/rates.ts).
router.get("/value", seesMoney, async (req, res) => {
  try {
    const ctx = await loadCtx(); const w = span({ from: addDays(saToday(), -27), to: saToday() }); const st = ctx.st;
    const rates = ratesOf(ctx); const counted = countedLabel(ctx); const weeks = settingNum(st, "weeksPerYear", 48), effPct = settingNum(st, "rateEfficiencyPct", 85);
    const lost = await lostReport(ctx, w); const up = await uptimeReport(ctx, w);
    // uptime and target of the counted machines only, so "what the gap costs" is priced on the same machines as "what a point is worth"
    const mine = up.machines.filter((m: any) => (ctx.machines.get(m.machine) as any)?.in_rate);
    const planned = mine.reduce((s: number, m: any) => s + m.plannedMin, 0), run = mine.reduce((s: number, m: any) => s + m.runMin, 0), off = mine.reduce((s: number, m: any) => s + m.offStdMin, 0);
    const uptime = planned ? uptimePct(run, planned, off) : null, target = planned ? r1(mine.reduce((s: number, m: any) => s + m.target * m.plannedMin, 0) / planned) : null;
    const gap = uptime === null || target === null ? null : Math.max(0, r1(target - uptime));
    const sh = rates.shared; const rand = (n: number) => Math.round(n).toLocaleString("en-ZA");
    res.json({ minuteRate: sh ? Math.round(sh.rate * 1000) / 1000 : null, counted, machines: rates.counted, weeks, effPct, yearlyCost: sh ? sh.yearlyCost : null, weekMinutes: sh ? sh.weekMinutes : 0, sharedMachines: sh ? sh.machines : 0,
      basis: sh ? "R " + rand(sh.yearlyCost) + " a year over " + rand(sh.weekMinutes) + " machine minutes a week (" + sh.machines + " machines) x " + weeks + " weeks at " + effPct + "%" : "",
      departments: [...rates.byDept.entries()].filter(([, r]) => r && r.own).map(([dept, r]) => ({ dept, name: (ctx.depts.get(dept) as any)?.name || dept, rate: Math.round(r!.rate * 1000) / 1000, machines: r!.machines, yearlyCost: r!.yearlyCost })),
      pointWeek: Math.round(rates.pointWeek * 100) / 100, pointValue: Math.round(rates.pointYear * 100) / 100, points: [1, 2, 3, 5].map((n) => ({ points: n, value: Math.round(rates.pointYear * n * 100) / 100 })),
      uptimePct: uptime, target, gap, gapCostWeek: gap === null ? null : Math.round(gap * rates.pointWeek), gapCostYear: gap === null ? null : Math.round(gap * rates.pointYear),
      last28: { uptimePct: up.total.uptimePct, lostMin: lost.totalMin, lostCost: lost.totalCost, annualised: lost.annualCost }, note: "One efficiency point is 1% of the machine minutes of " + counted + " at the minute rate. A week is the year divided by " + weeks + " weeks." });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- home and the factory floor screens
const mins = (since: unknown) => since ? Math.max(0, Math.round((Date.now() - new Date(since as string).getTime()) / 60000)) : 0;

/**
 * The changeover a wall screen tile should show: the one going on, when the machine is not making anything yet or it has run past its target (Settings, Targets).
 * A stop for some other reason is the better thing to show. A restart of the same product is never called over.
 */
export function tileChangeover(t: any): { minutes: number; target: number | null; over: boolean; late: boolean } | null {
  const co = t.changeover; if (!co || !co.going || t.state === "down") return null;
  if ((t.stops || []).some((s: any) => s.scope === "machine" && !/^changeover/i.test(s.reason))) return null;
  const over = !co.restart && co.target !== null && co.minutes > co.target;
  return over || t.state !== "running" ? { minutes: co.minutes, target: co.target, over, late: !!co.late } : null;
}

/** Green, amber or red for a machine tile, with the words for it. Rules: stopped past the red line (Settings, Targets), down, a changeover half as long again as its target, or a job that will be late is red; any other stop or changeover, a head stop, a paused job or a job at risk is amber. */
export function tileColour(t: any, risk: string, redAfter: number | null): { colour: "green" | "amber" | "red" | "grey"; why: string } {
  if (t.state === "down") return { colour: "red", why: "Machine down" };
  const co = tileChangeover(t);
  if (co) return { colour: co.late ? "red" : "amber", why: (co.over ? "Changeover running over: " : "Changeover: ") + co.minutes + " min" + (co.target === null ? "" : ", target " + co.target) };
  const stop = (t.stops || []).find((s: any) => s.scope === "machine");
  if (stop) { const m = mins(stop.startedAt); return redAfter !== null && m >= redAfter ? { colour: "red", why: "Stopped " + m + " min: " + stop.reason } : { colour: "amber", why: "Stopped: " + stop.reason }; }
  if ((t.stops || []).length) return { colour: "amber", why: "Head stopped: " + t.stops[0].reason };
  if (t.state === "running") return risk === "late" ? { colour: "red", why: "Will finish late" } : risk === "at_risk" ? { colour: "amber", why: "At risk of finishing late" } : { colour: "green", why: "Running on track" };
  if (t.state === "paused") return { colour: "amber", why: "Job paused" };
  return t.next && t.next.length ? { colour: "amber", why: "Waiting to start " + t.next[0].no } : { colour: "grey", why: "Nothing planned" };
}

router.get("/tv", view, async (req, res) => {
  try {
    const dept = text(req.query.dept, 30); const ctx = await loadCtx(); const pack = settingNum(ctx.st, "packLeadDays", 1), buf = settingNum(ctx.st, "bufferDays", 1);
    const t = await tiles(dept, "", ctx);
    const ids = t.flatMap((x: any) => x.running.map((j: any) => j.id));
    const jobs = ids.length ? await query("SELECT j.*, o.no AS order_no, o.due AS order_due FROM ax_jobs j LEFT JOIN ax_orders o ON o.id = j.order_id WHERE j.id = ANY($1::int[])", [ids]) : [];
    const risk = new Map(jobs.map((j: any) => [j.id, jobOut(j, pack, buf).risk]));
    const today = new Date(); const w = { lo: new Date(saToday() + "T00:00:00+02:00").getTime(), hi: Date.now(), from: saToday(), to: saToday(), days: 1 };
    const [up, metres, rej] = await Promise.all([uptimeReport(ctx, w, dept), query("SELECT coalesce(sum(o.metres),0)::float AS m FROM ax_output o JOIN ax_machines m ON m.code = o.machine WHERE o.kind = 'metres' AND o.at >= to_timestamp($1/1000.0) AND ($2::text = '' OR m.dept = $2)", [w.lo, dept]), query("SELECT coalesce(sum(kg),0)::float AS kg FROM ax_rejects WHERE at >= to_timestamp($1/1000.0) AND ($2::text = '' OR dept = $2)", [w.lo, dept])]);
    const tiles2 = t.map((x: any) => { const j = x.running.find((r: any) => r.status === "running") || x.running[0]; const rk = j ? (risk.get(j.id) as string) || "no_date" : "no_date"; const sm = pickTarget(ctx.targets, "stop_min", { machine: x.code, dept: x.dept }, saToday()); const c = tileColour(x, rk, sm ? sm.warn ?? sm.value : null); const stop = (x.stops || []).find((s: any) => s.scope === "machine") || (x.stops || [])[0];
      return { code: x.code, name: x.name, dept: x.dept, heads: x.heads, state: x.state, colour: c.colour, why: c.why, jobs: x.running.map((r: any) => ({ no: r.no, productCode: r.productCode, customer: r.customer, metres: Number(r.metres), producedM: r1(Number(r.producedM)), pct: Number(r.metres) ? Math.min(100, Math.round((Number(r.producedM) / Number(r.metres)) * 100)) : 0, plannedEnd: r.plannedEnd, due: r.due, status: r.status, operator: r.operator, lane: r.lane, heads: r.heads })), risk: rk,
        stop: stop ? { reason: stop.reason, minutes: mins(stop.startedAt), scope: stop.scope } : null, changeover: tileChangeover(x), next: x.next.slice(0, 1).map((n: any) => ({ no: n.no, productCode: n.productCode })) }; });
    const c = (k: string) => tiles2.filter((x) => x.colour === k).length;
    res.json({ now: today.toISOString(), dept, kpis: { green: c("green"), amber: c("amber"), red: c("red"), grey: c("grey"), running: tiles2.filter((x) => x.state === "running").length, metresToday: r1(metres[0].m), rejectKgToday: r2(rej[0].kg), uptimeToday: up.total.uptimePct, target: up.total.target, warn: up.total.warn }, machines: tiles2 });
  } catch (e) { fail(res, e); }
});

// The home page: what needs attention today, in a handful of numbers.
router.get("/home", view, async (req, res) => {
  try {
    await freshen();
    const ctx = await loadCtx(); const pack = settingNum(ctx.st, "packLeadDays", 1), buf = settingNum(ctx.st, "bufferDays", 1);
    const week = span({}); const today = { lo: new Date(saToday() + "T00:00:00+02:00").getTime(), hi: Date.now(), from: saToday(), to: saToday(), days: 1 };
    const [jobs, t, up, lost, rej, packed, fin, orders, low, drafts, longStops, chg, known] = await Promise.all([
      query("SELECT j.*, o.no AS order_no, o.due AS order_due FROM ax_jobs j LEFT JOIN ax_orders o ON o.id = j.order_id WHERE j.status IN ('queued','draft','planned','ready','running','stopped') AND j.kind = 'main'"),
      tiles("", "", ctx), uptimeReport(ctx, week), lostReport(ctx, week),
      query("SELECT coalesce(sum(kg),0)::float AS kg, count(*)::int AS n FROM ax_rejects WHERE at >= to_timestamp($1/1000.0)", [week.lo]),
      query("SELECT coalesce(sum(metres) FILTER (WHERE kind = 'unit'),0)::float AS m, count(*) FILTER (WHERE kind = 'unit')::int AS units FROM ax_units WHERE status <> 'void' AND packed_at >= to_timestamp($1/1000.0)", [today.lo]),
      query("SELECT count(*) FILTER (WHERE kind = 'box')::int AS boxes, (coalesce(sum(metres) FILTER (WHERE kind = 'unit'),0) + coalesce((SELECT sum(qty) FROM ax_stock_moves WHERE unit = 'm'),0))::float AS metres FROM ax_units WHERE status IN ('stock','allocated')"),
      query("SELECT count(*) FILTER (WHERE status <> 'cancelled')::int AS total FROM ax_orders"),
      query("SELECT count(*)::int AS n FROM ax_materials m WHERE m.active AND m.min_qty > 0 AND coalesce((SELECT sum(qty) FROM ax_mat_lots l WHERE l.material_code = m.code AND l.status = 'in_stock'),0) < m.min_qty"),
      query("SELECT dept, count(*)::int AS n FROM ax_jobs WHERE status = 'draft' AND kind = 'main' GROUP BY dept"),
      query("SELECT machine, reason, started_at FROM ax_stops WHERE ended_at IS NULL AND scope = 'machine' ORDER BY started_at LIMIT 10"),
      query("SELECT count(*)::int AS n, round(avg(total_min))::int AS avg, round(avg(target_min))::int AS target FROM ax_changeovers WHERE size <> 'restart' AND first_good_at >= to_timestamp($1/1000.0)", [new Date(mondayOf(saToday()) + "T00:00:00+02:00").getTime()]),
      readiness(),
    ]);
    const out = jobs.map((j: any) => jobOut(j, pack, buf));
    const late = out.filter((j) => j.risk === "late"), risky = out.filter((j) => j.risk === "at_risk");
    // what last night's check found, for the people who can look into it
    const found = DEMO_MODE || hasPerm((res.locals.perms as string[] | undefined) ?? [], "ax.admin") ? (await lastHealth())?.problems ?? 0 : 0;
    res.json({ today: saToday(), health: found,
      orders: { total: orders[0].total, jobsOpen: out.length, unplanned: out.filter((j) => j.status === "queued").length, late: late.length, atRisk: risky.length },
      machines: { total: t.length, running: t.filter((m: any) => m.state === "running").length, stopped: t.filter((m: any) => m.state === "stopped").length, paused: t.filter((m: any) => m.state === "paused").length, down: t.filter((m: any) => m.state === "down").length, idle: t.filter((m: any) => m.state === "idle").length },
      uptime: { pct: up.total.uptimePct, target: up.total.target, warn: up.total.warn, depts: up.depts.map((d) => ({ dept: d.dept, name: d.name, pct: d.uptimePct, target: d.target })) },
      lost: { minutes: lost.totalMin, cost: lost.totalCost, top: lost.pareto.slice(0, 3) }, changeovers: chg[0], ready: { pct: known.pct, products: known.products },
      rejects: { kgWeek: r2(rej[0].kg), entries: rej[0].n }, packedToday: { metres: r1(packed[0].m), units: packed[0].units }, finished: fin[0], rawBelowMin: low[0].n, drafts,
      attention: { late: late.slice(0, 6).map((j) => ({ no: j.no, orderNo: j.orderNo, customer: j.customer, product: j.productCode, due: j.due, machine: j.machine, plannedEnd: j.plannedEnd })), stops: longStops.map((s: any) => ({ machine: s.machine, reason: s.reason, minutes: mins(s.started_at) })).filter((s: any) => s.minutes >= 10) } });
  } catch (e) { fail(res, e); }
});

export default router;
