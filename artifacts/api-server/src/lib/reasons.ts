import { randomUUID } from "node:crypto";
import { query } from "./pg";
import { DEFAULT_LOST_REASONS } from "@workspace/production-calc";

const DEFAULT_DEFECT_TYPES = ["Broken stitch", "Open seam", "Measurement out of tolerance", "Puckering", "Shading", "Stains or soiling"];

// The one home for every pick list of reasons (table reason_codes, edited in Settings, Reason lists). The lists that used to live in four places (lost time and defect types in the
// robot settings, late reasons in Order Management settings, absence reasons in the reference data) are read from here; their old editors save here too. A reason is switched off,
// never deleted, so old records keep their wording.
export type LostReason = { reason: string; offStandard: boolean };

type Row = { id: string; kind: string; code: string; name: string; flags: Record<string, boolean>; position: number; active: boolean };
let cache: { at: number; rows: Row[] } | null = null;
export function clearReasonCache() { cache = null; }
async function all(): Promise<Row[]> {
  if (cache && Date.now() - cache.at < 10_000) return cache.rows;
  const rows = (await query("SELECT id, kind, code, name, flags, position, active FROM reason_codes ORDER BY kind, position, name")) as Row[];
  cache = { at: Date.now(), rows };
  return rows;
}
export async function reasonRows(kind: string, includeOff = false): Promise<Row[]> { return (await all()).filter((r) => r.kind === kind && (includeOff || r.active)); }
export async function hasReasons(kind: string): Promise<boolean> { return (await reasonRows(kind, true)).length > 0; }

/** null when nothing is stored for the kind (the caller then keeps its own default). */
export async function lostReasonList(): Promise<LostReason[] | null> { const r = await reasonRows("lost_time"); return r.length ? r.map((x) => ({ reason: x.name, offStandard: !!x.flags.offStandard })) : null; }
export async function defectTypeList(): Promise<string[] | null> { const r = await reasonRows("defect"); return r.length ? r.map((x) => x.name) : null; }
export async function lateReasonList(): Promise<string[] | null> { const r = await reasonRows("late"); return r.length ? r.map((x) => x.name) : null; }
export async function absenceReasonList(): Promise<{ id: string; name: string }[] | null> { const r = await reasonRows("absence"); return r.length ? r.map((x) => ({ id: x.code, name: x.name })) : null; }

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) || "reason";

/** Make the list for `kind` exactly `items` in that order: a name that is already there keeps its record (and its id), a new name is added, a name left out is switched off. */
export async function replaceReasons(kind: string, items: { name: string; flags?: Record<string, boolean>; code?: string }[]): Promise<void> {
  const seen = new Set<string>();
  const clean = items.map((x) => ({ ...x, name: String(x.name || "").trim().replace(/\s+/g, " ").slice(0, 120) })).filter((x) => { const k = x.name.toLowerCase(); if (!x.name || seen.has(k)) return false; seen.add(k); return true; });
  const have = await query("SELECT id, code, name FROM reason_codes WHERE kind = $1", [kind]);
  const byName = new Map(have.map((r: any) => [String(r.name).toLowerCase(), r]));
  const codes = new Set(have.map((r: any) => String(r.code)));
  const keep: string[] = [];
  for (const [i, it] of clean.entries()) {
    const row = byName.get(it.name.toLowerCase());
    if (row) {
      await query("UPDATE reason_codes SET position = $2, active = true, flags = COALESCE($3::jsonb, flags) WHERE id = $1", [row.id, i, it.flags ? JSON.stringify(it.flags) : null]);
      keep.push(row.id);
    } else {
      let code = it.code || slug(it.name); let n = 2; while (codes.has(code)) code = slug(it.name) + "_" + n++;
      codes.add(code);
      const id = randomUUID().replace(/-/g, "").slice(0, 12);
      await query("INSERT INTO reason_codes (id, kind, code, name, flags, position, active) VALUES ($1,$2,$3,$4,$5,$6,true)", [id, kind, code, it.name, JSON.stringify(it.flags || {}), i]);
      keep.push(id);
    }
  }
  await query("UPDATE reason_codes SET active = false WHERE kind = $1 AND NOT (id = ANY($2::text[]))", [kind, keep]);
  clearReasonCache();
}

/** Once, at start-up: copy the old lists into reason_codes for any kind that has none yet. Safe to repeat. */
export async function importLegacyReasons(): Promise<Record<string, number>> {
  const done: Record<string, number> = {};
  const robot = (await query("SELECT data FROM robot_config WHERE key = 'main'"))[0]?.data || {};
  if (!(await hasReasons("lost_time"))) {
    const list: LostReason[] = Array.isArray(robot.lostReasons) && robot.lostReasons.length ? robot.lostReasons : DEFAULT_LOST_REASONS;
    await replaceReasons("lost_time", list.map((x) => ({ name: x.reason, flags: { offStandard: !!x.offStandard } }))); done.lost_time = list.length;
  }
  if (!(await hasReasons("defect"))) {
    const list: string[] = Array.isArray(robot.defectTypes) && robot.defectTypes.length ? robot.defectTypes : DEFAULT_DEFECT_TYPES;
    await replaceReasons("defect", list.map((n) => ({ name: n }))); done.defect = list.length;
  }
  if (!(await hasReasons("late"))) {
    const cp = (await query("SELECT value FROM cp_settings WHERE key = 'settings'").catch(() => []))[0]?.value;
    let late: string[] | null = null;
    try { const v = typeof cp === "string" ? JSON.parse(cp) : cp; if (v && Array.isArray(v.lateReasons)) late = v.lateReasons; } catch { /* none */ }
    if (!late) { const { DEFAULT_LATE_REASONS } = await import("../om/controlPanel"); late = DEFAULT_LATE_REASONS; }
    await replaceReasons("late", late!.map((n) => ({ name: n }))); done.late = late!.length;
  }
  if (!(await hasReasons("absence"))) {
    const a = (await query("SELECT data FROM ref_data WHERE key = 'absenceReasons'"))[0]?.data;
    if (Array.isArray(a) && a.length) { await replaceReasons("absence", a.map((x: any) => ({ name: x.name, code: x.id }))); done.absence = a.length; }
  }
  return done;
}
