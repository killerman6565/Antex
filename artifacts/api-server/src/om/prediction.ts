import { snapshot, clearSnapshots } from "../lib/snapshot";
import { storeJobFacts } from "../lib/dailyFacts";
import type { IRouter, Request, Response } from "express";
import { query } from "../lib/pg";
import { requireAdmin } from "../lib/authorization";
import { audit } from "../lib/audit";
import { ROLE_LABELS } from "../lib/permissionMap";
import { schedules } from "./cpSync";
import { getSettings } from "../appSettings";
import { predictCompletion, median, daysBetween, type PredictInput, type Prediction, type Cause } from "@workspace/production-calc";

// The one prediction of when a job will be dispatched (see @workspace/production-calc predict.ts for the method). This file gathers the facts
// for it from the database, keeps the answer on the job (orders.predicted_completion), records it (prediction_log) so accuracy can be measured
// later, and serves the jobs-at-risk list. Nothing here writes to anything but the prediction columns and the log.

const saToday = () => new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 10);
const isDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const num = (v: unknown, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };

// Who should act on a late job, by the cause.
export const CAUSE_ROLE: Record<Cause, string> = { none: "", fabric: "buyer", trims: "trims", capacity: "planner", steps: "planner", rate: "supervisor", quality: "quality" };
export const CAUSE_LABEL: Record<Cause, string> = { none: "On time", fabric: "Fabric is late", trims: "Trims are late", capacity: "Not enough line capacity", steps: "Steps before sewing run past the date", rate: "Line running below plan", quality: "Quality rework" };

type Ctx = { today: string; shift: any; sched: Map<string, any[]>; leads: { material: number; finish: number }; at: number };
let cache: Ctx | null = null;

// ids: the jobs the caller is about to predict. Only their critical-path steps are loaded (there is no point loading three thousand closed jobs to predict one), and the answer is not kept.
async function context(fresh = false, ids?: string[]): Promise<Ctx> {
  if (!ids && !fresh && cache && Date.now() - cache.at < 30_000) return cache;
  const { getConfig } = await import("../robot/index");
  const cfg = await getConfig();
  const sched = new Map<string, any[]>();
  for (const r of await schedules(ids ? { orderIds: ids } : undefined)) { const a = sched.get(r.orderId) || []; a.push(r); sched.set(r.orderId, a); }
  const st = await getSettings();
  const made = { today: saToday(), shift: cfg.shift, sched, leads: { material: num(st["lead.materialDays"], 2), finish: num(st["lead.finishDays"], 2) }, at: Date.now() };
  if (!ids) cache = made;
  return made;
}

type PredictedJob = Prediction & { orderId: string; orderNo: string; customer: string; style: string; delivery: string | null; lineId: string; inputs: any };

// Everything the prediction reads about a set of jobs, fetched with one query per kind of fact for ALL the jobs at once (never one query per job: the old version ran about
// ten queries per job, so the jobs-at-risk list and the nightly run took hundreds of round trips to the database, which is what made them slow once the database was not on
// the same machine). A single job goes through the same path with a batch of one.
type Batch = {
  units: Map<string, { ordered: number; offline: number }>;
  plan: Map<string, any>;
  sewn: Map<string, number>;
  styleSmv: Map<string, number>;
  lineRows: Map<string, any[]>;
  lastOps: Map<string, number>;
  lastEff: Map<string, number>;
  setup: Map<string, { operators: number; efficiency: number }>;
  changes: Map<string, number[]>;
};

async function loadBatch(orders: any[]): Promise<Batch> {
  const ids = orders.map((o) => String(o.id));
  const numIds = orders.map((o) => Number(o.id)).filter((n) => Number.isFinite(n));
  const styleIds = Array.from(new Set(orders.map((o) => String(o.style_id || "")).filter(Boolean)));
  const safe = <T,>(p: Promise<T[]>) => p.catch(() => [] as T[]);
  const [units, plans, sewn] = await Promise.all([
    safe(query("SELECT order_id, COALESCE(SUM(ordered),0) AS ordered, COALESCE(SUM(offline),0) AS offline FROM order_units WHERE order_id = ANY($1::int[]) GROUP BY order_id", [numIds])),
    safe(query("SELECT DISTINCT ON (order_id) * FROM robot_order_plan WHERE order_id = ANY($1::text[]) AND status <> 'cancelled' ORDER BY order_id, start_day", [ids])),
    safe(query("SELECT r.order_id, COALESCE(SUM(d.total),0) AS sewn FROM robot_dash_daily d JOIN robot_run r ON r.day = d.day AND r.line_id = d.line_id WHERE r.order_id = ANY($1::text[]) GROUP BY r.order_id", [ids])),
  ]);
  const styles = styleIds.length ? await safe(query("SELECT id, smv FROM styles WHERE id = ANY($1::text[])", [styleIds])) : [];
  const b: Batch = { units: new Map(), plan: new Map(), sewn: new Map(), styleSmv: new Map(), lineRows: new Map(), lastOps: new Map(), lastEff: new Map(), setup: new Map(), changes: new Map() };
  for (const r of units) b.units.set(String(r.order_id), { ordered: num(r.ordered), offline: num(r.offline) });
  for (const r of plans) b.plan.set(String(r.order_id), r);
  for (const r of sewn) b.sewn.set(String(r.order_id), num(r.sewn));
  for (const r of styles) b.styleSmv.set(String(r.id), num(r.smv));
  const lineIds = Array.from(new Set(Array.from(b.plan.values()).map((p) => String(p.line_id)).filter(Boolean)));
  if (lineIds.length) {
    const [rows, ops, eff, chg] = await Promise.all([
      safe(query(`SELECT * FROM (SELECT d.line_id, d.day, d.total, d.earned_minutes, d.present_minutes, d.off_standard_minutes, d.scored_minutes, r.order_id,
                    row_number() OVER (PARTITION BY d.line_id ORDER BY d.day DESC) AS rn
                  FROM robot_dash_daily d LEFT JOIN robot_run r ON r.day = d.day AND r.line_id = d.line_id WHERE d.line_id = ANY($1::text[]) AND d.total > 0 AND d.scored_minutes > 0) x WHERE rn <= 12 ORDER BY line_id, day DESC`, [lineIds])),
      safe(query("SELECT DISTINCT ON (line_id) line_id, operators FROM robot_run WHERE line_id = ANY($1::text[]) AND operators > 0 ORDER BY line_id, day DESC", [lineIds])),
      safe(query("SELECT DISTINCT ON (line_id) line_id, efficiency FROM robot_run WHERE line_id = ANY($1::text[]) AND efficiency > 0 ORDER BY line_id, day DESC", [lineIds])),
      safe(query("SELECT line_id, minutes_lost FROM (SELECT line_id, minutes_lost, id, row_number() OVER (PARTITION BY line_id ORDER BY id DESC) AS rn FROM line_changes WHERE line_id = ANY($1::text[]) AND minutes_lost > 0) x WHERE rn <= 10 ORDER BY line_id, id DESC", [lineIds])),
    ]);
    for (const r of rows) { const a = b.lineRows.get(String(r.line_id)) || []; a.push(r); b.lineRows.set(String(r.line_id), a); }
    for (const r of ops) b.lastOps.set(String(r.line_id), num(r.operators));
    for (const r of eff) b.lastEff.set(String(r.line_id), num(r.efficiency));
    for (const r of chg) { const a = b.changes.get(String(r.line_id)) || []; a.push(num(r.minutes_lost)); b.changes.set(String(r.line_id), a); }
    // A line with no run yet is predicted with the crew and efficiency typed in line setup.
    try { const { lineSetupByRobotId } = await import("../ref/readthrough"); b.setup = await lineSetupByRobotId(); } catch { /* line setup unavailable: fall back as before */ }
  }
  return b;
}

function lineFacts(b: Batch, lineId: string, orderId: string) {
  // The last five days the line scored, preferring days this job was the one running.
  const rows = b.lineRows.get(lineId) || [];
  const mine = rows.filter((r) => String(r.order_id || "") === orderId);
  const use = (mine.length >= 2 ? mine : rows).slice(0, 5);
  let earned = 0, standard = 0, present = 0, scored = 0;
  for (const r of use) {
    earned += num(r.earned_minutes); present += num(r.present_minutes); scored += num(r.scored_minutes);
    standard += Math.max(0, num(r.present_minutes) - num(r.off_standard_minutes));
  }
  const eff = standard > 0 && earned > 0 ? (earned / standard) * 100 : null;
  const people = scored > 0 && present > 0 ? present / scored : null;
  return { samples: use.length, eff, people };
}

function inputsFrom(o: any, ctx: Ctx, b: Batch): PredictInput {
  const id = String(o.id);
  const u = b.units.get(id) || { ordered: 0, offline: 0 };
  const total = u.ordered || num(o.ordered_quantity);
  const plan = b.plan.get(id);
  let done = u.offline;
  if (!done) done = b.sewn.get(id) || 0;
  const smvRow = plan && num(plan.smv) > 0 ? num(plan.smv) : b.styleSmv.get(String(o.style_id || "")) || null;

  const lineId = plan ? String(plan.line_id) : "";
  const facts = lineId ? lineFacts(b, lineId, id) : { samples: 0, eff: null, people: null };
  let operators = facts.people;
  if (!operators && lineId) operators = b.lastOps.get(lineId) ?? null;
  const setup = lineId ? b.setup.get(lineId) : undefined;
  if (!operators && setup && setup.operators > 0) operators = setup.operators;
  const plannedEff = lineId ? (b.lastEff.get(lineId) ?? (setup && setup.efficiency > 0 ? setup.efficiency : 65)) : 65;
  const changes = lineId ? b.changes.get(lineId) || [] : [];

  const steps = ctx.sched.get(id) || [];
  const stepState = (key: string, fallbackReady: string | null) => {
    const s = steps.find((x) => x.stepKey === key);
    if (!s) return { received: true, readyBy: null as string | null }; // this job does not have the step
    return { received: !!s.actualDate, readyBy: fallbackReady && isDay(fallbackReady) ? fallbackReady : (s.projectedDate || s.targetDate || null) as string | null };
  };
  const dispatch = steps.find((x) => x.isDispatch);
  // Fabric is held to the date the buyer gave when there is one; otherwise the critical path's own date for the step.
  return {
    today: ctx.today, delivery: isDay(o.delivery_date) ? o.delivery_date : null, dispatched: !!o.dispatched_date, dispatchedDate: o.dispatched_date || null,
    totalUnits: total, doneUnits: done, smv: smvRow, lineId, startDay: plan && isDay(plan.start_day) ? plan.start_day : null,
    operators, observedEfficiency: facts.eff, plannedEfficiency: plannedEff, samples: facts.samples, changeoverMinutes: Math.round(median(changes)),
    shift: ctx.shift, fabric: stepState("fabrecv", o.material_delivery_date || null), trims: stepState("trimrecv", null),
    materialLeadDays: ctx.leads.material, finishLeadDays: ctx.leads.finish, planProjectedDispatch: dispatch ? dispatch.projectedDate || dispatch.targetDate || null : null,
  };
}

async function inputsFor(o: any, ctx: Ctx): Promise<PredictInput> { return inputsFrom(o, ctx, await loadBatch([o])); }

export async function predictJob(orderId: number | string, opts: { fresh?: boolean } = {}): Promise<PredictedJob | null> {
  const o = (await query("SELECT * FROM orders WHERE id = $1", [orderId]))[0];
  if (!o) return null;
  const ctx = await context(opts.fresh, [String(o.id)]);
  const inputs = await inputsFor(o, ctx);
  const p = predictCompletion(inputs);
  return { ...p, orderId: String(o.id), orderNo: o.order_no, customer: o.client, style: o.style_name, delivery: inputs.delivery, lineId: inputs.lineId, inputs: { ...inputs, shift: undefined } };
}

async function store(p: PredictedJob, force: boolean): Promise<boolean> {
  await query("UPDATE orders SET predicted_completion = $2, predicted_at = now(), prediction = $3 WHERE id = $1", [p.orderId, p.predicted, JSON.stringify({ method: p.method, confidence: p.confidence, cause: p.cause, daysLate: p.daysLate, startsOn: p.startsOn, note: p.note })]);
  const last = (await query("SELECT to_char(predicted, 'YYYY-MM-DD') AS predicted, cause, method, at FROM prediction_log WHERE order_id = $1 ORDER BY at DESC, id DESC LIMIT 1", [p.orderId]))[0];
  const changed = !last || last.predicted !== p.predicted || last.cause !== p.cause || last.method !== p.method;
  if (!changed && !force) return false;
  await query("INSERT INTO prediction_log (order_id, predicted, method, confidence, cause, days_late, inputs) VALUES ($1,$2,$3,$4,$5,$6,$7)", [p.orderId, p.predicted, p.method, p.confidence, p.cause, p.daysLate, JSON.stringify(p.inputs)]);
  return true;
}

// Every open job: predict, keep the answer on the job and record it when it changed (or once a day, so the log has the history).
export async function runPredictions(daily = false): Promise<{ jobs: number; logged: number }> {
  const open = (await query("SELECT * FROM orders WHERE dispatched_date IS NULL OR dispatched_date = ''")).filter((o) => !/cancel/i.test(String(o.status || "")));
  const ctx = await context(true, open.map((o) => String(o.id)));
  const batch = await loadBatch(open);
  let logged = 0, jobs = 0;
  const facts: Parameters<typeof storeJobFacts>[0] = [];
  for (const o of open) {
    const inputs = inputsFrom(o, ctx, batch);
    const p = predictCompletion(inputs);
    // The inputs are logged (without the shift calendar) so a wrong prediction can be explained later.
    const withInputs: PredictedJob = { ...p, orderId: String(o.id), orderNo: o.order_no, customer: o.client, style: o.style_name, delivery: inputs.delivery, lineId: inputs.lineId, inputs: { ...inputs, shift: undefined } };
    if (await store(withInputs, daily)) logged++;
    const risk = p.predicted && inputs.delivery ? { orderId: String(o.id), orderNo: o.order_no, customer: o.client, style: o.style_name, delivery: inputs.delivery, predicted: p.predicted, daysLate: p.daysLate, method: p.method, confidence: p.confidence, cause: p.cause, note: p.note } : null;
    facts.push({ order: o, predicted: p.predicted || null, daysLate: p.predicted ? p.daysLate : null, cause: p.cause, method: p.method, confidence: p.confidence, risk });
    jobs++;
  }
  await storeJobFacts(facts).catch((e) => console.error("[prediction] job facts", e.message));
  cache = null; await clearSnapshots("risk:");
  return { jobs, logged };
}

let timer: NodeJS.Timeout | null = null;
// The nightly run: 02:00 South African time. Checked every five minutes; runs once per day.
export function startNightlyPredictions(): void {
  if (timer || !process.env.DATABASE_URL) return;
  // Every five minutes: run it if today's has not run yet and it is 02:00 or later in South Africa. A server that was asleep at 02:00 catches up when it wakes, and the lock
  // in runDaily means two servers never both run it.
  const tick = async () => {
    try {
      const { runDaily } = await import("../lib/once");
      const { refreshDailyFacts } = await import("../lib/dailyFacts");
      const r = await runDaily("predictions", 2, () => refreshDailyFacts());
      if (r === "ran") console.log("[prediction] daily run done");
    } catch (e: any) { console.error("[prediction] daily run failed", e.message); }
  };
  setTimeout(tick, 30_000).unref();
  timer = setInterval(tick, 5 * 60 * 1000);
  timer.unref();
}

// Open jobs that are late or close to it, worst first, with why and who should act.
export function jobsAtRiskData(marginIn: unknown) {
  const margin = Math.max(0, Math.min(30, Math.round(num(marginIn, 3))));
  return snapshot("risk:" + margin, () => jobsAtRiskFresh(margin));
}
async function jobsAtRiskFresh(margin: number) {
    const open = (await query("SELECT * FROM orders WHERE (dispatched_date IS NULL OR dispatched_date = '') AND COALESCE(delivery_date,'') <> ''")).filter((o) => !/cancel/i.test(String(o.status || "")));
    const ctx = await context(true, open.map((o) => String(o.id)));
    const batch = await loadBatch(open);
    const rows: any[] = [];
    for (const o of open) {
      const inp = inputsFrom(o, ctx, batch);
      const p = predictCompletion(inp);
      if (!p.predicted || !inp.delivery) continue;
      const risk = p.daysLate > 0 ? "late" : p.daysLate >= -margin ? "at_risk" : "on_track";
      if (risk === "on_track") continue;
      const role = CAUSE_ROLE[p.cause];
      rows.push({ orderId: String(o.id), orderNo: o.order_no, customer: o.client, style: o.style_name, delivery: inp.delivery, predicted: p.predicted, daysLate: p.daysLate, risk, method: p.method, confidence: p.confidence,
        cause: p.cause, causeLabel: CAUSE_LABEL[p.cause], ownerRole: role, owner: role ? ROLE_LABELS[role as keyof typeof ROLE_LABELS] || role : "", note: p.note, units: inp.totalUnits, doneUnits: inp.doneUnits });
    }
    rows.sort((a, b) => b.daysLate - a.daysLate);
    const byCause: Record<string, number> = {};
    for (const r of rows) if (r.risk === "late") byCause[r.cause] = (byCause[r.cause] || 0) + 1;
  const data = ({ today: ctx.today, margin, late: rows.filter((r) => r.risk === "late").length, atRisk: rows.filter((r) => r.risk === "at_risk").length, byCause, rows });
  return data;
}

// How right the predictions were (see the route below).
export async function predictionAccuracyData() {
  const rows = await query(
      `SELECT o.id, o.order_no, o.client, o.dispatched_date, o.delivery_date,
              (SELECT to_char(l.predicted, 'YYYY-MM-DD') FROM prediction_log l WHERE l.order_id = o.id AND l.predicted IS NOT NULL AND l.at <= (o.dispatched_date::date - 7) ORDER BY l.at DESC, l.id DESC LIMIT 1) AS predicted
         FROM orders o WHERE COALESCE(o.dispatched_date,'') <> '' AND o.dispatched_date ~ '^\\d{4}-\\d{2}-\\d{2}$' ORDER BY o.dispatched_date DESC LIMIT 200`,
    );
    const scored = rows.filter((r) => r.predicted).map((r) => ({ orderId: String(r.id), orderNo: r.order_no, customer: r.client, dispatched: r.dispatched_date, predicted: r.predicted, errorDays: daysBetween(r.predicted, r.dispatched_date) }));
    const abs = scored.map((r) => Math.abs(r.errorDays));
    return ({
      dispatchedJobs: rows.length, scoredJobs: scored.length,
      meanAbsoluteErrorDays: scored.length ? Math.round((abs.reduce((a, b) => a + b, 0) / abs.length) * 10) / 10 : null,
      withinTwoDays: scored.length ? Math.round((abs.filter((x) => x <= 2).length / abs.length) * 100) : null,
      note: scored.length ? "Each job is scored on the last prediction made at least a week before it was dispatched." : "No dispatched job has a prediction from a week before its dispatch yet, so there is nothing to score. This fills in as jobs are dispatched.",
      rows: scored.slice(0, 50),
    });
}

export function registerPredictionRoutes(app: IRouter) {
  const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => async (req: Request, res: Response) => { try { await fn(req, res); } catch (e: any) { console.error("[prediction]", e.message); res.status(500).json({ message: e.message }); } };

  app.get("/predictions/:id", wrap(async (req, res) => {
    const p = await predictJob(String(req.params.id), { fresh: true });
    if (!p) { res.status(404).json({ message: "Job not found" }); return; }
    res.json({ ...p, inputs: undefined, lead: { materialDays: p.inputs.materialLeadDays, finishDays: p.inputs.finishLeadDays } });
  }));

  app.post("/predictions/run", requireAdmin, wrap(async (req, res) => {
    const r = await runPredictions(true);
    await audit(req, "run", "prediction", "all", null, r);
    res.json(r);
  }));

  // Open jobs that are late or close to it, worst first, with why and who should act.
  app.get("/jobs-at-risk", wrap(async (req, res) => { res.json(await jobsAtRiskData(req.query.margin)); }));

  app.get("/predictions/accuracy/summary", wrap(async (_req, res) => { res.json(await predictionAccuracyData()); }));
}
