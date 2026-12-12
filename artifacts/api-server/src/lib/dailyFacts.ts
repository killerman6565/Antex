import { query } from "./pg";
import { logger } from "./logger";
import { saToday } from "../purchasing/util";

// The stored daily facts (migration 0020): job_facts, kpi_daily and bundle_day. They are written by the nightly run (and by the Refresh button) and read by the screens, so no
// screen counts raw scans or adds up a year of rows. Every row says when it was worked out (computed_at); the screens show "as at".

const STAGES: [RegExp, string][] = [[/dispatch|deliver/i, "Dispatched"], [/pack/i, "Packing"], [/final|qa|quality|inspect/i, "Finishing"], [/on-?line|sew|production/i, "Sewing"], [/cut/i, "Cutting"], [/material|fabric|trim|await/i, "Waiting for materials"], [/outwork|cmt/i, "Outwork"]];
const stageOf = (status: string) => { for (const [re, name] of STAGES) if (re.test(status || "")) return name; return status || "Planning"; };

/** One row per open job from a prediction run. `rows` carries what the run worked out for each job (see om/prediction.ts runPredictions). */
export async function storeJobFacts(rows: { order: any; predicted: string | null; daysLate: number | null; cause: string; method: string; confidence: string; risk: any }[]): Promise<number> {
  if (!rows.length) return 0;
  const ids = rows.map((r) => Number(r.order.id));
  const units = await query("SELECT order_id, COALESCE(SUM(ordered),0)::int AS ordered, COALESCE(SUM(cut),0)::int AS cut, COALESCE(SUM(online),0)::int AS online, COALESCE(SUM(offline),0)::int AS offline, COALESCE(SUM(packed),0)::int AS packed, COALESCE(SUM(dispatched),0)::int AS shipped, COALESCE(SUM(rejects),0)::int AS rejects FROM order_units WHERE order_id = ANY($1::int[]) GROUP BY order_id", [ids]);
  const u = new Map(units.map((r: any) => [Number(r.order_id), r]));
  const z = (id: number, k: string) => Number((u.get(id) as any)?.[k] || 0);
  const col = (f: (r: (typeof rows)[number], id: number) => unknown) => rows.map((r) => f(r, Number(r.order.id)));
  await query(
    `INSERT INTO job_facts (order_id, computed_at, stale, open, units_ordered, units_cut, units_online, units_offline, units_packed, units_shipped, units_rejected, predicted, days_late, cause, method, confidence, risk, stage)
     SELECT * FROM unnest($1::int[], $2::timestamptz[], $3::bool[], $4::bool[], $5::int[], $6::int[], $7::int[], $8::int[], $9::int[], $10::int[], $11::int[], $12::date[], $13::int[], $14::text[], $15::text[], $16::text[], $17::jsonb[], $18::text[])
     ON CONFLICT (order_id) DO UPDATE SET computed_at = EXCLUDED.computed_at, stale = false, open = EXCLUDED.open, units_ordered = EXCLUDED.units_ordered, units_cut = EXCLUDED.units_cut, units_online = EXCLUDED.units_online,
       units_offline = EXCLUDED.units_offline, units_packed = EXCLUDED.units_packed, units_shipped = EXCLUDED.units_shipped, units_rejected = EXCLUDED.units_rejected, predicted = EXCLUDED.predicted, days_late = EXCLUDED.days_late,
       cause = EXCLUDED.cause, method = EXCLUDED.method, confidence = EXCLUDED.confidence, risk = EXCLUDED.risk,
       stage_since = CASE WHEN job_facts.stage <> EXCLUDED.stage THEN CURRENT_DATE ELSE job_facts.stage_since END, stage = EXCLUDED.stage`,
    [ids, col(() => new Date().toISOString()), col(() => false), col(() => true), col((_, id) => z(id, "ordered")), col((_, id) => z(id, "cut")), col((_, id) => z(id, "online")), col((_, id) => z(id, "offline")),
      col((_, id) => z(id, "packed")), col((_, id) => z(id, "shipped")), col((_, id) => z(id, "rejects")), col((r) => r.predicted), col((r) => r.daysLate), col((r) => r.cause), col((r) => r.method), col((r) => r.confidence),
      col((r) => (r.risk ? JSON.stringify(r.risk) : null)), col((r) => stageOf(String(r.order.status || "")))]);
  // Jobs that are no longer open
  await query("UPDATE job_facts SET open = false WHERE open AND order_id NOT IN (SELECT UNNEST($1::int[]))", [ids]);
  return rows.length;
}

/** Today's figures for every scope, from the health check's areas plus a few counts. One row per measure, so a trend chart is a single indexed read. */
export async function storeKpiDaily(): Promise<number> {
  const { healthCheck } = await import("../mgmt/health");
  const h: any = await healthCheck();
  const day = saToday();
  const vals: [string, string, string, number | null][] = [];
  for (const a of h.areas) {
    if (a.headline && a.headline.value !== null) vals.push(["factory", "", a.key + ".headline", Number(a.headline.value)]);
    for (const m of a.metrics) if (m.value !== null) vals.push(["factory", "", a.key + "." + m.key, Number(m.value)]);
  }
  const open = await query("SELECT COUNT(*)::int AS n, COUNT(*) FILTER (WHERE days_late > 0)::int AS late FROM job_facts WHERE open");
  vals.push(["factory", "", "jobs.open", Number(open[0].n)], ["factory", "", "jobs.late", Number(open[0].late)]);
  const lines = await query("SELECT line_id, total, hourly_target, slots_filled, earned_minutes, present_minutes, off_standard_minutes FROM robot_dash_daily WHERE day = $1 AND line_id <> '_factory'", [day]);
  for (const l of lines) {
    const pres = Number(l.present_minutes), off = Number(l.off_standard_minutes);
    if (pres > 0) vals.push(["line", l.line_id, "efficiency_on_standard_pct", Math.round((Number(l.earned_minutes) / Math.max(1, pres - off)) * 1000) / 10]);
    vals.push(["line", l.line_id, "units", Number(l.total)]);
  }
  if (!vals.length) return 0;
  await query(
    "INSERT INTO kpi_daily (day, scope, scope_id, metric, value) SELECT $1, * FROM unnest($2::text[], $3::text[], $4::text[], $5::numeric[]) ON CONFLICT (day, scope, scope_id, metric) DO UPDATE SET value = EXCLUDED.value, computed_at = now()",
    [day, vals.map((v) => v[0]), vals.map((v) => v[1]), vals.map((v) => v[2]), vals.map((v) => v[3])]);
  return vals.length;
}

/** Bundles and units on, off and rejected per line, job and day. `sinceDays` re-works only the recent days (the first run does everything). */
export async function storeBundleDay(sinceDays: number | null = null): Promise<number> {
  const since = sinceDays === null ? "0000-00-00" : new Date(Date.now() - sinceDays * 86400e3).toISOString().slice(0, 10);
  const r = await query(
    `INSERT INTO bundle_day (day, line_id, order_no, bundles, units, on_line, off_line, perfects, rejects)
     SELECT substr(r.created_at, 1, 10), COALESCE(r.line_id, ''), COALESCE(r.order_no, ''), COUNT(*)::int, COALESCE(SUM(b.qty),0)::int, COUNT(*) FILTER (WHERE b.on_line <> '')::int, COUNT(*) FILTER (WHERE b.off_line <> '')::int,
            COALESCE(SUM(b.perfects),0)::int, COALESCE(SUM(b.rejects),0)::int
     FROM bundle_runs r JOIN bundles b ON b.run_id = r.id WHERE substr(r.created_at, 1, 10) >= $1 GROUP BY 1,2,3
     ON CONFLICT (day, line_id, order_no) DO UPDATE SET bundles = EXCLUDED.bundles, units = EXCLUDED.units, on_line = EXCLUDED.on_line, off_line = EXCLUDED.off_line, perfects = EXCLUDED.perfects, rejects = EXCLUDED.rejects
     RETURNING 1`, [since]);
  return r.length;
}

/** The whole nightly set: predictions (which write job_facts), the key figures, the bundle days and every stored answer. */
export async function refreshDailyFacts(): Promise<{ jobs: number; kpis: number; bundleDays: number; snapshots: number }> {
  const { runPredictions } = await import("../om/prediction");
  const { clearSnapshots, refreshKnown } = await import("./snapshot");
  const t0 = Date.now();
  try { const { syncCpFromRecords } = await import("../chain/cplink"); await syncCpFromRecords(); } catch (e: any) { logger.warn({ message: e && e.message }, "Could not date the critical path from the records"); }
  const p = await runPredictions(true);
  await clearSnapshots();
  const first = (await query("SELECT COUNT(*)::int AS n FROM bundle_day"))[0].n === 0;
  const bundleDays = await storeBundleDay(first ? null : 3);
  const kpis = await storeKpiDaily();
  await warmSnapshots();
  const snapshots = await refreshKnown();
  logger.info({ ms: Date.now() - t0, ...p, kpis, bundleDays }, "Daily facts refreshed");
  return { jobs: p.jobs, kpis, bundleDays, snapshots };
}

/** Ask for every stored answer once, so each one is registered for the background refresh and a stale one starts refreshing. Called at start-up and after the nightly run. */
export async function warmSnapshots(): Promise<void> {
  const { healthCheck } = await import("../mgmt/health");
  const { today, TODAY_ROLES } = await import("../mgmt/today");
  const { dashboardFor, DASH_KEYS } = await import("../mgmt/dash");
  const { jobsAtRiskData } = await import("../om/prediction");
  const jobs: (() => Promise<unknown>)[] = [() => healthCheck(), () => jobsAtRiskData(3), ...TODAY_ROLES.map((r) => () => today(r)), ...DASH_KEYS.map((k) => () => dashboardFor(k))];
  for (const j of jobs) { try { await j(); } catch (e: any) { logger.warn({ message: e && e.message }, "Warm-up of a stored answer failed"); } }
}
