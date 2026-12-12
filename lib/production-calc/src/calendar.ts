import { isDayString, shiftFor, type ShiftConfig } from "./shift";

// Working days, from the shift calendar. A day is a working day when its pattern has slots.

export const addDays = (day: string, n: number): string => {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export const isWorkingDay = (shift: ShiftConfig, day: string, lineId = ""): boolean => shiftFor(shift, day, lineId).working;

/** The first working day after `day`. Gives up after a year of closed days and returns that last day. */
export function nextWorkingDay(shift: ShiftConfig, day: string, lineId = ""): string {
  let d = day;
  for (let i = 0; i < 366; i++) { d = addDays(d, 1); if (isWorkingDay(shift, d, lineId)) return d; }
  return d;
}

/** `day` itself when it is a working day, otherwise the next one. */
export function onOrAfterWorkingDay(shift: ShiftConfig, day: string, lineId = ""): string {
  return isWorkingDay(shift, day, lineId) ? day : nextWorkingDay(shift, day, lineId);
}

/** The day that is n working days after (or before, if n is negative) `day`. n = 0 gives the day itself if it works, else the next one. */
export function addWorkingDays(shift: ShiftConfig, day: string, n: number, lineId = ""): string {
  if (!isDayString(day)) return day;
  let d = day;
  if (n === 0) return onOrAfterWorkingDay(shift, d, lineId);
  const step = n > 0 ? 1 : -1;
  let left = Math.abs(n);
  for (let i = 0; i < 4000 && left > 0; i++) { d = addDays(d, step); if (isWorkingDay(shift, d, lineId)) left--; }
  return d;
}

/** How many working days there are from `from` to `to`, both counted. */
export function workingDaysBetween(shift: ShiftConfig, from: string, to: string, lineId = ""): number {
  if (!isDayString(from) || !isDayString(to) || to < from) return 0;
  let n = 0;
  for (let d = from, i = 0; d <= to && i < 4000; d = addDays(d, 1), i++) if (isWorkingDay(shift, d, lineId)) n++;
  return n;
}

/** Minutes people work between two days, both counted: the sum of each working day's shift minutes. */
export function workingMinutesBetween(shift: ShiftConfig, from: string, to: string, lineId = ""): number {
  if (!isDayString(from) || !isDayString(to) || to < from) return 0;
  let n = 0;
  for (let d = from, i = 0; d <= to && i < 4000; d = addDays(d, 1), i++) n += shiftFor(shift, d, lineId).shiftMinutes;
  return n;
}
