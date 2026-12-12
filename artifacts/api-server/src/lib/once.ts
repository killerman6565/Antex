import { getPool, query } from "./pg";
import { logger } from "./logger";

// Work that must not be repeated by every server and every cold start.
//
// runOnce(key, fn): runs fn the first time, anywhere. A database advisory lock makes sure only one server does it at a time (a second server skips and moves on), and a row in
// startup_tasks means it is never run again. A failure leaves no row, so the next start tries again.
//
// runDaily(key, hourFrom, fn): runs fn once per South African day, from hourFrom o'clock onwards. Called every few minutes by a timer, it also CATCHES UP: a server that was asleep at
// the usual hour runs it as soon as it wakes. The advisory lock and the scheduled_runs row keep two servers from both running it.
const lockKey = (key: string) => "startup:" + key;
const saNow = () => new Date(Date.now() + 2 * 3600 * 1000);

export async function runOnce(key: string, fn: () => Promise<unknown>): Promise<"ran" | "skipped" | "busy"> {
  if ((await query("SELECT 1 FROM startup_tasks WHERE key = $1", [key])).length) return "skipped";
  const client = await getPool().connect();
  try {
    const got = (await client.query("SELECT pg_try_advisory_lock(hashtext($1)) AS ok", [lockKey(key)])).rows[0].ok;
    if (!got) return "busy";
    try {
      if ((await client.query("SELECT 1 FROM startup_tasks WHERE key = $1", [key])).rows.length) return "skipped";
      const t0 = Date.now();
      const result = await fn();
      await client.query("INSERT INTO startup_tasks (key, ms, result) VALUES ($1,$2,$3) ON CONFLICT (key) DO NOTHING", [key, Date.now() - t0, JSON.stringify(result ?? null)]);
      logger.info({ task: key, ms: Date.now() - t0 }, "Start-up task done");
      return "ran";
    } finally {
      await client.query("SELECT pg_advisory_unlock(hashtext($1))", [lockKey(key)]).catch(() => undefined);
    }
  } finally {
    client.release();
  }
}

export async function runDaily(key: string, hourFrom: number, fn: () => Promise<unknown>): Promise<"ran" | "not due" | "busy"> {
  const sa = saNow();
  const day = sa.toISOString().slice(0, 10);
  if (sa.getUTCHours() < hourFrom) return "not due";
  const last = await query("SELECT day FROM scheduled_runs WHERE key = $1", [key]);
  if (last.length && last[0].day >= day) return "not due";
  const client = await getPool().connect();
  try {
    const got = (await client.query("SELECT pg_try_advisory_lock(hashtext($1)) AS ok", [lockKey("daily:" + key)])).rows[0].ok;
    if (!got) return "busy";
    try {
      const again = await client.query("SELECT day FROM scheduled_runs WHERE key = $1", [key]);
      if (again.rows.length && again.rows[0].day >= day) return "not due";
      const t0 = Date.now();
      const result = await fn();
      await client.query("INSERT INTO scheduled_runs (key, day, ms, result) VALUES ($1,$2,$3,$4) ON CONFLICT (key) DO UPDATE SET day = EXCLUDED.day, ran_at = now(), ms = EXCLUDED.ms, result = EXCLUDED.result", [key, day, Date.now() - t0, JSON.stringify(result ?? null)]);
      return "ran";
    } finally {
      await client.query("SELECT pg_advisory_unlock(hashtext($1))", [lockKey("daily:" + key)]).catch(() => undefined);
    }
  } finally {
    client.release();
  }
}
