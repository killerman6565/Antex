import { planStatus, addDays, daysBetween, saDay, workingMinutesBetween, workingWindows, type Cal } from "@workspace/production-calc/antex";
import type { Job, Risk } from "../types";
import type { CSSProperties } from "react";

// Shapes and helpers for the planning board. The time axis works in "SA ms" (the instant shifted two hours so UTC getters read South African clock time).
export const DAY = 86400000, SA = 2 * 3600000;
export type CalEntry = Cal & { name: string; colour: string; lanes: boolean };
export type BMachine = { code: string; name: string; dept: string; grp: string; kind: "production" | "prep" | "packing"; heads: number; status: "ok" | "down" };
export type PJob = Job & { dueIso: string | null };
export type Board = { now: string; planAt?: string | null; dept: string; scope: string[]; calendar: Record<string, CalEntry>; machines: BMachine[]; blocks?: { id: number; machine: string; startsAt: string; endsAt: string; kind: string; note: string; serviceId: number | null }[]; changeovers?: { id: number; machine: string; startsAt: string; endsAt: string; size: string; going: boolean }[]; jobs: Job[]; queue: Job[]; counts: { draft: number; late: number; atRisk: number; queued: number } };
export type Axis = { startSA: number; days: number; dayW: number; startDow: number };

export const MOVABLE = ["queued", "draft", "planned", "ready"];
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** The API sometimes sends a due date as a JS date string ("Tue Dec 15"); turn either form into YYYY-MM-DD, taking the year nearest to today. */
export function parseDue(due: string | null | undefined, today: string): string | null {
  if (!due) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(due)) return due.slice(0, 10);
  const m = /([A-Za-z]{3})[a-z]*\s+(\d{1,2})(?:\s+(\d{4}))?/.exec(due); if (!m) return null;
  const mo = MONTHS.indexOf(m[1].toLowerCase()); if (mo < 0) return null;
  const y0 = Number(today.slice(0, 4)); let best = ""; let bestD = Infinity;
  for (const y of m[3] ? [Number(m[3])] : [y0 - 1, y0, y0 + 1]) { const s = y + "-" + String(mo + 1).padStart(2, "0") + "-" + m[2].padStart(2, "0"); const d = Math.abs(daysBetween(today, s)); if (d < bestD) { bestD = d; best = s; } }
  return best;
}

/** Risk worked out here from the planned finish and the due date, so the colour is right even when the server sends the due date in a form it cannot read. */
export function normJob(j: Job, today: string, pack: number, buf: number): PJob {
  const dueIso = parseDue(j.due, today);
  const finished = j.status === "done" || j.status === "cancelled";
  const risk: Risk = finished ? "on_track" : j.status === "queued" ? "no_date" : planStatus(j.plannedEnd ? new Date(j.plannedEnd) : null, dueIso, pack, buf);
  return { ...j, dueIso, risk };
}

/** "Ready 15 Dec, due 14 Dec: late by 1 day" in plain words. */
export function finishVsDue(j: PJob, pack: number): { line: string; late: boolean } {
  if (!j.plannedEnd) return { line: "No planned finish yet.", late: false };
  const fin = saDay(new Date(j.plannedEnd)), ready = addDays(fin, pack);
  if (!j.dueIso) return { line: "Finishes " + shortDay(fin) + ". No due date.", late: false };
  const slack = daysBetween(ready, j.dueIso);
  const tail = slack < 0 ? "late by " + -slack + (slack === -1 ? " day" : " days") : j.risk === "at_risk" ? "at risk (" + slack + (slack === 1 ? " day" : " days") + " to spare)" : "on track";
  return { line: "Finishes " + shortDay(fin) + ", packed and ready " + shortDay(ready) + ", due " + shortDay(j.dueIso) + ": " + tail + ".", late: slack < 0 };
}
export const shortDay = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-ZA", { timeZone: "UTC", weekday: "short", day: "2-digit", month: "short" });

export function makeAxis(now: Date, jobs: Job[], dayW: number): Axis {
  const today = saDay(now), start = addDays(today, -1);
  let last = addDays(today, 14);
  for (const j of jobs) if (j.plannedEnd) { const e = saDay(new Date(j.plannedEnd)); if (e > last) last = e; }
  const days = Math.min(75, daysBetween(start, last) + 3);
  const startSA = Date.parse(start + "T00:00:00Z");
  return { startSA, days, dayW, startDow: new Date(startSA).getUTCDay() };
}
export const xOf = (ax: Axis, iso: string | Date) => ((typeof iso === "string" ? Date.parse(iso) : iso.getTime()) + SA - ax.startSA) / DAY * ax.dayW;
export const timeAtX = (ax: Axis, x: number) => new Date(ax.startSA + (x / ax.dayW) * DAY - SA);

/** Background for a machine row: grey for time that is not worked (days off, holidays, shutdowns and, when zoomed in, nights), a thin line between days. */
export function rowBackground(ax: Axis, c: Cal, nights: boolean): CSSProperties {
  const shade = "rgba(15,23,42,0.07)", stops: string[] = [], total = ax.days * 1440;
  // working time across the whole axis, in minutes from its first midnight; the day before is included for a night shift that runs into it
  const first = new Date(ax.startSA).toISOString().slice(0, 10), work: [number, number][] = [];
  for (let i = -1; i < ax.days; i++) {
    const w = workingWindows(addDays(first, i), c);
    if (!nights) { if (w.length && i >= 0) work.push([i * 1440, (i + 1) * 1440]); }
    else for (const [a, b] of w) work.push([i * 1440 + a, i * 1440 + b]);
  }
  work.sort((a, b) => a[0] - b[0]);
  let at = 0; const pc = (m: number) => ((m / total) * 100).toFixed(3) + "%";
  const off = (to: number) => { if (to > at) stops.push(`transparent ${pc(at)}`, `${shade} ${pc(at)} ${pc(to)}`, `transparent ${pc(to)}`); };
  for (const [a, b] of work) { off(Math.min(total, a)); at = Math.max(at, Math.min(total, b)); }
  off(total);
  return { backgroundImage: `linear-gradient(to right,#e5e7eb 1px,transparent 1px)` + (stops.length ? `, linear-gradient(to right,${stops.join(",")})` : ""), backgroundSize: `${ax.dayW}px 100%` + (stops.length ? `, ${ax.days * ax.dayW}px 100%` : ""), backgroundRepeat: "repeat-x, no-repeat" };
}

/** Stack jobs that overlap in time into sub rows on one machine. */
export function stack(jobs: PJob[]): { rows: number; sub: Map<number, number> } {
  const sub = new Map<number, number>(), ends: number[] = [];
  for (const j of [...jobs].sort((a, b) => Date.parse(a.plannedStart!) - Date.parse(b.plannedStart!))) {
    const s = Date.parse(j.plannedStart!), e = Date.parse(j.plannedEnd || j.plannedStart!);
    let k = ends.findIndex((x) => x <= s); if (k < 0) { k = ends.length; ends.push(0); }
    ends[k] = e; sub.set(j.id, k);
  }
  return { rows: Math.max(1, ends.length), sub };
}

/** Planned machine minutes in the next 14 days against the working minutes the department's machines have in that time (est.: lanes count by share of heads). */
export function loadPct(b: Board, dept: string, jobs: PJob[]): number | null {
  const cal = b.calendar[dept]; if (!cal) return null;
  const now = new Date(b.now), to = new Date(now.getTime() + 14 * DAY);
  const ms = b.machines.filter((m) => m.dept === dept && m.kind === "production" && m.status !== "down"); if (!ms.length) return null;
  const heads = new Map(ms.map((m) => [m.code, m.heads || 1]));
  const per = workingMinutesBetween(now, to, cal); if (per <= 0) return null;
  let used = 0;
  for (const j of jobs) {
    if (j.dept !== dept || j.kind !== "main" || !j.plannedStart || !j.plannedEnd || !heads.has(j.machine) || ["done", "cancelled"].includes(j.status)) continue;
    const a = new Date(Math.max(Date.parse(j.plannedStart), now.getTime())), z = new Date(Math.min(Date.parse(j.plannedEnd), to.getTime()));
    used += workingMinutesBetween(a, z, cal) * (cal.lanes ? Math.min(1, j.heads / (heads.get(j.machine) || 1)) : 1);
  }
  return Math.round((used / (per * ms.length)) * 100);
}

/** When a machine is next free, from its last planned finish (shortcut: for looms with lanes this is the last finish on any head, so it is cautious). */
export function freeFrom(code: string, jobs: Job[], now: string): string {
  let t = Date.parse(now);
  for (const j of jobs) if (j.machine === code && j.plannedEnd && !["done", "cancelled"].includes(j.status)) t = Math.max(t, Date.parse(j.plannedEnd));
  return new Date(t).toISOString();
}

export const GLYPH: Record<Risk, string> = { on_track: "✓", at_risk: "!", late: "▲", no_date: "?" };
