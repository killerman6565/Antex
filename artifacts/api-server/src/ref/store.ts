import type { Pool } from "pg";

let ready: Promise<void> | null = null;

export function ensureRef(pool: Pool): Promise<void> {
  if (!ready) {
    ready = pool
      .query("CREATE TABLE IF NOT EXISTS ref_data (key TEXT PRIMARY KEY, data JSONB NOT NULL)")
      .then(() => undefined);
    ready.catch(() => {
      ready = null;
    });
  }
  return ready as Promise<void>;
}

export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export async function getRef<T>(pool: Pool, key: string, fallback: T): Promise<T> {
  await ensureRef(pool);
  const r = await pool.query("SELECT data FROM ref_data WHERE key = $1", [key]);
  return r.rows[0] ? (r.rows[0].data as T) : fallback;
}

// ---- Versions ----
// Every list has a version number, kept in one extra row of ref_data (key "_versions", an object of key to number), so no
// column or migration is needed. Every write adds one. A screen that loaded a list sends the version it saw as baseVersion,
// and a save is refused if the list has moved on since. A list never written since versions began is at version 0.
export const VERSIONS_KEY = "_versions";

type Queryable = { query: (text: string, values?: any[]) => Promise<{ rows: any[] }> };

// Adds one to the version of a key. Call it inside the same transaction as the write, after the key row is locked.
export async function bumpRefVersion(q: Queryable, key: string): Promise<number> {
  const r = await q.query(
    "INSERT INTO ref_data (key, data) VALUES ($2, jsonb_build_object($1::text, 1)) " +
      "ON CONFLICT (key) DO UPDATE SET data = jsonb_set(CASE WHEN jsonb_typeof(ref_data.data) = 'object' THEN ref_data.data ELSE '{}'::jsonb END, ARRAY[$1::text], to_jsonb(COALESCE((ref_data.data->>$1::text)::int, 0) + 1)) " +
      "RETURNING (data->>$1::text)::int AS v",
    [key, VERSIONS_KEY],
  );
  return Number(r.rows[0].v);
}

export async function getRefVersion(q: Queryable, key: string): Promise<number> {
  const r = await q.query("SELECT data->>$1::text AS v FROM ref_data WHERE key = $2", [key, VERSIONS_KEY]);
  const n = r.rows[0] ? parseInt(r.rows[0].v, 10) : 0;
  return isFinite(n) ? n : 0;
}

// Thrown when a save sent a baseVersion that is no longer the stored version.
export class RefConflictError extends Error {
  constructor() {
    super("Someone else changed this list while you had it open. Reload it, make your change again, and save.");
    this.name = "RefConflictError";
  }
}

// Writes a whole list. Pass baseVersion to refuse the write (RefConflictError, nothing changed) when the list was changed
// since the caller read it; leave it out and the write always goes ahead, as it always did. Returns the new version.
export async function setRef(pool: Pool, key: string, data: unknown, baseVersion?: number): Promise<number> {
  await ensureRef(pool);
  const client = await pool.connect();
  let version = 0;
  try {
    await client.query("BEGIN");
    // The key row is locked first, here and in updateRef, so the version cannot move between the check and the write.
    await client.query(
      "INSERT INTO ref_data (key, data) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data",
      [key, JSON.stringify(data)],
    );
    if (baseVersion !== undefined && (await getRefVersion(client, key)) !== baseVersion) throw new RefConflictError();
    version = await bumpRefVersion(client, key);
    await client.query("COMMIT");
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* the original error matters more */ }
    throw e;
  } finally {
    client.release();
  }
  memo.delete(key);
  listeners.forEach((f) => f(key));
  return version;
}

// Reads, changes and saves one list under a row lock, so two writers that change different parts of the same list
// (a time study saving an SMV, a supervisor ticking a skill cell) queue up instead of one overwriting the other.
// fn gets the current value and returns the new one; return undefined to leave the row alone.
export async function updateRef<T>(pool: Pool, key: string, fallback: T, fn: (cur: T) => T | undefined | Promise<T | undefined>): Promise<void> {
  await ensureRef(pool);
  const client = await pool.connect();
  let wrote = false;
  try {
    await client.query("BEGIN");
    await client.query("INSERT INTO ref_data (key, data) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING", [key, JSON.stringify(fallback)]);
    const r = await client.query("SELECT data FROM ref_data WHERE key = $1 FOR UPDATE", [key]);
    const cur = (r.rows[0] ? r.rows[0].data : fallback) as T;
    const next = await fn(cur);
    if (next !== undefined) {
      await client.query("UPDATE ref_data SET data = $2 WHERE key = $1", [key, JSON.stringify(next)]);
      await bumpRefVersion(client, key);
      wrote = true;
    }
    await client.query("COMMIT");
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* the original error matters more */ }
    throw e;
  } finally {
    client.release();
  }
  if (wrote) {
    memo.delete(key);
    listeners.forEach((f) => f(key));
  }
}

// Short memory for reads that happen on almost every request and change rarely (is the robot unified, the garment
// types, the lines). A write on this server forgets it at once; a write on another instance is seen within the time
// limit. Only for read-only callers: anything that reads, changes and saves a list must use getRef.
const memo = new Map<string, { at: number; v: unknown }>();
const listeners: ((key: string) => void)[] = [];

export async function getRefMemo<T>(pool: Pool, key: string, fallback: T, ttlMs = 10_000): Promise<T> {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.v as T;
  const v = await getRef<T>(pool, key, fallback);
  memo.set(key, { at: Date.now(), v });
  return v;
}

export function forgetRefMemo(): void {
  memo.clear();
}

export function onRefWrite(f: (key: string) => void): void {
  listeners.push(f);
}

// The time study is the source of SMV. It writes the garment type's SMV in the shared reference data.
export async function syncRefSmv(pool: Pool, garments: any[]): Promise<void> {
  await updateRef<any[]>(pool, "garments", [], (list) => {
    let changed = false;
    (garments || []).forEach((g: any) => {
      const smv = parseFloat(g && g.smv);
      if (!g || !g.name || !isFinite(smv) || smv <= 0) return;
      const stamp = new Date().toISOString();
      const target = parseFloat(g.target);
      const ht = isFinite(target) && target > 0 ? { hourlyTarget: String(target) } : {};
      const i = list.findIndex((x) => String(x.name).trim().toLowerCase() === String(g.name).trim().toLowerCase());
      if (i >= 0) list[i] = { ...list[i], smv: String(smv), smvSource: "time study", smvUpdated: stamp, ...ht };
      else list.push({ id: newId(), name: String(g.name), category: "", smv: String(smv), smvSource: "time study", smvUpdated: stamp, ...ht });
      changed = true;
    });
    return changed ? list : undefined;
  });
}

// ---- Round 5 foundations: machine types, operations library, operators, skills ----

export const MACHINE_TYPE_SEED = [
  "Plain (lockstitch)",
  "Overlocker 4-thread",
  "Mock 5-thread",
  "Bartacker",
  "Cover seam",
  "Twin needle",
  "Twin needle solid bar",
  "Edge trimmer",
  "Elasticator",
  "Button hole",
  "Button sew",
  "Double head thread trimmer",
  "Iron industrial",
  "Iron domestic",
  "Manual (no machine)",
];

export const ABSENCE_REASON_SEED = [
  "Absent (unplanned)",
  "Late",
  "Leave (planned)",
  "Training",
  "Moved to another line",
];

export const SKILL_SPEED_DEFAULT: Record<string, number> = { "1": 50, "2": 70, "3": 85, "4": 100 };

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

export function seedMachineTypes(): { id: string; name: string }[] {
  return MACHINE_TYPE_SEED.map((n) => ({ id: "mt-" + slug(n), name: n }));
}

export function seedAbsenceReasons(): { id: string; name: string }[] {
  return ABSENCE_REASON_SEED.map((n) => ({ id: "ar-" + slug(n), name: n }));
}

// Seeds a key once, when no row exists yet. A list that was emptied on purpose stays empty.
export async function getRefSeeded<T>(pool: Pool, key: string, seed: T): Promise<T> {
  await ensureRef(pool);
  const r = await pool.query("SELECT data FROM ref_data WHERE key = $1", [key]);
  if (r.rows[0]) return r.rows[0].data as T;
  await pool.query("INSERT INTO ref_data (key, data) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING", [key, JSON.stringify(seed)]);
  return seed;
}

export type SkillsDoc = { levels: Record<string, Record<string, number>>; updated: Record<string, string> };

export async function getSkills(pool: Pool): Promise<SkillsDoc> {
  const d = await getRef<any>(pool, "skills", null);
  return { levels: (d && d.levels) || {}, updated: (d && d.updated) || {} };
}

export async function getSkillSpeeds(pool: Pool): Promise<Record<string, number>> {
  const d = await getRef<any>(pool, "skillSpeeds", null);
  return { ...SKILL_SPEED_DEFAULT, ...(d && typeof d === "object" ? d : {}) };
}

// Finds a library operation by name (case-insensitive) or adds it. Returns the entry and whether it was new.
export async function findOrCreateOperation(
  pool: Pool,
  name: string,
  machineTypeId: string,
): Promise<{ op: { id: string; name: string; machineTypeId: string; category: string }; created: boolean }> {
  const clean = String(name || "").trim();
  let out: { op: any; created: boolean } | null = null;
  await updateRef<any[]>(pool, "operations", [], (list) => {
    const hit = list.find((o) => String(o.name).trim().toLowerCase() === clean.toLowerCase());
    if (hit) { out = { op: hit, created: false }; return undefined; }
    const op = { id: newId(), name: clean, machineTypeId: machineTypeId || "", category: "" };
    list.push(op);
    out = { op, created: true };
    return list;
  });
  return out as unknown as { op: { id: string; name: string; machineTypeId: string; category: string }; created: boolean };
}

// Links every time-study operation that has no operationId to the library (by name, else adds it).
// The old name and seconds are never touched. Returns how many rows were linked and how many library entries were added.
export async function linkTaktOps(pool: Pool, doc: any): Promise<{ linked: number; created: number }> {
  let linked = 0;
  let created = 0;
  const docs: Record<string, any[]> = (doc && doc.garments) || {};
  await updateRef<any[]>(pool, "operations", [], (list) => {
    let listChanged = false;
    for (const gid of Object.keys(docs)) {
      for (const o of docs[gid] || []) {
        if (!o || o.operationId || !String(o.name || "").trim()) continue;
        const clean = String(o.name).trim();
        let hit = list.find((x) => String(x.name).trim().toLowerCase() === clean.toLowerCase());
        if (!hit) {
          hit = { id: newId(), name: clean, machineTypeId: o.machineTypeId || "", category: "" };
          list.push(hit);
          listChanged = true;
          created++;
        }
        o.operationId = hit.id;
        if (!o.machineTypeId) o.machineTypeId = hit.machineTypeId || "";
        linked++;
      }
    }
    return listChanged ? list : undefined;
  });
  return { linked, created };
}

// Reference data is the master list of garment types. Adds the ones the robot config does not have yet (new ids) and
// copies the SMV across. Hourly targets and everything else on the robot garments are left alone.
export function syncRobotGarments(refList: any[], cfg: any): { added: number; updated: number } {
  cfg.garments = Array.isArray(cfg.garments) ? cfg.garments : [];
  const lcs = (v: unknown) => String(v === undefined || v === null ? "" : v).trim().toLowerCase();
  let added = 0;
  let updated = 0;
  refList.forEach((g: any) => {
    if (!g || !lcs(g.name)) return;
    const smv = parseFloat(g.smv);
    const has = isFinite(smv) && smv > 0;
    const hit = cfg.garments.find((x: any) => lcs(x.name) === lcs(g.name));
    const ht = String(g.hourlyTarget === undefined || g.hourlyTarget === null ? "" : g.hourlyTarget).trim();
    if (!hit) {
      cfg.garments.push({ id: newId(), name: String(g.name).trim(), target: ht, ...(has ? { smv: String(smv) } : {}) });
      added++;
    } else {
      let touched = false;
      if (has && String(hit.smv || "") !== String(smv)) {
        hit.smv = String(smv);
        touched = true;
      }
      if (ht !== "" && String(hit.target || "") !== ht) {
        hit.target = ht;
        touched = true;
      }
      if (touched) updated++;
    }
  });
  return { added, updated };
}
