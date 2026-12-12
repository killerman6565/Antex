import { query } from "./pg";
import { logger } from "./logger";

// A worked-out answer kept in the database (table snapshots) with the time it was worked out.
// Why: the health check, the dashboards and the Today pages add up thousands of rows. Working them out in every request is slow on a big site, and slower still on the first request after
// a cold start. Here a request reads one row. The rules, in order:
//   no stored answer, or one older than MAX_AGE            -> work it out now and keep it
//   something was saved after it was worked out, and it is more than 30 seconds old -> work it out now (so a screen after an edit is current within half a minute)
//   older than the refresh age (10 minutes)                -> hand back the stored answer at once and refresh it in the background
//   otherwise                                              -> the stored answer
// A write anywhere (any POST, PUT, PATCH or DELETE on the API) is noted by noteWrite(), which is how "something was saved" is known on this server. The daily jobs also refresh
// everything that was asked for in the last day, so a morning page is already there.
const MAX_AGE_MS = 6 * 3600_000;
const REFRESH_AGE_MS = 10 * 60_000;
const SETTLE_MS = 30_000;
let lastWriteAt = 0;
export function noteWrite() { lastWriteAt = Date.now(); }

type Row = { at: number; data: any };
const mem = new Map<string, Row>();
const inflight = new Map<string, Promise<any>>();
const known = new Map<string, { compute: () => Promise<any>; lastAsked: number }>();

function withMeta(data: any, at: number) {
  return data && typeof data === "object" && !Array.isArray(data) ? { ...data, computedAt: new Date(at).toISOString() } : data;
}

async function work(key: string, compute: () => Promise<any>): Promise<Row> {
  const existing = inflight.get(key);
  if (existing) return existing;
  const p = (async () => {
    const t0 = Date.now();
    const data = await compute();
    const row = { at: Date.now(), data };
    mem.set(key, row);
    try { await query("INSERT INTO snapshots (key, computed_at, ms, data) VALUES ($1, now(), $2, $3) ON CONFLICT (key) DO UPDATE SET computed_at = now(), ms = EXCLUDED.ms, data = EXCLUDED.data", [key, Date.now() - t0, JSON.stringify(data)]); }
    catch (e: any) { logger.warn({ key, message: e && e.message }, "Could not keep a snapshot"); }
    return row;
  })().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/** The answer for `key`, from storage when it is fresh enough, otherwise worked out by `compute`. The result carries computedAt. */
export async function snapshot<T>(key: string, compute: () => Promise<T>): Promise<T & { computedAt: string }> {
  known.set(key, { compute, lastAsked: Date.now() });
  let row = mem.get(key);
  if (!row) {
    const r = await query("SELECT data, EXTRACT(EPOCH FROM computed_at) * 1000 AS at FROM snapshots WHERE key = $1", [key]).catch(() => []);
    if (r.length) { row = { at: Number(r[0].at), data: r[0].data }; mem.set(key, row); }
  }
  const age = row ? Date.now() - row.at : Infinity;
  if (!row || age > MAX_AGE_MS || (lastWriteAt > row.at && age > SETTLE_MS)) row = await work(key, compute);
  else if (age > REFRESH_AGE_MS) work(key, compute).catch(() => undefined);
  return withMeta(row.data, row.at);
}

/** Forget stored answers whose key starts with `prefix` (everything when empty). Used when a setting that changes the figures is saved. */
export async function clearSnapshots(prefix = ""): Promise<void> {
  for (const k of Array.from(mem.keys())) if (k.startsWith(prefix)) mem.delete(k);
  await query("DELETE FROM snapshots WHERE key LIKE $1", [prefix.replace(/[%_]/g, "\\$&") + "%"]).catch(() => undefined);
}

/** Work out again everything that was asked for in the last day. Called by the scheduled job (every few minutes, so a cold start finds fresh answers) and by the Refresh button. */
export async function refreshKnown(maxIdleMs = 24 * 3600_000): Promise<number> {
  let n = 0;
  for (const [key, k] of Array.from(known.entries())) {
    if (Date.now() - k.lastAsked > maxIdleMs) continue;
    try { await work(key, k.compute); n++; } catch (e: any) { logger.warn({ key, message: e && e.message }, "Snapshot refresh failed"); }
  }
  return n;
}

let timer: NodeJS.Timeout | null = null;
export function startSnapshotRefresher(): void {
  if (timer || !process.env.DATABASE_URL) return;
  timer = setInterval(() => { refreshKnown().catch(() => undefined); }, 5 * 60_000);
  timer.unref();
}
