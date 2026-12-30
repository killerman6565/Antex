import { query } from "../lib/pg";
import { changeoverSize, changeoverSplit, changeoverLate, pickTarget, workingMinutesBetween, saDay } from "@workspace/production-calc/antex";
import { loadCals } from "./calendar";
import { loadTargets } from "./targets";
import type { Q } from "./util";
import { r1 } from "./util";
import { ratesOf } from "./rates";
import { mondayOf } from "./hr";
import { PRICE_NOW } from "./costing";
import type { Ctx } from "./engine";

// The changeover clock. It runs from the old job ending (and there being a next job to change to) until the set-up is signed or the first
// metres are booked. It is filled by what the tablet already does: finish, start, the set-up sheet and booking metres. Stops are never
// added to it, so lost time does not change; a "Changeover" stop the operator pressed is linked to it and may start the clock earlier.

const run: Q = (s, p) => query(s, p as unknown[]);
type Job = { id: number; product_code: string; dept: string; ready_at: Date | string | null };
type Place = { machine: string; lane: number; heads: number };
const OVERLAP = "lane <= $2::int + $3::int - 1 AND lane + heads - 1 >= $2::int";

export async function sides(q: Q, from: string, to: string) {
  const rows = await q("SELECT code, family, width_mm FROM ax_products WHERE code = ANY($1::text[])", [[from, to]]);
  const side = (code: string) => { const p = rows.find((r: any) => r.code === code); return { code, family: p?.family || "", widthMm: p?.width_mm == null ? null : Number(p.width_mm) }; };
  return changeoverSize(side(from), side(to));
}

/** The changeover going on for this job on these heads, opened now if the old job has ended and none was opened. Null when this is not one. */
export async function openFor(q: Q, job: Job, at: Date, p: Place): Promise<any | null> {
  const params = [p.machine, p.lane, p.heads];
  const open = (await q("SELECT * FROM ax_changeovers WHERE machine = $1 AND first_good_at IS NULL AND " + OVERLAP + " ORDER BY ended_at LIMIT 1 FOR UPDATE", params))[0];
  if (open) {
    if (open.to_job === job.id) return open;
    // the plan changed, or the operator picked another job: the clock keeps running, now towards this one
    return (await q("UPDATE ax_changeovers SET to_job = $2, to_product = $3, size = $4 WHERE id = $1 RETURNING *", [open.id, job.id, job.product_code, await sides(q, open.from_product, job.product_code)]))[0];
  }
  // the old job has not ended yet: there is nothing to time
  if ((await q("SELECT 1 FROM ax_runs WHERE machine = $1 AND ended_at IS NULL AND job_id <> $4 AND " + OVERLAP + " LIMIT 1", [...params, job.id])).length) return null;
  const prev = (await q("SELECT r.job_id, r.ended_at, j.product_code FROM (SELECT * FROM ax_runs WHERE machine = $1 AND ended_at IS NOT NULL AND " + OVERLAP + ") r JOIN ax_jobs j ON j.id = r.job_id ORDER BY r.ended_at DESC, r.id DESC LIMIT 1", params))[0];
  if (!prev || prev.job_id === job.id) return null;
  // the machine has already made its first good metre since then
  if ((await q("SELECT 1 FROM ax_changeovers WHERE machine = $1 AND first_good_at >= $4 AND " + OVERLAP + " LIMIT 1", [...params, prev.ended_at])).length) return null;
  const ended = new Date(prev.ended_at), ready = job.ready_at ? new Date(job.ready_at) : ended;
  let clock = new Date(Math.min(at.getTime(), Math.max(ended.getTime(), ready.getTime())));
  // a "Changeover" stop pressed after the old job's last booking is this changeover's start, even if the machine was restarted to close that job
  const stop = (await q(`SELECT id, started_at FROM ax_stops WHERE machine = $1 AND scope = 'machine' AND reason ILIKE 'changeover%' AND started_at <= $2 AND coalesce(ended_at, $2) >= $3::timestamptz - interval '2 hours'
      AND started_at >= coalesce((SELECT max(at) FROM ax_output WHERE job_id = $4), $3::timestamptz - interval '2 hours') ORDER BY started_at LIMIT 1`, [p.machine, at, ended, prev.job_id]))[0];
  if (stop && new Date(stop.started_at) < clock) clock = new Date(stop.started_at);
  return (await q(`INSERT INTO ax_changeovers (machine, lane, heads, dept, from_job, to_job, from_product, to_product, size, ended_at, stop_id)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING RETURNING *`, [p.machine, p.lane, p.heads, job.dept, prev.job_id, job.id, prev.product_code, job.product_code, await sides(q, prev.product_code, job.product_code), clock, stop?.id || null]))[0] || null;
}

/** Somebody has started setting up. Only the first time counts. */
export async function setupStarted(q: Q, job: Job, at: Date, p: Place, who: string): Promise<any | null> {
  const row = await openFor(q, job, at, p); if (!row || row.setup_at) return row;
  return (await q("UPDATE ax_changeovers SET setup_at = greatest(ended_at, $2::timestamptz), setter = $3 WHERE id = $1 RETURNING *", [row.id, at, who]))[0];
}

/** The target for this machine: what Settings, Targets says, else the department's changeover figure (est.). */
export async function targetFor(q: Q, machine: string, dept: string, day: string): Promise<number | null> {
  const [m, d] = await Promise.all([q("SELECT grp FROM ax_machines WHERE code = $1", [machine]), q("SELECT changeover_min FROM ax_departments WHERE key = $1", [dept])]);
  const t = pickTarget(await loadTargets(), "changeover_min", { machine, group: m[0]?.grp, dept }, day);
  return t?.value ?? (d[0] ? Number(d[0].changeover_min) || null : null);
}

const breakdownsIn = (q: Q, machine: string, from: Date, to: Date) => q("SELECT started_at, coalesce(ended_at, $3) AS ended_at FROM ax_breakdowns WHERE machine = $1 AND started_at < $3 AND coalesce(ended_at, $3) > $2", [machine, from, to])
  .then((rows) => rows.map((b: any) => ({ from: new Date(b.started_at), to: new Date(b.ended_at) })));

/** Good product: the set-up was signed or metres were booked. Closes the changeover, if there is one. */
export async function firstGood(q: Q, job: Job, at: Date, p: Place, who: string): Promise<void> {
  const row = await openFor(q, job, at, p); if (!row) return;
  const from = new Date(row.ended_at), end = at < from ? from : at;
  const split = changeoverSplit({ from, setupAt: row.setup_at ? new Date(row.setup_at) : null, firstGoodAt: end, breakdowns: await breakdownsIn(q, row.machine, from, end) }, (await loadCals(q))(row.dept));
  await q("UPDATE ax_changeovers SET first_good_at = $2, waiting_min = $3, setup_min = $4, total_min = $5, target_min = $6, setter = CASE WHEN setter = '' THEN $7 ELSE setter END WHERE id = $1",
    [row.id, end, split.waitingMin, split.setupMin, split.totalMin, await targetFor(q, row.machine, row.dept, saDay(end)), who]);
}

/** A job just finished: if another job is waiting on the same heads, the clock starts for it now. */
export async function openForNext(q: Q, done: { id: number; kind: string }, at: Date, p: Place): Promise<void> {
  const next = (await q("SELECT id, product_code, dept, ready_at, lane, heads FROM ax_jobs WHERE machine = $1 AND id <> $4 AND kind = $5 AND status IN ('planned','ready') AND " + OVERLAP + " ORDER BY seq, id LIMIT 1", [p.machine, p.lane, p.heads, done.id, done.kind]))[0];
  if (next) await openFor(q, next, at, p);
}

/** What the tablet shows: the clock that is running on a machine, and one that ran long and has not been explained yet. */
export async function forTiles(codes: string[], q: Q = run): Promise<Map<string, any>> {
  const rows = await q(`SELECT c.*, j.no AS to_no FROM ax_changeovers c JOIN ax_jobs j ON j.id = c.to_job
    WHERE c.machine = ANY($1::text[]) AND ((c.first_good_at IS NULL AND j.machine = c.machine AND j.status NOT IN ('done','cancelled')) OR (c.first_good_at > now() - interval '2 hours' AND c.reason = '' AND c.size <> 'restart'))
    ORDER BY (c.first_good_at IS NULL), c.ended_at`, [codes]);
  const out = new Map<string, any>(); if (!rows.length) return out;
  const cals = await loadCals(q), now = new Date();
  for (const r of rows) {
    const going = !r.first_good_at;
    const minutes = going ? Math.round(workingMinutesBetween(new Date(r.ended_at), now, cals(r.dept))) : Number(r.total_min);
    const target = going ? await targetFor(q, r.machine, r.dept, saDay(now)) : r.target_min == null ? null : Number(r.target_min);
    const late = r.size !== "restart" && changeoverLate(minutes, target);
    if (!going && !late) continue;
    // the running one comes last in the order above, so it replaces an older unexplained one
    out.set(r.machine, { id: r.id, toJob: r.to_job, toNo: r.to_no, going, since: r.ended_at, setupAt: r.setup_at, minutes, target, late, reason: r.reason, restart: r.size === "restart" });
  }
  return out;
}

/** The changeovers that finished in a period: worst machines, waiting against setting up, by week and by setter. Restarts of the same product are listed, not averaged. */
export async function changeoverReport(ctx: Ctx, w: { lo: number; hi: number; from: string; to: string }, dept = "") {
  const rates = ratesOf(ctx);
  const rows = await query(`SELECT c.id, c.machine, c.dept, c.from_product, c.to_product, c.size, c.first_good_at, c.waiting_min::float AS w, c.setup_min::float AS s, c.total_min::float AS t, c.target_min::float AS target, c.setter, c.reason,
      (SELECT coalesce(sum(r.kg), 0)::float FROM ax_rejects r WHERE r.machine = c.machine AND (r.job_id = c.to_job OR r.job_id IS NULL) AND r.at >= c.ended_at AND r.at <= c.first_good_at + interval '15 minutes') AS kg,
      (SELECT sum(b.kg_per_100m * ${PRICE_NOW}) / nullif(sum(b.kg_per_100m) FILTER (WHERE ${PRICE_NOW} IS NOT NULL), 0) FROM ax_bom b JOIN ax_materials m ON m.code = b.material_code WHERE b.product_code = c.to_product)::float AS yarn
    FROM ax_changeovers c WHERE c.first_good_at >= to_timestamp($1 / 1000.0) AND c.first_good_at <= to_timestamp($2 / 1000.0) AND ($3::text = '' OR c.dept = $3) ORDER BY c.first_good_at DESC LIMIT 2000`, [w.lo, w.hi, dept]);
  const list = rows.map((r: any) => {
    const rate = rates.machine(r.machine), minutes = Number(r.t), rejectKg = r1(Number(r.kg));
    const cost = rate === null || (rejectKg > 0 && r.yarn === null) ? null : Math.round(minutes * rate + rejectKg * Number(r.yarn || 0)); // cannot say beats a wrong number
    return { id: r.id, machine: r.machine, dept: r.dept, day: saDay(new Date(r.first_good_at)), from: r.from_product, to: r.to_product, size: r.size, waiting: r.w, setup: r.s, total: minutes, target: r.target, setter: r.setter, reason: r.reason, rejectKg, cost, late: r.size !== "restart" && changeoverLate(minutes, r.target) };
  });
  const counted = list.filter((r: any) => r.size !== "restart");
  const avg = (xs: (number | null)[]) => { const v = xs.filter((x): x is number => x !== null); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null; };
  const sumCost = (xs: any[]) => { const v = xs.filter((x) => x.cost !== null); return v.length ? v.reduce((a, x) => a + x.cost, 0) : null; };
  const group = (key: (r: any) => string) => [...counted.reduce((m: Map<string, any[]>, r: any) => m.set(key(r), [...(m.get(key(r)) || []), r]), new Map<string, any[]>())].map(([k, rs]) => ({
    key: k, n: rs.length, avg: avg(rs.map((r) => r.total)), waiting: avg(rs.map((r) => r.waiting)), setup: avg(rs.map((r) => r.setup)), minutes: Math.round(rs.reduce((a, r) => a + r.total, 0)), late: rs.filter((r) => r.late).length, cost: sumCost(rs),
  }));
  return {
    from: w.from, to: w.to,
    total: { n: counted.length, restarts: list.length - counted.length, avg: avg(counted.map((r: any) => r.total)), waiting: avg(counted.map((r: any) => r.waiting)), setup: avg(counted.map((r: any) => r.setup)), minutes: Math.round(counted.reduce((a: number, r: any) => a + r.total, 0)), late: counted.filter((r: any) => r.late).length, cost: sumCost(counted) },
    byMachine: group((r) => r.machine).sort((a, b) => b.minutes - a.minutes),
    byWeek: group((r) => mondayOf(r.day)).sort((a, b) => a.key.localeCompare(b.key)),
    bySetter: group((r) => r.setter || "Not recorded").sort((a, b) => b.n - a.n),
    list: list.slice(0, 200),
  };
}

/** Sample changeovers in front of the sample jobs that ran, so the report and the board have something to show. Marked source = sample. */
export async function sampleChangeovers(q: Q, R: () => number): Promise<number> {
  const runs = await q("SELECT r.job_id, r.machine, r.heads, r.started_at, j.dept, j.product_code FROM ax_runs r JOIN ax_jobs j ON j.id = r.job_id WHERE r.operator = 'sample' ORDER BY r.started_at, r.id");
  const cals = await loadCals(q), before = new Map<string, string>(), reasons = ["Waiting for a setter", "Waiting for yarn or a beam", "Set-up trouble, adjusting"];
  let n = 0;
  for (const r of runs) {
    const from = before.get(r.dept); before.set(r.dept, r.product_code);
    if (!from) continue;
    const start = new Date(r.started_at), setup = new Date(start.getTime() + (5 + Math.floor(R() * 30)) * 60e3), good = new Date(setup.getTime() + (20 + Math.floor(R() * 75)) * 60e3);
    if (good > new Date()) continue;
    const split = changeoverSplit({ from: start, setupAt: setup, firstGoodAt: good }, cals(r.dept)), target = await targetFor(q, r.machine, r.dept, saDay(good));
    await q(`INSERT INTO ax_changeovers (machine, lane, heads, dept, to_job, from_product, to_product, size, ended_at, setup_at, first_good_at, waiting_min, setup_min, total_min, target_min, setter, reason, source)
      VALUES ($1,1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'sample')`, [r.machine, r.heads, r.dept, r.job_id, from, r.product_code, await sides(q, from, r.product_code), start, setup, good,
      split.waitingMin, split.setupMin, split.totalMin, target, "Sample setter " + (1 + (n % 2)), from !== r.product_code && changeoverLate(split.totalMin, target) ? reasons[n % reasons.length] : ""]);
    n++;
  }
  return n;
}
