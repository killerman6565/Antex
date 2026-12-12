import { getPool } from "../pg.js";

// The fabric stores data layer over Postgres. It replaces the Replit key-value store client (six functions and an
// in-memory copy of every key). Each family of records is one table (migrations/0002_stores.sql) that keeps the whole
// record in a JSONB column called data, so every page and endpoint gets back the same shape it always did, plus a few
// ordinary columns for what is filtered and joined on. The *Db modules (rolls.ts, history.ts ...) keep their method names.

let ready: Promise<void> | null = null;

// Waits for the migrations (which create the tables) before the first query. Start-up runs them in the background so the
// server answers its health check at once; a stores request that arrives earlier waits here instead of failing.
// The migrator is loaded on first use rather than imported at the top: it pulls in the .sql files, which only the esbuild
// bundle can load, and the unit tests (which run the source under tsx and mock the stores) must not need them.
export function ensureStoresSchema(): Promise<void> {
  if (!ready) ready = import("../migrate.js").then((m) => m.runMigrations()).catch((e) => { ready = null; throw e; });
  return ready;
}

export type Q = (text: string, params?: unknown[]) => Promise<any[]>;

export async function sql(text: string, params: unknown[] = []): Promise<any[]> {
  await ensureStoresSchema();
  return (await getPool().query(text, params as any[])).rows;
}

// Runs fn in one transaction. Reads that are followed by a write take FOR UPDATE, so two people saving the same record
// at the same moment are queued instead of one silently overwriting the other.
export async function tx<T>(fn: (q: Q) => Promise<T>): Promise<T> {
  await ensureStoresSchema();
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const out = await fn(async (text, params = []) => (await client.query(text, params as any[])).rows);
    await client.query("COMMIT");
    return out;
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* the original error matters more */ }
    throw e;
  } finally {
    client.release();
  }
}

// Next number in a family (roll, history, receiving, delivery, job, transfer, discrepancy, claim). One atomic statement.
export async function nextId(name: string): Promise<number> {
  const rows = await sql(
    "INSERT INTO id_counters (name, value) VALUES ($1, 1) ON CONFLICT (name) DO UPDATE SET value = id_counters.value + 1 RETURNING value",
    [name],
  );
  return Number(rows[0].value);
}

// Makes sure the next number is above every id already used. Used after an import, never in normal running.
export async function raiseCounter(name: string, atLeast: number): Promise<void> {
  await sql(
    "INSERT INTO id_counters (name, value) VALUES ($1, $2) ON CONFLICT (name) DO UPDATE SET value = GREATEST(id_counters.value, EXCLUDED.value)",
    [name, atLeast],
  );
}

// Column value helpers. A field that is missing or the wrong kind becomes NULL instead of making the whole save fail.
export function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
export function txt(v: unknown): string | null {
  return v === null || v === undefined ? null : String(v);
}
export function ts(v: unknown): string | null {
  if (!v) return null;
  const d = new Date(String(v));
  return isNaN(d.getTime()) ? null : d.toISOString();
}

// True when the database refused an insert because the value already exists (a clash on a unique column).
export function isUniqueViolation(e: unknown): boolean {
  return !!e && typeof e === "object" && (e as any).code === "23505";
}

// Claims a document for one caller: moves its status from one value to another in a single statement and gives the record back
// only to the caller whose statement changed a row. Everyone else (a double tap, a second tablet) gets null. The table name is
// written in code, never taken from a request. Both the status column and the copy inside data are changed together.
export async function claimStatus(table: "deliveries" | "cut_sheets", id: unknown, from: string, to: string): Promise<any | null> {
  if (!isWholeNumber(id)) return null;
  const rows = await sql(
    "UPDATE " + table + " SET status = $3, data = jsonb_set(data, '{status}', to_jsonb($3::text)) WHERE id = $1 AND status = $2 RETURNING data",
    [String(id), from, to],
  );
  return rows.length ? rows[0].data : null;
}

export function isWholeNumber(id: unknown): boolean {
  return /^\d+$/.test(String(id));
}

export type DocTableOptions = {
  table: string;
  // Copies of the fields kept as columns, computed from the record every time it is written. A created_at that comes back
  // NULL is left to the database default on insert and is never changed afterwards.
  columns: (rec: any) => Record<string, unknown>;
};

// A table of whole-record documents with a numeric id. All the stores families except prices and settings are one of these.
export function docTable(opts: DocTableOptions) {
  const { table, columns } = opts;

  function parts(rec: any, forInsert: boolean) {
    const cols = columns(rec);
    const names: string[] = [];
    const values: unknown[] = [];
    for (const [k, v] of Object.entries(cols)) {
      if (k === "created_at" && (!forInsert || v === null)) continue;
      names.push(k);
      values.push(v);
    }
    return { names, values };
  }

  return {
    table,

    // Rows (the records) matching a WHERE clause, in the order asked for. The clause is written in the *Db module, never
    // taken from a request.
    async list(where = "", params: unknown[] = [], order = "id ASC", q?: Q, limit?: number): Promise<any[]> {
      // limit is a whole number worked out in code (never text from a request); it is clamped here as well.
      const cap = limit && Number.isFinite(limit) && limit > 0 ? " LIMIT " + Math.floor(Math.min(limit, 1000000)) : "";
      const text = "SELECT data FROM " + table + (where ? " WHERE " + where : "") + " ORDER BY " + order + cap;
      const rows = q ? await q(text, params) : await sql(text, params);
      return rows.map((r) => r.data);
    },

    async one(where: string, params: unknown[] = [], order = "id ASC", q?: Q, lock = false): Promise<any | null> {
      const text = "SELECT data FROM " + table + " WHERE " + where + " ORDER BY " + order + " LIMIT 1" + (lock ? " FOR UPDATE" : "");
      const rows = q ? await q(text, params) : await sql(text, params);
      return rows.length ? rows[0].data : null;
    },

    async byId(id: unknown, q?: Q, lock = false): Promise<any | null> {
      if (!isWholeNumber(id)) return null;
      return this.one("id = $1", [String(id)], "id ASC", q, lock);
    },

    async insert(rec: any, q?: Q): Promise<void> {
      const { names, values } = parts(rec, true);
      const all = ["id", "data", ...names];
      const marks = all.map((_, i) => (i === 1 ? "$2::jsonb" : "$" + (i + 1)));
      const text = "INSERT INTO " + table + " (" + all.join(", ") + ") VALUES (" + marks.join(", ") + ")";
      const params = [rec.id, JSON.stringify(rec), ...values];
      if (q) await q(text, params); else await sql(text, params);
    },

    async replace(rec: any, q?: Q): Promise<void> {
      const { names, values } = parts(rec, false);
      const sets = ["data = $2::jsonb", ...names.map((n, i) => n + " = $" + (i + 3))];
      const text = "UPDATE " + table + " SET " + sets.join(", ") + " WHERE id = $1";
      const params = [rec.id, JSON.stringify(rec), ...values];
      if (q) await q(text, params); else await sql(text, params);
    },

    async remove(id: unknown, q?: Q): Promise<void> {
      if (!isWholeNumber(id)) return;
      const text = "DELETE FROM " + table + " WHERE id = $1";
      if (q) await q(text, [String(id)]); else await sql(text, [String(id)]);
    },

    // Read, change and write one record while holding its row, so concurrent saves queue up. Throws the given message when the record is missing.
    async modify(id: unknown, missing: string, change: (existing: any) => any): Promise<any> {
      return tx(async (q) => {
        const existing = await this.byId(id, q, true);
        if (!existing) throw new Error(missing);
        const updated = change(existing);
        await this.replace(updated, q);
        return updated;
      });
    },
  };
}
