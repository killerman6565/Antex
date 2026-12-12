import { getPool } from "./pg";
import { logger } from "./logger";
import { MIGRATIONS } from "../migrations";

// Runs the SQL files in artifacts/api-server/migrations once each, in name order, and records them in schema_migrations.
//
// Rules for a migration file (they are what keep the Replit publish box clean):
//  - Additive only: CREATE TABLE IF NOT EXISTS, ADD COLUMN IF NOT EXISTS, CREATE INDEX IF NOT EXISTS. Never DROP, never narrow a type.
//  - Safe to run twice (a half-finished run is rolled back, and an applied one is skipped).
//  - A new file is added to src/migrations/index.ts and, for the Replit SQL step, to scripts/dev-sync-all.sql (node scripts/dev-sync-all.mjs).
//
// The older modules still create their own tables with CREATE TABLE IF NOT EXISTS; that code is left as it is.
let running: Promise<void> | null = null;

// Runs once per process and every caller gets the same promise, so start-up and the stores code (which waits for it before
// its first query) can both call it without two runs racing on schema_migrations. A failed run is not remembered: the next caller tries again.
export function runMigrations(): Promise<void> {
  if (!running) {
    running = applyMigrations().catch((err) => { running = null; throw err; });
  }
  return running;
}

async function applyMigrations(): Promise<void> {
  if (!process.env.DATABASE_URL) return;
  const pool = getPool();
  await pool.query("CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())");
  // A migration that alters an older table (orders, from 0004) needs it to exist, and the older modules only make their
  // tables when first used. On a database that already has them this changes nothing (CREATE TABLE IF NOT EXISTS).
  await (await import("../om/schemaInit")).ensureSchema();
  // The Production Robot's daily tables (robot_attendance, robot_dash_daily ...) are made by robot/ext.ts the same way.
  await (await import("../robot/ext")).initExt(pool);
  await (await import("../robot/losses")).initLosses(pool);
  // ... and the bundle tables (bundle_runs, bundles), which migration 0025 alters and the daily facts read.
  await (await import("../robot/bundles")).initBundles(pool);
  // ... and the critical path tables (cp_steps, cp_step_details ...) by om/controlPanel.ts.
  await (await import("../om/controlPanel")).cpReady;
  // Only one server applies migrations at a time. During a deploy two copies can start together: the second waits here (up to two minutes), then finds every file already
  // recorded and does nothing, instead of running the same file at the same moment and failing with a duplicate key.
  const lock = await pool.connect();
  try {
    await lock.query("SET lock_timeout = '120s'");
    await lock.query("SELECT pg_advisory_lock(hashtext($1))", ["bma-migrations"]);
    const done = new Set<string>((await pool.query("SELECT id FROM schema_migrations")).rows.map((r) => String(r.id)));
    const ordered = [...MIGRATIONS].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    for (const m of ordered) {
      if (done.has(m.id)) continue;
      const client = await pool.connect();
      try {
        await client.query("SET statement_timeout = 0");
        await client.query("BEGIN");
        await client.query(m.sql);
        await client.query("INSERT INTO schema_migrations (id) VALUES ($1)", [m.id]);
        await client.query("COMMIT");
        logger.info({ migration: m.id }, "Migration applied");
      } catch (err) {
        try { await client.query("ROLLBACK"); } catch { /* keep the original error */ }
        logger.error({ err, migration: m.id }, "Migration failed and was rolled back");
        throw err;
      } finally {
        try { await client.query("RESET statement_timeout"); } catch { /* released below */ }
        client.release();
      }
    }
  } finally {
    try { await lock.query("SELECT pg_advisory_unlock(hashtext($1))", ["bma-migrations"]); await lock.query("RESET lock_timeout"); } catch { /* the lock goes with the connection */ }
    lock.release();
  }
}
