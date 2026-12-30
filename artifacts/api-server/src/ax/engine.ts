import { query, withTx } from "../lib/pg";
import { nextDocNo } from "../lib/docNumbers";
import { logger } from "../lib/logger";
import { durationMin, addWorkingMinutes, workStart, placeAroundBlocks, chooseRate, planStatus, saDay, splitMetres, plannedChangeover, changeoverSize, pickTarget, saToday, type Cal, type TargetRow } from "@workspace/production-calc/antex";
import { settings, settingNum, event, type Q } from "./util";
import { calOf, specialDays } from "./calendar";
import { loadTargets } from "./targets";

// The planning engine. Machine time, not people time: a job takes metres / (run rate x heads) planned minutes on its machine, laid out on the department's calendar.
// Jobs on one machine run in sequence order. In a department with lanes on, jobs on different heads of one machine run side by side.
// A main job cannot start before the prep jobs (warping, winding) that feed it have finished. Everything here is a suggestion: supervisors decide.

export type Ctx = {
  now: Date;
  depts: Map<string, any>; machines: Map<string, any>; routes: Map<string, any[]>;
  st: Record<string, any>; planEff: number;
  rates: Map<string, { rate: number; runs: number; accepted: boolean }>;
  own: Map<string, number>; // the speed in the product list, for products that have one
  tapes: Map<string, number>; // tapes across, for the products that make more than one side by side
  cal: (dept: string) => Cal;
  targets: TargetRow[]; // Settings, Targets (ax/targets.ts)
  blocks?: Map<string, { from: Date; to: Date }[]>; // planned stops per machine (services, shutdowns): the machine is not available then
  history: Map<string, number[]>; // real changeovers, newest first, by department and size ("knitting|small")
  sides: Map<string, { family: string; widthMm: number | null }>; // what a change from one product to another is judged on
};

const ACTIVE = ["draft", "planned", "ready", "running", "stopped"];

export async function loadCtx(): Promise<Ctx> {
  const [depts, machines, routes, st, rateRows, blockRows, ownRows, tapeRows, special, targets, changeRows, sideRows] = await Promise.all([
    query("SELECT * FROM ax_departments"), query("SELECT * FROM ax_machines WHERE active"), query("SELECT key, steps FROM ax_routes"), settings(),
    query("SELECT product_code AS code, runs, m_per_min::float AS rate, accepted_at IS NOT NULL AS accepted FROM ax_speeds WHERE m_per_min > 0"),
    query("SELECT machine, starts_at, ends_at FROM ax_blocks WHERE ends_at > now() ORDER BY starts_at"),
    query("SELECT code, run_rate_mpm::float AS rate FROM ax_products WHERE run_rate_mpm > 0"),
    query("SELECT code, tapes_across AS tapes FROM ax_products WHERE tapes_across > 1"),
    specialDays(),
    loadTargets(),
    query("SELECT dept, size, total_min::float AS m FROM (SELECT dept, size, total_min, row_number() OVER (PARTITION BY dept, size ORDER BY first_good_at DESC, id DESC) AS n FROM ax_changeovers WHERE first_good_at IS NOT NULL AND size <> 'restart') x WHERE n <= 10 ORDER BY dept, size, n"),
    query("SELECT code, family, width_mm FROM ax_products WHERE code IN (SELECT product_code FROM ax_jobs WHERE status IN ('queued','draft','planned','ready','running','stopped'))"),
  ]);
  const history = new Map<string, number[]>();
  for (const r of changeRows) history.set(r.dept + "|" + r.size, [...(history.get(r.dept + "|" + r.size) || []), r.m]);
  const blocks = new Map<string, { from: Date; to: Date }[]>();
  for (const b of blockRows) { const l = blocks.get(b.machine) || []; l.push({ from: new Date(b.starts_at), to: new Date(b.ends_at) }); blocks.set(b.machine, l); }
  const rates = new Map<string, { rate: number; runs: number; accepted: boolean }>(rateRows.map((r: any) => [r.code, { rate: r.rate, runs: r.runs, accepted: r.accepted }])); // worked out when jobs finish (ax/speeds.ts)
  const dm = new Map<string, any>(depts.map((d: any) => [d.key, d]));
  const cals = new Map<string, Cal>(depts.map((d: any) => [d.key, calOf(d, special)]));
  return {
    now: new Date(), targets, depts: dm, machines: new Map(machines.map((m: any) => [m.code, m])), routes: new Map(routes.map((r: any) => [r.key, r.steps])),
    st, planEff: settingNum(st, "planEfficiencyPct", 85), rates, own: new Map(ownRows.map((r: any) => [r.code, r.rate])), tapes: new Map(tapeRows.map((r: any) => [r.code, Number(r.tapes)])), blocks,
    history, sides: new Map(sideRows.map((r: any) => [r.code, { family: r.family || "", widthMm: r.width_mm == null ? null : Number(r.width_mm) }])),
    cal: (dept) => cals.get(dept) || calOf(dm.get(dept), special),
  };
}

/** Minutes to plan between two products on a machine: what changeovers of that size have really taken lately, else the usual figure. */
export function changeoverFor(ctx: Ctx, from: string, to: string, dept: string, machine = ""): { minutes: number; n: number; from: "history" | "usual"; size: string } {
  const side = (code: string) => ({ code, ...ctx.sides.get(code) });
  const size = changeoverSize(side(from), side(to));
  if (size === "restart") return { minutes: 0, n: 0, from: "usual", size };
  const usual = pickTarget(ctx.targets, "changeover_min", { machine, group: (ctx.machines.get(machine) as any)?.grp, dept }, saToday())?.value ?? Number(ctx.depts.get(dept)?.changeover_min || 0);
  return { ...plannedChangeover(ctx.history.get(dept + "|" + size) || [], usual), size };
}

/** The speed to plan a product at: measured if there are enough runs, then the product's own, then the department's default. The product's own is found here if the caller has not got it. */
export function rateFor(ctx: Ctx, code: string, productRate: number | null | undefined, dept: string) {
  const d = ctx.depts.get(dept);
  return chooseRate(ctx.rates.get(code), productRate === null || productRate === undefined ? ctx.own.get(code) ?? null : Number(productRate), d ? Number(d.default_rate) : 3, settingNum(ctx.st, "minRunsForMeasured", 3));
}

export const mainStep = (ctx: Ctx, route: string) => (ctx.routes.get(route) || []).find((s: any) => s.kind === "main");
export const productGroupKey = (code: string, name: string, family?: string) => (family || code.replace(/[^A-Z]/g, "").slice(0, 2)) + "|" + ((/(\d+(?:\.\d+)?)\s*mm/i.exec(name) || [])[1] || code.replace(/\D/g, "").slice(0, 3));

// ---------------------------------------------------------------- the scheduler

type LaneState = { free: Date; last: string };
export type SimJob = { tapes?: number; id: number; kind: string; machine: string; lane: number; heads: number; seq: number; status: string; metres: number; produced: number; rate: number; product: string; dept: string; actualStart: Date | null; parent?: number | null; feeds: number | null; fixedMin?: number | null };
export type SimOut = { start: Date; end: Date; minutes: number };

/** The minutes a job needs on its machine. Prep jobs carry their own fixed minutes; main jobs are metres over rate. */
export function jobMinutes(ctx: Ctx, j: SimJob): number {
  if (j.fixedMin && j.fixedMin > 0) return j.fixedMin;
  const left = Math.max(0, j.metres - (j.status === "running" || j.status === "stopped" ? j.produced : 0));
  return durationMin(left / Math.max(1, j.tapes || 1), j.rate, j.heads, ctx.planEff);
}

/** Lays out the given jobs (all of one department) in sequence order, per machine lane, prep before main. Returns start and end for each. */
export function simulate(ctx: Ctx, jobs: SimJob[], dept: string, state: Map<string, LaneState> = new Map(), endOf: Map<number, Date> = new Map(), cordAt: Map<number, Date> = new Map()): Map<number, SimOut> {
  const cal = ctx.cal(dept), out = new Map<number, SimOut>();
  const order = [...jobs].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "prep" ? -1 : 1) || a.machine.localeCompare(b.machine) || a.seq - b.seq);
  const key = (m: string, l: number) => m + "|" + l;
  const start0 = workStart(ctx.now, cal);
  // where `mins` of work starting at `from` lands on this machine: round any planned stop
  const place = (machine: string, from: Date, mins: number) => { const b = ctx.blocks && ctx.blocks.get(machine); if (b && b.length) return placeAroundBlocks(from, mins, cal, b); const s = workStart(from, cal); return { start: s, end: addWorkingMinutes(s, mins, cal) }; };
  for (const j of order) {
    if (!j.machine) continue;
    const lanes: number[] = []; for (let i = 0; i < Math.max(1, j.heads); i++) lanes.push(j.lane + i);
    let free = start0, last = "";
    for (const l of lanes) { const s = state.get(key(j.machine, l)); if (s) { if (s.free > free) free = s.free; last = s.last; } }
    const mins = jobMinutes(ctx, j);
    let start = free;
    if (j.status === "running" || j.status === "stopped") { start = j.actualStart || free; const end = place(j.machine, free > ctx.now ? free : start0, mins).end; out.set(j.id, { start, end, minutes: mins }); endOf.set(j.id, end); for (const l of lanes) state.set(key(j.machine, l), { free: end, last: j.product }); continue; }
    // a main job waits for its prep jobs
    if (j.kind === "main") for (const [id, e] of endOf) { const p = jobs.find((x) => x.id === id); if (p && p.feeds === j.id && e > start) start = e; }
    // a lace waits for its cord, wherever the cord is made (a part split off a job waits for the same cord)
    if (j.kind === "main") { const c = cordAt.get(j.id) || cordAt.get(j.parent || 0); if (c && c > start) start = c; }
    if (last && last !== j.product && j.kind === "main") start = addWorkingMinutes(start, changeoverFor(ctx, last, j.product, dept, j.machine).minutes, cal);
    const placed = place(j.machine, start, mins); start = placed.start; const end = placed.end;
    out.set(j.id, { start, end, minutes: mins }); endOf.set(j.id, end);
    for (const l of lanes) state.set(key(j.machine, l), { free: end, last: j.product });
  }
  return out;
}

export const toSim = (r: any, ctx: Ctx): SimJob => ({ id: r.id, kind: r.kind, machine: r.machine, lane: Number(r.lane) || 1, heads: Number(r.heads) || 1, seq: Number(r.seq), status: r.status, metres: Number(r.metres), produced: Number(r.produced_m), rate: Number(r.rate_mpm) || rateFor(ctx, r.product_code, null, r.dept).rate, product: r.product_code, dept: r.dept, actualStart: r.actual_start ? new Date(r.actual_start) : null, feeds: r.feeds_job, parent: r.parent_job, tapes: r.actual_start ? Number(r.tapes_across) || 1 : ctx.tapes.get(r.product_code) || 1, fixedMin: r.kind === "prep" ? Number((r.beams && r.beams.minutes) || 0) || null : null });

/** When the cord for each waiting job is planned to be ready: taken from this working-out where the cord is in the same department, else from its saved plan. */
export async function cordEnds(q: Q, jobs: SimJob[], res: Map<number, SimOut>): Promise<Map<number, Date>> {
  const ids = jobs.filter((j) => j.kind === "main").flatMap((j) => (j.parent ? [j.id, j.parent] : [j.id]));
  const out = new Map<number, Date>(); if (!ids.length) return out;
  for (const f of await q("SELECT id, feeds_job, planned_end FROM ax_jobs WHERE kind = 'main' AND feeds_job = ANY($1::int[]) AND status NOT IN ('done','cancelled')", [ids])) {
    const end = res.get(f.id)?.end || (f.planned_end ? new Date(f.planned_end) : null);
    if (end && (!out.get(f.feeds_job) || end > out.get(f.feeds_job)!)) out.set(f.feeds_job, end);
  }
  return out;
}

/** Recomputes planned_start and planned_end for every active job of a department. Cheap enough to run after every change. */
export async function recalcDept(dept: string, ctx?: Ctx, q: Q = (s, p) => query(s, p as unknown[])): Promise<number> {
  const c = ctx || await loadCtx();
  const rows = await q("SELECT * FROM ax_jobs WHERE dept = $1 AND status = ANY($2::text[]) AND machine <> ''", [dept, ACTIVE]);
  if (!rows.length) return 0;
  const sims = rows.map((r: any) => toSim(r, c)); let res = simulate(c, sims, dept);
  const cords = await cordEnds(q, sims, res); if (cords.size) res = simulate(c, sims, dept, new Map(), new Map(), cords);
  const ids = [...res.keys()];
  await q("UPDATE ax_jobs j SET planned_start = t.s, planned_end = t.e, updated_at = now() FROM unnest($1::int[], $2::timestamptz[], $3::timestamptz[]) AS t(id, s, e) WHERE j.id = t.id", [ids, ids.map((i) => res.get(i)!.start), ids.map((i) => res.get(i)!.end)]);
  await q("INSERT INTO ax_plan_runs (dept, at) VALUES ($1, now()) ON CONFLICT (dept) DO UPDATE SET at = now()", [dept]);
  return ids.length;
}

/** How old a plan may be before a screen that shows it works it out again. */
const FRESH_MINUTES = 10;
/**
 * The plan is worked out from "now", so it goes stale on its own. A page that shows it calls this: any department not worked out in the last 10 minutes is worked out again,
 * once, however many screens ask (a lock keeps the others waiting for nothing). A failure is logged and never breaks the page.
 */
export async function freshen(depts?: string[]): Promise<void> {
  try {
    const stale = await query(`SELECT d.key FROM ax_departments d LEFT JOIN ax_plan_runs r ON r.dept = d.key
      WHERE ($1::text[] IS NULL OR d.key = ANY($1::text[])) AND (r.at IS NULL OR r.at < now() - ($2 || ' minutes')::interval)`, [depts ?? null, String(FRESH_MINUTES)]);
    for (const d of stale) await withTx(async (q: Q) => {
      if (!(await q("SELECT pg_try_advisory_xact_lock(hashtext('ax-plan'), hashtext($1)) AS ok", [d.key]))[0].ok) return;
      if ((await q("SELECT 1 FROM ax_plan_runs WHERE dept = $1 AND at >= now() - ($2 || ' minutes')::interval", [d.key, String(FRESH_MINUTES)])).length) return;
      await recalcDept(d.key, undefined, q);
      await q("INSERT INTO ax_plan_runs (dept, at) VALUES ($1, now()) ON CONFLICT (dept) DO UPDATE SET at = now()", [d.key]); // also when the department has nothing planned
    });
  } catch (err) { logger.warn({ err }, "The plan could not be worked out again"); }
}

// ---------------------------------------------------------------- prep jobs

/** Machines of a group in a department, with how soon each is free (from a simulation state). */
function pickMachine(ctx: Ctx, state: Map<string, LaneState>, dept: string, group: string, kinds: string[], needHeads = 1, earliest?: Date) {
  const cal = ctx.cal(dept); let best: { code: string; lane: number; free: Date; last: string } | null = null;
  for (const m of ctx.machines.values()) {
    if (m.dept !== dept || m.status === "down" || !kinds.includes(m.kind) || (group && m.grp !== group)) continue;
    const H = Number(m.heads) || 1; if (needHeads > H) continue;
    for (let lane = 1; lane + needHeads - 1 <= H; lane++) {
      let free = workStart(earliest && earliest > ctx.now ? earliest : ctx.now, cal), last = "";
      for (let i = 0; i < needHeads; i++) { const s = state.get(m.code + "|" + (lane + i)); if (s) { if (s.free > free) free = s.free; last = s.last; } }
      if (!best || free < best.free) best = { code: m.code, lane, free, last };
      if (H > 1 && !best) best = { code: m.code, lane, free, last };
    }
  }
  return best;
}

/** Creates the prep jobs a main job needs (warping, winding, first stage) on the prep machines that are free soonest. Does nothing if it already has them. */
export async function ensurePrep(ctx: Ctx, mainId: number, state: Map<string, LaneState>, q: Q, status: "draft" | "planned"): Promise<number> {
  const m = (await q("SELECT * FROM ax_jobs WHERE id = $1", [mainId]))[0]; if (!m || m.kind !== "main") return 0;
  if ((await q("SELECT 1 FROM ax_jobs WHERE feeds_job = $1 AND kind = 'prep' AND status <> 'cancelled' LIMIT 1", [mainId])).length) return 0;
  const prod = (await q("SELECT route FROM ax_products WHERE code = $1", [m.product_code]))[0]; if (!prod) return 0;
  const steps = (ctx.routes.get(prod.route) || []).filter((s: any) => s.kind === "prep" && !s.optional);
  const beamYield = settingNum(ctx.st, "beamYieldM", 20000), prepMin = settingNum(ctx.st, "prepMinutes", 120);
  let made = 0;
  for (const s of steps) {
    const pm = pickMachine(ctx, state, m.dept, s.group, ["prep", "production"], 1); if (!pm) continue;
    const beams = Math.max(1, Math.ceil(Number(m.metres) / beamYield)), minutes = prepMin * beams;
    const no = await nextDocNo("JC", q, 4);
    const j = await q("INSERT INTO ax_jobs (no, kind, prep_type, order_id, line_id, product_code, product_name, customer, dept, machine, lane, heads, metres, status, seq, due, feeds_job, beams, created_by) VALUES ($1,'prep',$2,$3,$4,$5,$6,$7,$8,$9,1,1,$10,$11,(SELECT coalesce(max(seq),0)+1 FROM ax_jobs WHERE machine = $9),$12,$13,$14,'system') RETURNING id",
      [no, s.name, m.order_id, m.line_id, m.product_code, m.product_name, m.customer, m.dept, pm.code, m.metres, status, m.due, mainId, JSON.stringify({ minutes, beams, group: s.group })]);
    // place it in the state so the next prep job and the main job see the machine as busy
    const st0 = state.get(pm.code + "|1") || { free: pm.free, last: "" };
    state.set(pm.code + "|1", { free: addWorkingMinutes(pm.free, minutes, ctx.cal(m.dept)), last: st0.last });
    made++; void j;
  }
  return made;
}

// ---------------------------------------------------------------- the draft plan

export type DraftResult = { placed: number; splits: number; late: number; skipped: { no: string; reason: string }[]; preps: number };

// ---------------------------------------------------------------- split parts and their totals
/** Metres of main work for each order line in a department. Planning moves work about; it must never change how much there is. */
async function lineMetres(q: Q, dept: string): Promise<Map<number, number>> {
  const rows = await q("SELECT line_id, sum(metres)::float AS m FROM ax_jobs WHERE dept = $1 AND kind = 'main' AND status <> 'cancelled' AND line_id IS NOT NULL GROUP BY line_id", [dept]);
  return new Map(rows.map((r: any) => [r.line_id, r.m]));
}
async function assertSameMetres(q: Q, dept: string, before: Map<number, number>) {
  const after = await lineMetres(q, dept);
  for (const [line, m] of before) if (Math.abs((after.get(line) || 0) - m) > 0.001) throw Object.assign(new Error("Nothing was changed: the metres of an order would no longer add up. Please tell the office."), { status: 409 });
}

/**
 * Takes the drafts back to the queue and joins every part the draft split off back into the job it came from (the first one, however often it was split).
 * A part whose parent has moved on (approved, started, cancelled) stays a job of its own, so no metres are ever lost.
 */
async function unDraft(q: Q, dept: string): Promise<number> {
  await q("DELETE FROM ax_jobs WHERE dept = $1 AND status = 'draft' AND kind = 'prep'", [dept]);
  const back = await q("UPDATE ax_jobs SET status = 'queued', machine = '', lane = 1, planned_start = NULL, planned_end = NULL, updated_at = now() WHERE dept = $1 AND status = 'draft' RETURNING id", [dept]);
  const jobs = await q("SELECT id, parent_job, status, draft_part, metres::float AS metres FROM ax_jobs WHERE dept = $1 AND kind = 'main' AND status <> 'cancelled'", [dept]);
  const by = new Map<number, any>(jobs.map((j: any) => [j.id, j]));
  const rootOf = (p: any) => { let t = p; for (let i = 0; i < 100 && t.draft_part && t.parent_job; i++) { const up = by.get(t.parent_job); if (!up || up.status !== "queued") break; t = up; } return t; };
  for (const p of jobs.filter((j: any) => j.draft_part && j.status === "queued")) {
    const root = rootOf(p);
    if (root.id === p.id) continue;
    await q("UPDATE ax_jobs SET metres = metres + $2, updated_at = now() WHERE id = $1", [root.id, p.metres]);
    await q("UPDATE ax_jobs SET parent_job = $2 WHERE parent_job = $1", [p.id, root.id]);
    await q("DELETE FROM ax_jobs WHERE feeds_job = $1 AND kind = 'prep' AND status IN ('queued','draft')", [p.id]);
    await q("DELETE FROM ax_jobs WHERE id = $1", [p.id]);
  }
  return back.length;
}

/** Proposes a plan for every job in a department's queue: earliest finish, same products together, long jobs split across machines. Creates DRAFT jobs for the supervisor to approve. */
/** What a draft would do, shown before it is made: the jobs it would place, and any job already planned whose finish would move. */
export type DraftPreview = DraftResult & { jobs: { no: string; customer: string; product: string; machine: string; start: string; end: string; due: string | null; late: boolean; orderId: number | null }[]; moved: { no: string; machine: string; from: string; to: string }[] };
class DryRun extends Error { constructor(public result: DraftPreview) { super("dry run"); } }
const planEnds = (q: Q, dept: string) => q("SELECT id, no, machine, planned_end FROM ax_jobs WHERE dept = $1 AND status IN ('planned','ready','running','stopped')", [dept]);
export async function previewDraft(dept: string, who: string, add?: (q: Q) => Promise<void>): Promise<DraftPreview> {
  // the real draft is made and then undone, so the preview is exactly what "Make the draft" will do. "add" puts extra work in first (the date check for a new order).
  try { await draftPlan(dept, who, true, add); } catch (e) { if (e instanceof DryRun) return e.result; throw e; }
  throw new Error("The preview did not finish.");
}
export async function draftPlan(dept: string, who: string, dry = false, add?: (q: Q) => Promise<void>): Promise<DraftResult> {
  const ctx = await loadCtx();
  if (!ctx.depts.get(dept)) throw Object.assign(new Error("Unknown department."), { status: 400 });
  const cal = ctx.cal(dept), res: DraftResult = { placed: 0, splits: 0, late: 0, skipped: [], preps: 0 };
  return withTx(async (q: Q) => {
    if (add) { if (!dry) throw new Error("Extra work can only be added to a dry run."); await add(q); }
    const totals = await lineMetres(q, dept);
    const before = dry ? await planEnds(q, dept) : [];
    await unDraft(q, dept);
    // the state from what is already planned or running
    const existing = await q("SELECT * FROM ax_jobs WHERE dept = $1 AND status = ANY($2::text[]) AND machine <> ''", [dept, ["planned", "ready", "running", "stopped"]]);
    const state = new Map<string, LaneState>(), ends = new Map<number, Date>();
    simulate(ctx, existing.map((r: any) => toSim(r, ctx)), dept, state, ends);
    const queue = await q("SELECT j.*, p.route, p.family, p.run_rate_mpm FROM ax_jobs j JOIN ax_products p ON p.code = j.product_code WHERE j.dept = $1 AND j.status = 'queued' AND j.kind = 'main' ORDER BY j.due ASC NULLS LAST, j.seq", [dept]);
    // same product together: within a due-date week, group by product family and width
    queue.sort((a: any, b: any) => { const da = a.due ? String(a.due).slice(0, 10) : "9999", db = b.due ? String(b.due).slice(0, 10) : "9999"; const wa = da.slice(0, 7) + Math.floor(Number(da.slice(8, 10)) / 7), wb = db.slice(0, 7) + Math.floor(Number(db.slice(8, 10)) / 7); return wa < wb ? -1 : wa > wb ? 1 : productGroupKey(a.product_code, a.product_name, a.family).localeCompare(productGroupKey(b.product_code, b.product_name, b.family)) || (da < db ? -1 : da > db ? 1 : 0); });
    const pack = settingNum(ctx.st, "packLeadDays", 1);
    const deptRow = ctx.depts.get(dept), laneOn = !!deptRow.lanes;
    for (const j of queue) {
      const step = mainStep(ctx, j.route); if (!step) { res.skipped.push({ no: j.no, reason: "Its route has no machine step." }); continue; }
      const rt = rateFor(ctx, j.product_code, j.run_rate_mpm, dept);
      // a long job is split across machines (the boards show one order on KM 9-12 and KM 5 and 8)
      const eligible = [...ctx.machines.values()].filter((m: any) => m.dept === dept && m.kind === "production" && m.status !== "down" && (!step.group || m.grp === step.group));
      if (!eligible.length) { res.skipped.push({ no: j.no, reason: "No machine in " + deptRow.name + " can do " + step.name + "." }); continue; }
      const oneDay = cal.minutesPerDay;
      const tapes = ctx.tapes.get(j.product_code) || 1; // the speed is metres of machine a minute
      const single = durationMin(Number(j.metres) / tapes, rt.rate, 1, ctx.planEff);
      let parts = 1;
      if (single > 3 * oneDay && eligible.length > 1 && !laneOn) parts = Math.min(4, eligible.length, Math.ceil(single / (2 * oneDay)));
      const metres = splitMetres(Number(j.metres), parts);
      const jobIds: number[] = [j.id];
      for (let k = 1; k < parts; k++) {
        const no = await nextDocNo("JC", q, 4);
        const r = await q("INSERT INTO ax_jobs (no, kind, order_id, line_id, product_code, product_name, customer, dept, metres, status, seq, due, parent_job, piece_weight_gpm, created_by, draft_part, feeds_job) VALUES ($1,'main',$2,$3,$4,$5,$6,$7,$8,'queued',$9,$10,$11,$12,$13,TRUE,$14) RETURNING id", [no, j.order_id, j.line_id, j.product_code, j.product_name, j.customer, dept, metres[k], Number(j.seq) + k / 100, j.due, j.id, j.piece_weight_gpm, who, j.feeds_job]);
        jobIds.push(r[0].id); res.splits++;
      }
      for (let k = 0; k < parts; k++) {
        const jid = jobIds[k], m = metres[k]; let best: { code: string; lane: number; heads: number; start: Date; end: Date; late: boolean } | null = null;
        const headChoices = laneOn ? [1, 2, 4, 8, 16] : [1];
        for (const em of eligible) {
          for (const hc of headChoices) {
            if (hc > Number(em.heads)) break;
            const pm = pickMachine({ ...ctx, machines: new Map([[em.code, em]]) } as Ctx, state, dept, em.grp, ["production"], hc);
            if (!pm) continue;
            let start = pm.free; if (pm.last && pm.last !== j.product_code) start = addWorkingMinutes(start, changeoverFor(ctx, pm.last, j.product_code, dept, em.code).minutes, cal);
            const end = addWorkingMinutes(start, durationMin(m / tapes, rt.rate, hc, ctx.planEff), cal);
            const due = j.due ? String(j.due).slice(0, 10) : null, late = planStatus(end, due, pack, 0) === "late";
            const cand = { code: em.code, lane: pm.lane, heads: hc, start, end, late };
            // on time beats late; among on-time options use the fewest heads; among late options the earliest finish
            const better = !best || (!cand.late && best.late) || (cand.late === best.late && (cand.late ? cand.end < best.end : (cand.heads < best.heads || (cand.heads === best.heads && cand.end < best.end))));
            if (better) best = cand;
          }
        }
        if (!best) { res.skipped.push({ no: j.no, reason: "No free machine found." }); continue; }
        const seq = Number((await q("SELECT coalesce(max(seq),0)+1 AS s FROM ax_jobs WHERE machine = $1", [best.code]))[0].s);
        await q("UPDATE ax_jobs SET machine = $2, lane = $3, heads = $4, metres = $5, rate_mpm = $6, rate_source = $7, status = 'draft', seq = $8, planned_start = $9, planned_end = $10, updated_at = now() WHERE id = $1", [jid, best.code, best.lane, best.heads, m, rt.rate, rt.source, seq, best.start, best.end]);
        // prep jobs first, then the main job's state
        const before = new Map(state);
        res.preps += await ensurePrep(ctx, jid, state, q, "draft");
        void before;
        for (let i = 0; i < best.heads; i++) state.set(best.code + "|" + (best.lane + i), { free: best.end, last: j.product_code });
        res.placed++; if (best.late) res.late++;
      }
    }
    // the final times come from one pass of the scheduler, so prep jobs and the jobs they feed agree
    await recalcDept(dept, ctx, q);
    await assertSameMetres(q, dept, totals);
    if (dry) {
      const after = new Map((await planEnds(q, dept)).map((r: any) => [r.id, r]));
      const moved = before.filter((r: any) => r.planned_end && after.get(r.id)?.planned_end && Math.abs(new Date(after.get(r.id).planned_end).getTime() - new Date(r.planned_end).getTime()) > 60000)
        .map((r: any) => ({ no: r.no, machine: r.machine, from: new Date(r.planned_end).toISOString(), to: new Date(after.get(r.id).planned_end).toISOString() }));
      const rows = await q("SELECT no, order_id, customer, product_code, machine, planned_start, planned_end, due FROM ax_jobs WHERE dept = $1 AND status = 'draft' AND kind = 'main' ORDER BY planned_start, no", [dept]);
      const jobs = rows.map((r: any) => ({ no: r.no, orderId: r.order_id, customer: r.customer, product: r.product_code, machine: r.machine, start: new Date(r.planned_start).toISOString(), end: new Date(r.planned_end).toISOString(), due: r.due ? String(r.due).slice(0, 10) : null, late: planStatus(new Date(r.planned_end), r.due ? String(r.due).slice(0, 10) : null, pack, 0) === "late" }));
      throw new DryRun({ ...res, jobs, moved }); // throwing rolls the whole draft back
    }
    await event("plan", who, "Draft plan made for " + deptRow.name + ": " + res.placed + " jobs placed" + (res.splits ? ", " + res.splits + " split across machines" : "") + (res.late ? ", " + res.late + " would still be late" : ""), {}, q);
    return res;
  });
}

export async function approveDrafts(dept: string, ids: number[] | null, who: string): Promise<number> {
  return withTx(async (q: Q) => {
    const rows = await q("UPDATE ax_jobs SET status = 'planned', draft_part = FALSE, updated_at = now() WHERE dept = $1 AND status = 'draft' AND ($2::int[] IS NULL OR id = ANY($2::int[]) OR feeds_job = ANY($2::int[])) RETURNING id, order_id", [dept, ids && ids.length ? ids : null]);
    await event("plan", who, rows.length + " draft jobs approved in " + dept, {}, q);
    for (const r of rows.slice(0, 1)) void r;
    await recalcDept(dept, undefined, q);
    return rows.length;
  });
}

export async function discardDrafts(dept: string, who: string): Promise<number> {
  return withTx(async (q: Q) => {
    const totals = await lineMetres(q, dept);
    const n = await unDraft(q, dept);
    await assertSameMetres(q, dept, totals);
    await event("plan", who, n + " draft jobs discarded in " + dept, {}, q);
    return n;
  });
}

/** The lane state (when each head of each machine is next free) from what is already planned or running in a department, for placing one more job. */
export async function stateOf(ctx: Ctx, dept: string, q: Q, skipId = 0): Promise<Map<string, LaneState>> {
  const rows = (await q("SELECT * FROM ax_jobs WHERE dept = $1 AND status = ANY($2::text[]) AND machine <> '' AND id <> $3", [dept, ACTIVE, skipId])).filter((r: any) => r.status !== "draft");
  const state = new Map<string, LaneState>();
  simulate(ctx, rows.map((r: any) => toSim(r, ctx)), dept, state);
  return state;
}
