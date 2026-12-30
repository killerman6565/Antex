import { shiftOf, type Cal, type SpecialDay } from "@workspace/production-calc/antex";
import { query } from "../lib/pg";
import type { Q } from "./util";

// Working time comes from Settings: each department's shifts, and the factory's closed, short and extra days. Every sum that uses time goes through calOf.
const run: Q = (s, p) => query(s, p as unknown[]);

/** The days that are not like the others, from a little over a year back onwards. A kind the office did not pick from the list counts as closed. */
export async function specialDays(q: Q = run): Promise<Record<string, SpecialDay>> {
  const rows = await q("SELECT day::text AS day, kind, minutes FROM ax_calendar WHERE day >= current_date - 400");
  return Object.fromEntries(rows.map((r: any) => [r.day, { kind: r.kind === "short" || r.kind === "extra" ? r.kind : "closed", minutes: r.minutes } as SpecialDay]));
}

export function calOf(d: any, special: Record<string, SpecialDay> = {}): Cal {
  const shifts = d && Array.isArray(d.shifts) && d.shifts.length ? d.shifts.map(shiftOf) : undefined;
  // the minutes of an ordinary (Monday) working day, for the rules that think in days
  const day = shifts ? shifts.filter((s: { days: number[] }) => s.days.includes(1)).reduce((t: number, s: { minutes: number }) => t + s.minutes, 0) || shifts[0].minutes : d ? Number(d.minutes_per_day) : 552;
  const first = shifts ? shifts.reduce((a: number, s: { start: number }) => Math.min(a, s.start), 1440) : null;
  return {
    minutesPerDay: day, workDays: d ? Number(d.work_days) : 5,
    dayStart: first !== null ? String(Math.floor(first / 60)).padStart(2, "0") + ":" + String(first % 60).padStart(2, "0") : d ? d.day_start : "07:00",
    shifts, special,
  };
}

/** A calendar for each department, read fresh. */
export async function loadCals(q: Q = run): Promise<(dept: string) => Cal> {
  const [depts, special] = await Promise.all([q("SELECT * FROM ax_departments"), specialDays(q)]);
  const m = new Map<string, Cal>(depts.map((d: any) => [d.key, calOf(d, special)]));
  return (dept) => m.get(dept) || calOf(null, special);
}
