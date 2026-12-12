import { addDays } from "./calendar";

// The critical path schedule: target dates worked backwards from the delivery date, and projected dates worked forwards from what has actually
// happened. A step's lead time is in calendar days, or in working days of its calendar (South Africa, China ...) when workingDays is set.
// A step depends on the step before it on the chain, or on a step named explicitly. When a step runs late, the steps that depend on it move.

export type Calendar = { id: string; name: string; /** weekdays worked, Monday = 1 ... Sunday = 7, for example "12345" */ workdays: string; holidays: string[] };

export type SchedStep = {
  no: number;
  key: string;
  leadDays: number;
  /** position (no) of the step this one follows, or null for the first */
  dependsOn: number | null;
  critical: boolean;
  isDispatch?: boolean;
  /** a parallel step fixed to a number of days before dispatch instead of following a step */
  daysBeforeDispatch?: number;
  workingDays?: boolean;
  calendarId?: string;
};

export type Calendars = Record<string, Calendar>;
export const DEFAULT_CALENDAR: Calendar = { id: "za", name: "South Africa", workdays: "12345", holidays: [] };

const isoWeekday = (day: string): number => { const w = new Date(day + "T00:00:00Z").getUTCDay(); return w === 0 ? 7 : w; };

export function isWorkingOn(cal: Calendar, day: string): boolean {
  return cal.workdays.includes(String(isoWeekday(day))) && !cal.holidays.includes(day);
}

const calOf = (s: SchedStep, cals: Calendars): Calendar => (s.calendarId && cals[s.calendarId]) || cals.za || DEFAULT_CALENDAR;

/** n days before `day`: calendar days, or working days of the calendar. */
export function subtractLead(day: string, n: number, working: boolean | undefined, cal: Calendar): string {
  if (!working) return addDays(day, -n);
  let d = day, left = Math.max(0, Math.round(n));
  for (let i = 0; i < 4000 && left > 0; i++) { d = addDays(d, -1); if (isWorkingOn(cal, d)) left--; }
  return d;
}

/** n days after `day`: calendar days, or working days of the calendar. */
export function addLead(day: string, n: number, working: boolean | undefined, cal: Calendar): string {
  if (!working) return addDays(day, n);
  let d = day, left = Math.max(0, Math.round(n));
  for (let i = 0; i < 4000 && left > 0; i++) { d = addDays(d, 1); if (isWorkingOn(cal, d)) left--; }
  return d;
}

/** The date each step should be done by, keyed by step position, worked back from the delivery date. */
export function targetDates(steps: SchedStep[], delivery: string, cals: Calendars = {}): Record<number, string> {
  const out: Record<number, string> = {};
  const successors = new Map<number, SchedStep[]>();
  for (const s of steps) if (s.dependsOn !== null) { const l = successors.get(s.dependsOn) || []; l.push(s); successors.set(s.dependsOn, l); }
  for (const s of [...steps].reverse()) {
    if (s.daysBeforeDispatch !== undefined) { out[s.no] = subtractLead(delivery, s.daysBeforeDispatch, s.workingDays, calOf(s, cals)); continue; }
    const next = successors.get(s.no) || [];
    if (s.isDispatch || !next.length) { out[s.no] = delivery; continue; }
    out[s.no] = next.map((c) => subtractLead(out[c.no], c.leadDays, c.workingDays, calOf(c, cals))).sort()[0];
  }
  return out;
}

/**
 * Where each step now looks like finishing. A finished step is its actual date. An unfinished step is the later of its target and the date its
 * predecessor's projection allows (the predecessor's date plus this step's lead time), and never earlier than today, because it has not happened yet.
 * So a step that slips pushes every step that depends on it.
 */
export function projectedDates(steps: SchedStep[], targets: Record<number, string>, actuals: Record<string, string | null | undefined>, today: string, cals: Calendars = {}): Record<number, string> {
  const out: Record<number, string> = {};
  for (const s of steps) {
    const actual = actuals[s.key];
    if (actual) { out[s.no] = actual; continue; }
    let p = targets[s.no];
    if (s.dependsOn !== null && out[s.dependsOn]) {
      const later = addLead(out[s.dependsOn], s.leadDays, s.workingDays, calOf(s, cals));
      if (later > p) p = later;
    }
    if (p < today) p = today;
    out[s.no] = p;
  }
  return out;
}

/** Days between two ISO days (a minus b). */
export const daysBetween = (a: string, b: string): number => Math.round((new Date(a + "T00:00:00Z").getTime() - new Date(b + "T00:00:00Z").getTime()) / 86400000);
