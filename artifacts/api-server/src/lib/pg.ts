import { Pool, types as pgTypes } from "pg";
import { AsyncLocalStorage } from "node:async_hooks";

// The one shared Postgres pool for new modules (the older modules keep their own pools; they can move over when they are next touched).
//
// NUMERIC and BIGINT come back as numbers instead of strings, for this pool only. pg's global type parsers are left alone on purpose:
// the existing modules read NUMERIC columns as strings and convert them themselves.
const NUMERIC = 1700;
const INT8 = 20;
const DATE = 1082; // a DATE column stays "2026-12-21": a JS Date would shift by the time zone and lose its year when turned into text
const customTypes = {
  getTypeParser(oid: number, format?: string) {
    if (oid === NUMERIC) return (v: string) => parseFloat(v);
    if (oid === INT8) return (v: string) => Number(v);
    if (oid === DATE) return (v: string) => v;
    return (pgTypes as any).getTypeParser(oid, format);
  },
};

// ONE connection pool for the whole server. Every module (the older ones too) gets this pool from getPool(), so the number of connections the server holds is
// one number we set (PG_POOL_MAX, default 10) instead of ten pools of ten. A request waits at most PG_CONNECT_TIMEOUT_MS for a connection and a statement may run at most
// PG_STATEMENT_TIMEOUT_MS, so a problem fails fast with a clear message instead of leaving a page half filled.
// The pool itself uses the default type parsing (the older modules read NUMERIC as text); query() and withTx() ask for numbers per query instead.
const intEnv = (name: string, def: number) => { const n = Number(process.env[name]); return Number.isFinite(n) && n > 0 ? Math.floor(n) : def; };
let pool: Pool | null = null;

export type DbStats = { queries: number; ms: number };
const statStore = new AsyncLocalStorage<DbStats>();
/** Counts the queries and the time they took for everything run inside fn (one HTTP request). Used for the X-DB-Queries header and the budget checks. */
export function withDbStats<T>(fn: () => T): T { return statStore.run({ queries: 0, ms: 0 }, fn); }
export function dbStats(): DbStats | undefined { return statStore.getStore(); }
function countQuery(ms: number) { const s = statStore.getStore(); if (s) { s.queries++; s.ms += ms; } }

function instrument(p: Pool): Pool {
  const orig = p.query.bind(p) as any;
  (p as any).query = (...args: any[]) => {
    const t0 = performance.now();
    const r = orig(...args);
    if (r && typeof r.then === "function") return r.finally(() => countQuery(performance.now() - t0));
    countQuery(performance.now() - t0);
    return r;
  };
  return p;
}

export function getPool(): Pool {
  if (!pool) {
    pool = instrument(new Pool({
      connectionString: process.env.DATABASE_URL,
      max: intEnv("PG_POOL_MAX", 10),
      connectionTimeoutMillis: intEnv("PG_CONNECT_TIMEOUT_MS", 8000),
      idleTimeoutMillis: 30000,
      statement_timeout: intEnv("PG_STATEMENT_TIMEOUT_MS", 25000),
      keepAlive: true,
    }));
    pool.on("error", (e) => console.error("[pg] pool error", e.message));
  }
  return pool;
}
function needUrl() { if (!process.env.DATABASE_URL) throw new Error("No database is connected. In Replit open Tools, then Database, add PostgreSQL, and restart the app."); }

// A second, small pool whose connections refuse every write (the server setting default_transaction_read_only). Code run inside readOnly() sends its queries through it, so the
// AI endpoint cannot change data even if a report were wrong.
let roPool: Pool | null = null;
const roStore = new AsyncLocalStorage<boolean>();
function getReadOnlyPool(): Pool {
  if (!roPool) {
    needUrl();
    roPool = instrument(new Pool({ connectionString: process.env.DATABASE_URL, options: "-c default_transaction_read_only=on", max: 3, connectionTimeoutMillis: intEnv("PG_CONNECT_TIMEOUT_MS", 8000), statement_timeout: intEnv("PG_STATEMENT_TIMEOUT_MS", 25000) }));
    roPool.on("error", (e) => console.error("[pg] read-only pool error", e.message));
  }
  return roPool;
}
export function readOnly<T>(fn: () => Promise<T>): Promise<T> { return roStore.run(true, fn); }

export async function query<T = any>(text: string, params: unknown[] = []): Promise<T[]> {
  needUrl();
  const r = await (roStore.getStore() ? getReadOnlyPool() : getPool()).query({ text, values: params as any[], types: customTypes as any });
  return r.rows as T[];
}

/** Runs fn inside one transaction: commits when it returns, rolls back when it throws. */
export async function withTx<T>(fn: (q: (text: string, params?: unknown[]) => Promise<any[]>) => Promise<T>): Promise<T> {
  needUrl();
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const out = await fn(async (text, params = []) => { const t0 = performance.now(); try { return (await client.query({ text, values: params as any[], types: customTypes as any })).rows; } finally { countQuery(performance.now() - t0); } });
    await client.query("COMMIT");
    return out;
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* the original error matters more */ }
    throw e;
  } finally {
    client.release();
  }
}
