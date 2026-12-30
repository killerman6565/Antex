import { actualTime } from "@workspace/production-calc/antex";
import type { Request } from "express";
import { query } from "../lib/pg";
import { DEMO_MODE } from "../lib/demo";
import { getAuth } from "@clerk/express";
import { SETTINGS } from "./defaults";

export { text, num, fail, bad, missing, isDay, saToday, round2 } from "../purchasing/util";
import { text, bad } from "../purchasing/util";
export type Q = (sql: string, params?: unknown[]) => Promise<any[]>;

export const r1 = (n: number) => Math.round(n * 10) / 10;
export const r2 = (n: number) => Math.round(n * 100) / 100;
export const int = (v: unknown, d = 0): number => { const n = Number(v); return Number.isFinite(n) ? Math.trunc(n) : d; };
export const numOr = (v: unknown, d: number): number => { if (v === null || v === undefined || v === "") return d; const n = Number(v); return Number.isFinite(n) ? n : d; };
export const bool = (v: unknown): boolean => v === true || v === "true" || v === 1 || v === "1" || v === "on";

/** Who is doing this: the name the tablet sends (clock number and name), else the signed-in user, else the demo user. */
export const actor = (req: Request): string => text((req.body && (req.body.by || req.body.operator)) || (req.query && req.query.by), 80) || (DEMO_MODE ? "Demo user" : "") || "";

// Settings: kept in ax_settings, with the defaults from defaults.ts underneath. Cached for a few seconds so a busy board does not read them on every call.
let cache: { at: number; v: Record<string, any> } | null = null;
export async function settings(): Promise<Record<string, any>> {
  if (cache && Date.now() - cache.at < 5000) return cache.v;
  const out: Record<string, any> = { ...SETTINGS };
  try { for (const r of await query("SELECT key, value FROM ax_settings")) out[r.key] = r.value && typeof r.value === "object" && "v" in r.value ? r.value.v : r.value; } catch { /* table not there yet */ }
  cache = { at: Date.now(), v: out };
  return out;
}
export const clearSettingsCache = () => { cache = null; };
export async function setSetting(key: string, value: unknown) {
  await query("INSERT INTO ax_settings (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()", [key, JSON.stringify({ v: value })]);
  cache = null;
}
export const settingNum = (s: Record<string, any>, key: string, d: number): number => { const v = s[key]; const n = Number(v && typeof v === "object" && "value" in v ? v.value : v); return Number.isFinite(n) ? n : d; };
/** The factory minute rate in rand. The setting is { rand, basis, source } (or a plain number). One reader, so costing, lost time and the value of a point always agree. */
export const minuteRateOf = (st: Record<string, any>): number => { const v = st.minuteRate; const n = Number(v && typeof v === "object" ? v.rand : v); return Number.isFinite(n) && n > 0 ? n : Number((SETTINGS.minuteRate as { rand: number }).rand); };

/** Checks a value sent for a setting against the shape of its default (a number stays a number, a rate keeps its rand, a list stays a list), so a typo cannot turn every cost into NaN. Returns the value to store. */
export function checkSetting(key: string, def: unknown, v: unknown): unknown {
  const pos = (x: unknown, what: string) => { const n = typeof x === "string" && x.trim() !== "" ? Number(x.replace(",", ".")) : x; if (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > 1e9) throw bad(what + " must be a number that is not negative."); return n; };
  if (Array.isArray(def)) { if (!Array.isArray(v) || !v.length || v.length > 100 || v.some((x) => typeof x !== "string" || !x.trim() || x.length > 80)) throw bad("This setting is a list of names, with at least one."); return v.map((x: string) => x.trim()); }
  if (typeof def === "number") return pos(v, "This setting");
  if (typeof def === "string") { if (typeof v !== "string" || !v.trim() || v.length > 80) throw bad("This setting cannot be empty."); return v.trim(); }
  if (def && typeof def === "object") {
    if (Array.isArray(v)) throw bad("This setting has the wrong shape.");
    const o = v && typeof v === "object" ? (v as Record<string, unknown>) : null; // a bare number is accepted too, as before
    if ("rand" in def) { const rand = pos(o ? o.rand : v, "The minute rate"); if (!(rand > 0)) throw bad("The minute rate must be more than zero."); const d = def as Record<string, unknown>; const str = (x: unknown, fallback: unknown, n: number) => (typeof x === "string" && x.trim() ? x.trim().slice(0, n) : fallback); return { rand, basis: str(o && o.basis, d.basis, 300), source: str(o && o.source, d.source, 40), ...(o && typeof o.est === "boolean" ? { est: o.est } : {}) }; }
    if ("value" in def) return { value: pos(o ? o.value : v, "This setting"), ...(o && typeof o.est === "boolean" ? { est: o.est } : {}) };
  }
  return v;
}

/** One line of history against an order and/or a job. */
export async function event(kind: string, who: string, txt: string, ids: { orderId?: number | null; jobId?: number | null } = {}, q: Q = (s, p) => query(s, p as unknown[])) {
  try { await q("INSERT INTO ax_events (kind, order_id, job_id, who, text) VALUES ($1,$2,$3,$4,$5)", [kind, ids.orderId ?? null, ids.jobId ?? null, who, txt]); } catch { /* history must never stop the work */ }
}

/** The departments this person may plan and change. Empty = all (back office, administrators, and the demo). */
export async function scopeOf(req: Request): Promise<string[]> {
  if (DEMO_MODE) return [];
  const { userId } = getAuth(req);
  if (!userId) return [];
  const r = await query("SELECT depts FROM ax_user_scope WHERE user_id = $1", [userId]);
  return r.length ? (r[0].depts as string[]) : [];
}
export async function assertDept(req: Request, dept: string) {
  const s = await scopeOf(req);
  if (s.length && !s.includes(dept)) throw Object.assign(new Error("You work in " + s.join(" and ") + ". That belongs to another department."), { status: 403 });
}

export const dayStr = (v: unknown): string | null => { const s = text(v, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null; };
export function mustText(v: unknown, what: string, n = 200): string { const s = text(v, n); if (!s) throw bad(what + " is required."); return s; }

/** The moment a tablet action really happened: now, unless the save waited on the tablet (then it sends when it was pressed and what its clock said at sending). */
export function when(b: any): Date {
  const ms = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" ? Date.parse(v) : NaN);
  const at = ms(b && b.at), device = ms(b && b.deviceNow);
  if (!Number.isFinite(at) || !Number.isFinite(device)) return new Date();
  const t = actualTime(new Date(), at, device);
  if (t === "too_old") throw bad("This was saved more than 24 hours ago, so it cannot be booked. Tell the supervisor.");
  if (t === "future") throw bad("The tablet says this happens in the future. Check the tablet's date and time.");
  return t;
}
