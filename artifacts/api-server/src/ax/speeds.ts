import { runMinutes, median, type Cal } from "@workspace/production-calc/antex";
import { query } from "../lib/pg";
import { calOf } from "./engine";
import type { Q } from "./util";

const LAST = 10;               // how many finished runs a speed is taken from
const MIN_HEAD_MIN = 30;       // shortcut: a shorter run is too short to trust (a test run once gave 1.9 million m/min)

/** The stops that fall inside a set of runs, by machine. A stop that began more than 14 days before a run is not looked for. */
export async function stopsAround(q: Q, runs: { machine: string; started_at: Date; ended_at: Date }[]) {
  if (!runs.length) return [] as { machine: string; scope: string; started_at: Date; ended_at: Date | null; i: number }[];
  return q(`SELECT s.machine, s.scope, s.started_at, s.ended_at, w.i::int AS i
    FROM unnest($1::text[], $2::timestamptz[], $3::timestamptz[]) WITH ORDINALITY AS w(machine, a, b, i)
    JOIN ax_stops s ON s.machine = w.machine AND s.started_at < w.b AND s.started_at > w.a - interval '14 days' AND coalesce(s.ended_at, w.b) > w.a`,
    [runs.map((r) => r.machine), runs.map((r) => r.started_at), runs.map((r) => r.ended_at)]);
}

/**
 * Works the measured speed out again for these products (all products with a finished run when none are given): metres over working minutes less stops, times heads,
 * the middle value of the last 10 runs. Call it when a job finishes. Every screen then reads ax_speeds and nothing adds up runs again.
 */
export async function refreshSpeeds(codes?: string[], q: Q = (s, p) => query(s, p as unknown[])): Promise<number> {
  const wanted = codes ? [...new Set(codes.filter(Boolean))] : null;
  if (wanted && !wanted.length) return 0;
  const [runs, depts] = await Promise.all([
    q(`SELECT * FROM (SELECT j.product_code AS code, m.dept, r.machine, greatest(1, r.heads)::int AS heads, r.metres::float AS metres, r.started_at, r.ended_at,
        row_number() OVER (PARTITION BY j.product_code ORDER BY r.ended_at DESC, r.id DESC) AS n
      FROM ax_runs r JOIN ax_jobs j ON j.id = r.job_id JOIN ax_machines m ON m.code = r.machine
      WHERE r.ended_at IS NOT NULL AND r.metres > 0 AND j.kind = 'main' AND j.product_code <> '' AND ($1::text[] IS NULL OR j.product_code = ANY($1::text[]))) x WHERE n <= ${LAST}`, [wanted]),
    q("SELECT key, minutes_per_day, work_days, day_start FROM ax_departments"),
  ]);
  const stops = await stopsAround(q, runs as any);
  const stopsOf = new Map<number, typeof stops>();
  for (const s of stops) { const l = stopsOf.get(s.i) || []; l.push(s); stopsOf.set(s.i, l); }
  const cals = new Map<string, Cal>(depts.map((d: any) => [d.key, calOf(d)]));
  const by = new Map<string, { rates: number[]; metres: number; headMin: number }>();
  runs.forEach((r: any, k: number) => {
    const min = runMinutes({ start: new Date(r.started_at), end: new Date(r.ended_at) }, (stopsOf.get(k + 1) || []).map((s) => ({ start: new Date(s.started_at), end: s.ended_at ? new Date(s.ended_at) : null, share: s.scope === "head" ? 1 / r.heads : 1 })), cals.get(r.dept) || calOf(null));
    const headMin = min * r.heads;
    if (headMin < MIN_HEAD_MIN) return;
    const g = by.get(r.code) || { rates: [], metres: 0, headMin: 0 }; by.set(r.code, g);
    g.rates.push(r.metres / headMin); g.metres += r.metres; g.headMin += headMin;
  });
  const gone = (wanted || []).filter((c) => !by.has(c));
  if (!wanted) await q("DELETE FROM ax_speeds WHERE accepted_at IS NULL AND NOT (product_code = ANY($1::text[]))", [[...by.keys()]]);
  else if (gone.length) await q("DELETE FROM ax_speeds WHERE product_code = ANY($1::text[])", [gone]);
  for (const [code, g] of by) await q(`INSERT INTO ax_speeds (product_code, runs, metres, head_min, m_per_min, updated_at) VALUES ($1,$2,$3,$4,$5,now())
    ON CONFLICT (product_code) DO UPDATE SET runs = excluded.runs, metres = excluded.metres, head_min = excluded.head_min, m_per_min = excluded.m_per_min, updated_at = now(),
      accepted_at = CASE WHEN ax_speeds.m_per_min IS DISTINCT FROM excluded.m_per_min AND abs(excluded.m_per_min - coalesce(ax_speeds.m_per_min, 0)) > 0.2 * coalesce(ax_speeds.m_per_min, 0) THEN NULL ELSE ax_speeds.accepted_at END`,
    [code, g.rates.length, g.metres, g.headMin, median(g.rates)]);
  return by.size;
}
