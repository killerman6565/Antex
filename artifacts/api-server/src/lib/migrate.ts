import { getPool } from "./pg";
import { logger } from "./logger";
import { MIGRATIONS } from "../migrations";

// Runs the SQL files in artifacts/api-server/migrations once each, in name order, and records them in schema_migrations.
//
// Rules for a migration file (they are what keep the Replit publish box clean):
//  - Additive only: CREATE TABLE IF NOT EXISTS, ADD COLUMN IF NOT EXISTS, CREATE INDEX IF NOT EXISTS. Never DROP, never narrow a type.
//  - Safe to run twice (a half-finished run is rolled back, and an applied one is skipped).
//  - A new file is added to src/migrations/index.ts.
//
// 0000_shared.sql makes the few tables Antex shares with the base system (roles, audit, backups and the like). A database that was running the base system already has them.
let running: Promise<void> | null = null;

// Runs once per process and every caller gets the same promise, so two callers never race on schema_migrations. A failed run is not remembered: the next caller tries again.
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
