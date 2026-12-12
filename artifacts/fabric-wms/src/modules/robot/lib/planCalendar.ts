// Working-day calendar for the order plan. Pure TypeScript. Days are "YYYY-MM-DD" strings handled in UTC so the
// time zone of the browser never shifts a date. Working days come from the shift calendar (weekends, rotations, one-off days and holidays),
// or, when only a list of non-working dates is given, are Monday to Friday less those dates.
import { shiftFor, type ShiftConfig } from "@workspace/production-calc";

/** Either the shift calendar (the truth) or, for older callers, just a list of non-working dates. */
export type WorkCal = ShiftConfig | string[];
/** The calendar from the robot settings: the shift calendar when there is one, else the old list of holidays. */
export const calOf = (cfg: { shift?: ShiftConfig; holidays?: string[] } | null | undefined): WorkCal => (cfg && cfg.shift ? cfg.shift : (cfg && cfg.holidays) || []);
/** A key that changes when the calendar does, for memo dependencies. */
export const calKey = (cal: WorkCal): string => (Array.isArray(cal) ? cal.join(",") : JSON.stringify([cal.week, cal.cycle, cal.holidays, cal.dayOverrides, cal.lineOverrides]));

const DAY = 86400000;
const ms = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

export function addDays(day: string, n: number): string {
  return iso(ms(day) + n * DAY);
}

export function isWorking(day: string, holidays: WorkCal): boolean {
  if (!Array.isArray(holidays)) return shiftFor(holidays, day).working;
  const w = new Date(ms(day)).getUTCDay();
  return w !== 0 && w !== 6 && holidays.indexOf(day) < 0;
}

// The day itself when it is a working day, otherwise the next one.
export function nextWorking(day: string, holidays: WorkCal): string {
  let d = day;
  for (let i = 0; i < 400 && !isWorking(d, holidays); i++) d = addDays(d, 1);
  return d;
}

// Moves by n working days (negative goes back). The start is moved to a working day first.
export function shiftWorking(day: string, n: number, holidays: WorkCal): string {
  let cur = nextWorking(day, holidays);
  const step = n >= 0 ? 1 : -1;
  let left = Math.abs(Math.round(n));
  for (let i = 0; left > 0 && i < 4000; i++) {
    cur = addDays(cur, step);
    if (isWorking(cur, holidays)) left--;
  }
  return cur;
}

// Working days you step from a to b: positive when b is later, negative when earlier.
export function workingOffset(a: string, b: string, holidays: WorkCal): number {
  if (a === b) return 0;
  const later = b > a;
  const lo = later ? a : b;
  const hi = later ? b : a;
  let n = 0;
  for (let d = addDays(lo, 1), i = 0; d <= hi && i < 4000; d = addDays(d, 1), i++) if (isWorking(d, holidays)) n++;
  return later ? n : -n;
}

export function workingList(from: string, count: number, holidays: WorkCal): string[] {
  const out: string[] = [];
  let d = nextWorking(from, holidays);
  while (out.length < count) {
    out.push(d);
    d = shiftWorking(d, 1, holidays);
  }
  return out;
}

// Daily goal and days for an order: qty / goal, shown as 5.1 days, and blocking whole working days (6).
export function plannedDays(qty: number, dailyGoal: number): number {
  return dailyGoal > 0 ? Math.round((qty / dailyGoal) * 100) / 100 : 0;
}

export function blockDays(days: number): number {
  return Math.max(1, Math.ceil(days - 1e-9));
}

export function planEnd(startDay: string, days: number, holidays: WorkCal): string {
  return shiftWorking(nextWorking(startDay, holidays), blockDays(days) - 1, holidays);
}

// Line goal for a day: operators x minutes x efficiency / SMV.
export function dailyGoalFor(operators: number, minutes: number, efficiencyPct: number, smv: number): number {
  return smv > 0 && operators > 0 && minutes > 0 ? Math.round((operators * minutes * (efficiencyPct / 100)) / smv) : 0;
}
