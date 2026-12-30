// Antex maths: packing weights, run rates, machine calendars, prediction, stock status. Pure functions, used by the API and the web app.
// Machine time, not people time: Antex plans machines (metres divided by the run rate) and measures run minutes against planned minutes.

export const r1 = (n: number) => Math.round(n * 10) / 10;
export const r2 = (n: number) => Math.round(n * 100) / 100;
export const r3 = (n: number) => Math.round(n * 1000) / 1000;

// ---------------------------------------------------------------- packing

/** Gross weight on the scale that a unit of `metres` should show: the tape (grams per metre times metres) plus the packaging. Grams. */
export const targetGrossG = (metres: number, gpm: number, tareG: number): number => metres * gpm + tareG;

/** How many metres are on the scale: (gross - tare) divided by grams per metre. Used in count mode for odd lots. */
export const metresFromGross = (grossG: number, tareG: number, gpm: number): number => (gpm > 0 ? Math.max(0, (grossG - tareG) / gpm) : 0);

export type WeightCheck = { status: "ok" | "low" | "high" | "none"; diffG: number; diffPct: number; lowG: number; highG: number };
/** Is the scale reading inside tolerance of the target? Tolerance is a percentage of the net (tape) weight. */
export function weightCheck(grossG: number | null | undefined, metres: number, gpm: number, tareG: number, tolerancePct: number): WeightCheck {
  const target = targetGrossG(metres, gpm, tareG), net = metres * gpm, tol = (net * tolerancePct) / 100;
  const base = { lowG: r1(target - tol), highG: r1(target + tol) };
  if (grossG === null || grossG === undefined || !Number.isFinite(grossG) || !(gpm > 0)) return { status: "none", diffG: 0, diffPct: 0, ...base };
  const diffG = grossG - target;
  return { status: Math.abs(diffG) <= tol ? "ok" : diffG < 0 ? "low" : "high", diffG: r1(diffG), diffPct: net > 0 ? r2((diffG / net) * 100) : 0, ...base };
}

/** Rejects are weighed in kg; the run's piece weight turns them into metres. */
/**
 * Grams a metre of a roll, one order of choice everywhere: this run's figure (the sample weighed at set-up, or set on the job),
 * then the order line, then the product. Null when none of them has one.
 */
export const weightFor = (run?: number | string | null, line?: number | string | null, product?: number | string | null): number | null => {
  for (const v of [run, line, product]) if (Number(v) > 0) return Number(v);
  return null;
};
export const rejectMetres = (kg: number, gpm: number): number => (gpm > 0 ? (kg * 1000) / gpm : 0);

/** Yarn to issue for a job: metres times grams per metre, plus an allowance for waste. Kilograms. */
export const yarnKg = (metres: number, gpm: number, allowancePct = 5): number => (metres * gpm * (1 + allowancePct / 100)) / 1000;

/** Piece weight from a sample: a measured length and its weight. */
export const gpmFromSample = (sampleG: number, sampleM: number): number => (sampleM > 0 ? sampleG / sampleM : 0);

// ---------------------------------------------------------------- run rates

/** The old stopwatch way: the time for the first N metres (10 by default) gives the run speed in metres per minute. */
export const rateFromStopwatch = (seconds: number, metres = 10): number => (seconds > 0 ? metres / (seconds / 60) : 0);

/** Measured rate per head: metres made, divided by the run minutes and the heads that were running. */
export const measuredRate = (metres: number, runMinutes: number, heads = 1): number => (runMinutes > 0 && heads > 0 ? metres / runMinutes / heads : 0);

/** Machine minutes a job needs: metres divided by (rate per head x heads), then divided by the efficiency the plan assumes (85% means one planned minute is 0.85 run minutes). */
export function durationMin(metres: number, ratePerHead: number, heads: number, efficiencyPct = 85): number {
  const rate = ratePerHead * Math.max(1, heads), eff = efficiencyPct > 0 ? efficiencyPct / 100 : 1;
  return rate > 0 ? metres / rate / eff : 0;
}

/** Which rate to trust: measured (enough runs), then the product's own, then the department default. */
export function chooseRate(measured: { rate: number; runs: number; accepted?: boolean } | null | undefined, product: number | null | undefined, dept: number, minRuns = 3): { rate: number; source: "measured" | "product" | "default" } {
  if (measured && measured.runs >= minRuns && measured.rate > 0 && (measured.accepted || !speedSuspect(measured.rate, product))) return { rate: r3(measured.rate), source: "measured" };
  if (product && product > 0) return { rate: product, source: "product" };
  return { rate: dept, source: "default" };
}

// ---------------------------------------------------------------- machine calendar (South African time, UTC+2, no daylight saving)

/** A shift as working time: when it starts (minutes after midnight), how many minutes it works, and which weekdays (1 = Monday). It may run past midnight. */
export type Shift = { start: number; minutes: number; days: number[] };
/** A day that is not like the others. closed: nobody works. short: only this many minutes. extra: worked although it is normally off (a holiday or a Saturday). */
export type SpecialDay = { kind: "closed" | "short" | "extra"; minutes?: number | null };
export type Cal = { minutesPerDay: number; workDays: number; dayStart: string; shifts?: Shift[]; special?: Record<string, SpecialDay> };

const SA = 2 * 3600 * 1000, DAY = 86400000;
const clockMin = (s: string | undefined, fallback: number) => { const m = /^(\d{1,2}):(\d{2})$/.exec(s || ""); return m ? Number(m[1]) * 60 + Number(m[2]) : fallback; };
const startMin = (c: Cal) => clockMin(c.dayStart, 420);
/** A shift as it is typed in Settings (start, end, unpaid break) turned into working time. An end at or before the start is the next morning. */
export function shiftOf(s: { start: string; end: string; breakMin?: number | null; days?: number[] }): Shift {
  const a = clockMin(s.start, 420); let b = clockMin(s.end, a); if (b <= a) b += 1440;
  return { start: a, minutes: Math.max(0, b - a - (Number(s.breakMin) || 0)), days: s.days && s.days.length ? s.days : [1, 2, 3, 4, 5] };
}
// "SA ms": the instant shifted so UTC getters read South African clock time.
const toSA = (d: Date) => d.getTime() + SA;
const fromSA = (ms: number) => new Date(ms - SA);
const dayFloor = (saMs: number) => Math.floor(saMs / DAY) * DAY;
const weekday = (d0: number) => ((new Date(d0).getUTCDay() + 6) % 7) + 1;
const shiftsOn = (c: Cal, wd: number): Shift[] =>
  c.shifts && c.shifts.length ? c.shifts.filter((s) => s.days.includes(wd))
  : wd <= Math.max(1, Math.min(7, c.workDays)) ? [{ start: startMin(c), minutes: c.minutesPerDay, days: [wd] }] : [];

/** The working windows that begin on one SA day, in SA ms. */
function windowsOn(d0: number, c: Cal): [number, number][] {
  const sp = c.special ? c.special[new Date(d0).toISOString().slice(0, 10)] : undefined;
  if (sp && sp.kind === "closed") return [];
  let shifts = shiftsOn(c, weekday(d0));
  if (!shifts.length && sp && sp.kind === "extra") shifts = shiftsOn(c, 1); // an extra day is worked like a Monday
  let out: [number, number][] = shifts.map((s): [number, number] => [d0 + s.start * 60000, d0 + (s.start + s.minutes) * 60000]).sort((a, b) => a[0] - b[0]);
  if (sp && sp.minutes !== undefined && sp.minutes !== null) {
    let left = sp.minutes * 60000;
    out = out.map(([a, b]): [number, number] => { const e = Math.min(b, a + Math.max(0, left)); left -= e - a; return [a, e]; }).filter(([a, b]) => b > a);
  }
  return out;
}

/** Every working window from `from` (SA ms) onwards, in order, never overlapping. Starts the day before, because a night shift runs into the morning. */
function* windows(from: number, c: Cal): Generator<[number, number]> {
  let last = from;
  for (let i = -1; i < 4000; i++) {
    for (const [a, b] of windowsOn(dayFloor(from) + i * DAY, c)) { const s = Math.max(a, last); if (b > s) { yield [s, b]; last = b; } }
  }
}

/** The working windows that begin on a day, as minutes after that day's midnight (past 1440 when a night shift runs into the morning). The board shades the rest. */
export function workingWindows(day: string, c: Cal): [number, number][] {
  const d0 = Date.parse(day + "T00:00:00Z");
  return windowsOn(d0, c).map(([a, b]): [number, number] => [(a - d0) / 60000, (b - d0) / 60000]);
}

/**
 * The hours a shift report covers. A reporting day runs 24 hours from the first shift's start. "day" ends where the second shift starts
 * (12 hours on when there is only one), "night" is the rest, so day and night together are the whole day and nothing is counted twice.
 */
export function shiftWindow(day: string, c: Cal, shift: "day" | "night" | "" = ""): { from: Date; to: Date } {
  const starts = [...new Set((c.shifts || []).map((s) => s.start))].sort((a, b) => a - b);
  const first = starts.length ? starts[0] : startMin(c), second = starts.length > 1 ? starts[1] : first + 720;
  const at = (min: number) => new Date(Date.parse(day + "T00:00:00+02:00") + min * 60000);
  return { from: at(shift === "night" ? second : first), to: at(shift === "day" ? second : first + 1440) };
}

/** The first moment work can happen at or after `from`. */
export function workStart(from: Date, c: Cal): Date {
  for (const [a] of windows(toSA(from), c)) return fromSA(a);
  return from;
}

/** `from` plus working minutes, skipping nights, days off, holidays and shutdowns. */
export function addWorkingMinutes(from: Date, minutes: number, c: Cal): Date {
  let left = Math.max(0, minutes) * 60000, end = toSA(from);
  for (const [a, b] of windows(toSA(from), c)) {
    if (left <= b - a) return fromSA(a + left);
    left -= b - a; end = b;
  }
  return fromSA(end);
}

/** Working minutes between two instants. */
export function workingMinutesBetween(a: Date, b: Date, c: Cal): number {
  if (b <= a) return 0;
  const hi = toSA(b); let total = 0;
  for (const [s, e] of windows(toSA(a), c)) { if (s >= hi) break; total += Math.min(e, hi) - s; }
  return total / 60000;
}

// ---------------------------------------------------------------- what the tablet books

/**
 * When something was really done, for a save that waited on a tablet with no signal. Both `at` and `deviceNow` come from the tablet's own clock, so a wrong clock cancels out.
 * Up to 24 hours back is accepted; older, or "in the future", is refused.
 */
export function actualTime(serverNow: Date, at: number, deviceNow: number): Date | "too_old" | "future" {
  const lag = deviceNow - at;
  if (lag < -60000) return "future";
  if (lag > 24 * 3600000) return "too_old";
  return new Date(serverNow.getTime() - Math.max(0, lag));
}

/** Is a booking possible? More than 1.5 times what the machine could make in the minutes since the last one is asked about; more than 10 times is refused. */
export function bookingCheck(metres: number, minutes: number, ratePerHead: number, heads: number): { verdict: "ok" | "ask" | "refuse"; hours: number } {
  const perMin = ratePerHead * Math.max(1, heads);
  if (!(perMin > 0) || !(metres > 0)) return { verdict: "ok", hours: 0 };
  const possible = perMin * Math.max(0, minutes);
  return { verdict: metres > possible * 10 ? "refuse" : metres > possible * 1.5 ? "ask" : "ok", hours: Math.round((metres / perMin / 60) * 10) / 10 };
}

// ---------------------------------------------------------------- how long a run really ran

export type RunSpan = { start: Date; end: Date };
/** A stop on the machine during a run. `share` is how much of the run it took: 1 for the whole machine, 1 / heads for one head. No end = still stopped. */
export type RunStop = { start: Date; end: Date | null; share?: number };

const mergeSpans = (a: [number, number][]): [number, number][] => {
  const out: [number, number][] = [];
  for (const [s, e] of [...a].sort((x, y) => x[0] - y[0])) { const l = out[out.length - 1]; if (l && s <= l[1]) l[1] = Math.max(l[1], e); else if (e > s) out.push([s, e]); }
  return out;
};
const without = (s: number, e: number, cut: [number, number][]): [number, number][] => {
  const out: [number, number][] = []; let cur = s;
  for (const [cs, ce] of cut) { if (ce <= cur || cs >= e) continue; if (cs > cur) out.push([cur, cs]); cur = Math.max(cur, ce); }
  if (cur < e) out.push([cur, e]);
  return out;
};

/**
 * Minutes a run took: the working time between its start and end, less stops (a head stop takes its share only). Nights and weekends do not count.
 * A run entirely outside working hours (overtime) still took time, so it is measured by the clock, unless `outside` is "ignore" (uptime counts planned time only).
 */
export function runMinutes(run: RunSpan, stops: RunStop[], cal: Cal, outside: "clock" | "ignore" = "clock"): number {
  const clock = (a: number, b: number) => Math.max(0, b - a) / 60000;
  const inHours = (a: number, b: number) => workingMinutesBetween(new Date(a), new Date(b), cal);
  const lo = run.start.getTime(), hi = run.end.getTime();
  const measure = outside === "clock" && inHours(lo, hi) === 0 ? clock : inHours;
  const clip = (x: RunStop): [number, number] => [Math.max(lo, x.start.getTime()), Math.min(hi, x.end ? x.end.getTime() : hi)];
  const whole = mergeSpans(stops.filter((x) => (x.share ?? 1) >= 1).map(clip));
  let lost = whole.reduce((t, [a, b]) => t + measure(a, b), 0);
  for (const x of stops) {
    const share = x.share ?? 1; if (share >= 1) continue;
    const [a, b] = clip(x); if (b <= a) continue;
    lost += share * without(a, b, whole).reduce((t, [c, d]) => t + measure(c, d), 0); // not counted twice while the whole machine was also stopped
  }
  return Math.max(0, measure(lo, hi) - lost);
}

/** The middle value, so one bad booking cannot move a figure. */
export function median(values: number[]): number | null {
  if (!values.length) return null;
  const v = [...values].sort((a, b) => a - b), m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** A measured speed more than twice, or less than half, the product's own is suspect (wrong booking, wrong unit) until somebody accepts it. */
export const speedSuspect = (measured: number, own: number | null | undefined): boolean => !!own && own > 0 && (measured > own * 2 || measured < own / 2);

/** South African calendar day (YYYY-MM-DD) of an instant. */
export const saDay = (d: Date): string => new Date(toSA(d)).toISOString().slice(0, 10);
/** Today in South Africa. */
export const saToday = (): string => saDay(new Date());
/** Whole calendar days from day a to day b (b later is positive). */
export const daysBetween = (a: string, b: string): number => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / DAY);
export const addDays = (day: string, n: number): string => new Date(Date.parse(day + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);

// ---------------------------------------------------------------- prediction

export type PlanStatus = "on_track" | "at_risk" | "late" | "no_date";
/**
 * Is a job (or order line) going to be ready for its due date? `finish` is the predicted end of production; packing and dispatch take `packDays` more.
 * Late: ready after the due date. At risk: ready within `bufferDays` of it. Otherwise on track.
 */
export function planStatus(finish: Date | null | undefined, due: string | null | undefined, packDays = 1, bufferDays = 1): PlanStatus {
  if (!finish || !due) return "no_date";
  const ready = addDays(saDay(finish), packDays), slack = daysBetween(ready, due.slice(0, 10));
  return slack < 0 ? "late" : slack <= bufferDays ? "at_risk" : "on_track";
}
// ---------------------------------------------------------------- orders: when a line is finished, and when it is late

/** Nothing more is owed on a line once what left is within the tolerance of what was ordered, or somebody closed it short. */
export function lineSettled(ordered: number, sent: number, tolerancePct: number, closedShort = false): boolean {
  return closedShort || (ordered > 0 && sent >= ordered * (1 - tolerancePct / 100) - 1e-6);
}

/**
 * The one rule for "late". Past the due date with something still to send is Late, whatever stage the line is at (packed and waiting counts).
 * Before the date it is the plan's prediction, and goods already packed are on track.
 */
export function lineRisk(l: { settled: boolean; packed: boolean; due: string | null | undefined; today: string; finish: Date | null | undefined }, packDays = 1, bufferDays = 1): PlanStatus {
  if (l.settled) return "on_track";
  if (l.due && l.due.slice(0, 10) < l.today) return "late";
  if (l.packed) return "on_track";
  return planStatus(l.finish, l.due, packDays, bufferDays);
}

export const STATUS_COLOUR: Record<PlanStatus, string> = { on_track: "#2f875c", at_risk: "#e0a100", late: "#cc0000", no_date: "#8a8a8a" };
export const STATUS_WORD: Record<PlanStatus, string> = { on_track: "On track", at_risk: "At risk", late: "Late", no_date: "No due date" };

// ---------------------------------------------------------------- production figures

/** Uptime: run minutes against planned minutes, as a percentage. Off-standard stops (management) come out of the planned minutes. */
export const uptimePct = (runMin: number, plannedMin: number, offStandardMin = 0): number => { const base = plannedMin - offStandardMin; return base > 0 ? r1((runMin / base) * 100) : 0; };
/** Metres packed or made beyond what the customer ordered. */
export const overproduction = (orderedM: number, madeM: number): { overM: number; overPct: number } => ({ overM: r1(Math.max(0, madeM - orderedM)), overPct: orderedM > 0 ? r1((Math.max(0, madeM - orderedM) / orderedM) * 100) : 0 });
/** Reject percentage of everything made (good plus rejected), both in kg. */
/** Running reject kg over the kg the machine made. Rejects come out of what was made, so they are already inside it. */
export const rejectPct = (rejectKg: number, madeKg: number): number => (madeKg > 0 ? r2((rejectKg / madeKg) * 100) : 0);
/** The rand cost of lost time: minutes times the factory minute rate. */
export const lostCost = (minutes: number, minuteRate: number): number => Math.round(minutes * minuteRate);
/** Factory minute rate: running costs excluding materials, divided by the machine minutes available at the target efficiency. */
export const minuteRate = (annualCost: number, machines: number, minPerMachineWeek: number, weeks: number, effPct: number): number => { const m = machines * minPerMachineWeek * weeks * (effPct / 100); return m > 0 ? annualCost / m : 0; };
/** Value of one efficiency point: 1% of the machine minutes, at the minute rate. */
export const pointValue = (machines: number, minPerMachineWeek: number, weeks: number, rate: number): number => machines * minPerMachineWeek * weeks * 0.01 * rate;

// ---------------------------------------------------------------- the minute rate
/** A machine as the rate sees it: whether it was ticked as one the yearly cost covers, and its planned minutes in an ordinary week. */
export type RateMachine = { code: string; dept: string; counted: boolean; weekMinutes: number };
export type Rate = { rate: number; machines: number; weekMinutes: number; yearlyCost: number; own: boolean };

/** Planned minutes in an ordinary week (no holidays). */
export const weekMinutes = (c: Cal): number => workingMinutesBetween(new Date("2026-01-05T00:00:00+02:00"), new Date("2026-01-12T00:00:00+02:00"), { ...c, special: undefined });

/**
 * The minute rate, worked out: yearly cost / (machine minutes of the machines ticked for it x weeks x efficiency).
 * A department with a yearly cost of its own gets a rate of its own, over its own ticked machines; the others share the factory rate.
 * A machine that is not ticked has no rate: its lost time is counted in minutes and not in rand.
 * The value of an efficiency point is 1% of each counted machine's minutes at its own rate; a week is the year over the weeks.
 */
export function minuteRates(i: { yearlyCost: number; weeks: number; effPct: number; ownCost?: Record<string, number | null | undefined>; machines: RateMachine[] }) {
  const counted = i.machines.filter((m) => m.counted);
  const own = (d: string) => { const v = Number(i.ownCost?.[d]); return v > 0 ? v : null; };
  const group = (ms: RateMachine[], cost: number, isOwn: boolean): Rate | null => {
    const week = ms.reduce((s, m) => s + m.weekMinutes, 0); const rate = minuteRate(cost, 1, week, i.weeks, i.effPct);
    return rate > 0 ? { rate, machines: ms.length, weekMinutes: week, yearlyCost: cost, own: isOwn } : null;
  };
  const shared = group(counted.filter((m) => own(m.dept) === null), i.yearlyCost, false);
  const byDept = new Map<string, Rate | null>();
  for (const d of new Set(counted.map((m) => m.dept))) { const c = own(d); byDept.set(d, c === null ? shared : group(counted.filter((m) => m.dept === d), c, true)); }
  const byMachine = new Map(counted.map((m) => [m.code, byDept.get(m.dept)?.rate ?? null]));
  const pointYear = counted.reduce((s, m) => s + m.weekMinutes * i.weeks * 0.01 * (byMachine.get(m.code) || 0), 0);
  return {
    shared, byDept, counted: counted.length, pointYear, pointWeek: i.weeks > 0 ? pointYear / i.weeks : 0,
    machine: (code: string): number | null => byMachine.get(code) ?? null,
    dept: (key: string): number | null => byDept.get(key)?.rate ?? null,
  };
}

// ---------------------------------------------------------------- stock

export type StockState = "below_min" | "ok" | "above_max" | "none";
export const stockState = (onHand: number, min?: number | null, max?: number | null): StockState => (min !== null && min !== undefined && min > 0 && onHand < min ? "below_min" : max !== null && max !== undefined && max > 0 && onHand > max ? "above_max" : (min || max) ? "ok" : "none");
/** Metres that can be made from the kg on hand, when the product uses `kgPer100m` of this material. */
export const metresFromKg = (kg: number, kgPer100m: number): number => (kgPer100m > 0 ? (kg / kgPer100m) * 100 : Infinity);
/** Beams needed to make `metres`, when one beam set gives `yieldM` metres. */
export const beamsNeeded = (metres: number, yieldM: number): number => (yieldM > 0 ? Math.ceil(metres / yieldM) : 1);

// ---------------------------------------------------------------- labels

/** Code 128 safe label text: prefix, a dash, the number padded with zeros: U-000123. */
export const labelText = (prefix: string, n: number, width = 6): string => prefix + "-" + String(n).padStart(width, "0");

// ---------------------------------------------------------------- order numbers and splits

/** The line suffix Antex uses on its orders: order, line, split: 1-1, 1-2, 2-1. */
export const lineSuffix = (lineNo: number, part = 1): string => lineNo + "-" + part;

/** Splits metres across parts as evenly as possible, in whole metres, the last part taking the remainder. */
export function splitMetres(metres: number, parts: number): number[] {
  const n = Math.max(1, Math.floor(parts)), base = Math.floor(metres / n), out = Array(n).fill(base);
  out[n - 1] += Math.round(metres - base * n);
  return out;
}

// ---------------------------------------------------------------- care: planned stops on the machine calendar and running hours

export type Span = { from: Date; to: Date };
/** Places `minutes` of work on a machine from `from`, skipping planned stops (service, shutdown): the work stops at a block and carries on after it. */
export function placeAroundBlocks(from: Date, minutes: number, c: Cal, blocks: Span[]): { start: Date; end: Date } {
  const bs = [...blocks].sort((a, b) => a.from.getTime() - b.from.getTime());
  let t = workStart(from, c);
  for (const b of bs) if (b.from <= t && t < b.to) t = workStart(b.to, c);
  const start = t; let left = Math.max(0, minutes);
  for (const b of bs) {
    if (b.to <= t) continue;
    if (b.from <= t) { t = workStart(b.to, c); continue; }
    const avail = workingMinutesBetween(t, b.from, c);
    if (avail >= left) break;
    left -= avail; t = workStart(b.to, c);
  }
  return { start, end: addWorkingMinutes(t, left, c) };
}

/** Hours a machine ran: the union of its run spans (two heads running at once count once), minus the time it was stopped, between `from` and `to`. */
export function runningHours(runs: Span[], stops: Span[], from: Date, to: Date): number {
  const clip = (s: Span[]) => s.map((x) => [Math.max(x.from.getTime(), from.getTime()), Math.min(x.to.getTime(), to.getTime())] as [number, number]).filter((x) => x[1] > x[0]).sort((a, b) => a[0] - b[0]);
  const merge = (s: [number, number][]) => { const out: [number, number][] = []; for (const x of s) { const l = out[out.length - 1]; if (l && x[0] <= l[1]) l[1] = Math.max(l[1], x[1]); else out.push([x[0], x[1]]); } return out; };
  const r = merge(clip(runs)), st = merge(clip(stops)); let ms = 0;
  for (const a of r) { let len = a[1] - a[0]; for (const b of st) len -= Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0])); ms += len; }
  return Math.round((ms / 3600000) * 100) / 100;
}

/** Service state: how much of the interval is used. due = at or past the interval, soon = within 10%. */
export function serviceState(used: number, every: number): "ok" | "soon" | "overdue" { return every > 0 && used >= every ? "overdue" : every > 0 && used >= every * 0.9 ? "soon" : "ok"; }

// ---------------------------------------------------------------- materials, purchasing and costing (WP4)
/** Days the stock will last at the recent daily use. null when nothing has been used lately (no figure is better than a made-up one). */
export const daysOfCover = (availableKg: number, kgPerDay: number): number | null => (kgPerDay > 0 ? r1(Math.max(0, availableKg) / kgPerDay) : null);

export type CostLine = { kgPer100m: number; pricePerKg: number | null };
/** What one metre costs: the yarn in its recipe (with the waste allowance) at today's prices, plus machine time at the minute rate. `missing` counts recipe lines with no price yet, so the total is only part of the truth. */
export function metreCost(lines: CostLine[], allowancePct: number, minutesPerMetre: number, rate: number): { yarn: number; machine: number; total: number; missing: number } {
  let yarn = 0, missing = 0;
  for (const l of lines) { if (l.pricePerKg === null || l.pricePerKg === undefined) { missing++; continue; } yarn += (l.kgPer100m / 100) * (1 + allowancePct / 100) * l.pricePerKg; }
  const machine = minutesPerMetre > 0 ? minutesPerMetre * rate : 0;
  const r4 = (n: number) => Math.round(n * 10000) / 10000;
  return { yarn: r4(yarn), machine: r4(machine), total: r4(yarn + machine), missing };
}
/** Margin as a percentage of what was charged. null when nothing was charged. */
export const marginPct = (revenue: number, cost: number): number | null => (revenue > 0 ? r1(((revenue - cost) / revenue) * 100) : null);

/** One delivery against a purchase order: late by how many days (never negative), and whether it was in full (98% or more of what was ordered). */
export function deliveryScore(expected: string | null | undefined, receivedDay: string, orderedKg: number, receivedKg: number): { daysLate: number; onTime: boolean; inFull: boolean } {
  const daysLate = expected ? Math.max(0, daysBetween(expected, receivedDay)) : 0;
  return { daysLate, onTime: daysLate === 0, inFull: orderedKg > 0 && receivedKg >= orderedKg * 0.98 };
}

// ---------------------------------------------------------------- targets
/** Every figure that has a target. higher = more is better. warn = where the amber band starts (null = no amber band). */
export const TARGET_KINDS = {
  uptime_pct: { label: "Uptime", unit: "%", higher: true, value: 85, warn: 75 },
  reject_pct: { label: "Rejects, percent of what was made", unit: "%", higher: false, value: null, warn: null },
  reject_kg_week: { label: "Rejects a week for each machine", unit: "kg", higher: false, value: 10, warn: null },
  setup_reject_kg: { label: "Set-up rejects for one job", unit: "kg", higher: false, value: null, warn: null },
  waste_pct: { label: "Yarn waste, percent of yarn issued", unit: "%", higher: false, value: 3, warn: null },
  changeover_min: { label: "Changeover, last good metre to first", unit: "min", higher: false, value: null, warn: null },
  first_pass_pct: { label: "First pass", unit: "%", higher: true, value: 90, warn: 75 },
  on_time_pct: { label: "On time and in full", unit: "%", higher: true, value: 90, warn: 75 },
  attendance_pct: { label: "Attendance", unit: "%", higher: true, value: 95, warn: 90 },
  load_pct: { label: "Machine load: amber from", unit: "%", higher: false, value: 85, warn: 100 },
  stop_min: { label: "A stop turns red after", unit: "min", higher: false, value: 10, warn: 30 },
} as const;
export type TargetKind = keyof typeof TARGET_KINDS;
export type TargetRow = { kind: string; scope: string; key: string; value: number | null; warn: number | null; from: string; est: boolean; basis?: string };
export type Target = { value: number; warn: number | null; est: boolean; from: string; scope: string };

/**
 * The target that applies: the closest match wins (machine, then group, then department, then factory), and of those the newest one that had started by `day`.
 * A row with no value means "no target of its own from then", so the next wider one applies.
 */
export function pickTarget(rows: TargetRow[], kind: string, at: { machine?: string; group?: string; dept?: string }, day: string): Target | null {
  for (const [scope, key] of [["machine", at.machine], ["group", at.group], ["dept", at.dept], ["factory", ""]] as const) {
    if (key === undefined || (scope !== "factory" && !key)) continue;
    let best: TargetRow | null = null;
    for (const r of rows) if (r.kind === kind && r.scope === scope && r.key === key && r.from <= day && (!best || r.from > best.from)) best = r;
    if (best && best.value !== null) return { value: best.value, warn: best.warn, est: best.est, from: best.from, scope };
  }
  return null;
}

/** good, warn or bad against a target; null when there is nothing to say (no figure or no target). */
export function judge(x: number | null | undefined, t: { value: number; warn: number | null } | null | undefined, higher: boolean): "good" | "warn" | "bad" | null {
  if (x === null || x === undefined || !t) return null;
  if (higher ? x >= t.value : x <= t.value) return "good";
  return t.warn !== null && (higher ? x >= t.warn : x <= t.warn) ? "warn" : "bad";
}


/** What was really done: the middle week, and what the best quarter of weeks reached or bettered. Weeks with no figure are left out. */
export function weekStats(values: (number | null)[], higher: boolean): { n: number; middle: number | null; best: number | null } {
  const v = values.filter((x): x is number => x !== null).sort((a, b) => (higher ? b - a : a - b)); // best first
  if (!v.length) return { n: 0, middle: null, best: null };
  const middle = v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
  return { n: v.length, middle: r2(middle), best: v[Math.ceil(v.length / 4) - 1] };
}

export type YarnParts = { issuedKg: number; returnedKg: number; goodKg: number; rejectKg: number; wasteKg: number };
export type YarnBalance = YarnParts & { netKg: number; unexplainedKg: number; lossKg: number; pct: number | null; moreOut: boolean };
/**
 * issued - returned = good product packed + rejects weighed + waste weighed + not explained. Waste % is the yarn that did not become good product, out of net issued.
 * More product than yarn by over 2% cannot be right, so it gives no percent; within 2% it is scale rounding and counts as nothing unexplained. Never negative.
 */
export function yarnBalance(p: YarnParts): YarnBalance {
  const netKg = p.issuedKg - p.returnedKg;
  let unexplainedKg = netKg - p.goodKg - p.rejectKg - p.wasteKg;
  const moreOut = netKg > 0 && unexplainedKg < -0.02 * netKg;
  if (unexplainedKg < 0 && !moreOut) unexplainedKg = 0;
  const lossKg = p.rejectKg + p.wasteKg + Math.max(0, unexplainedKg);
  return { issuedKg: r2(p.issuedKg), returnedKg: r2(p.returnedKg), goodKg: r2(p.goodKg), rejectKg: r2(p.rejectKg), wasteKg: r2(p.wasteKg), netKg: r2(netKg), unexplainedKg: r2(unexplainedKg), lossKg: r2(lossKg), pct: netKg > 0 && !moreOut ? Math.round((lossKg / netKg) * 1000) / 10 : null, moreOut };
}
/** Several balances as one. A job that cannot be right (more out than in) is left out, so it does not cancel another job's loss. */
export function sumBalances(list: YarnBalance[]): YarnBalance {
  const z: YarnParts = { issuedKg: 0, returnedKg: 0, goodKg: 0, rejectKg: 0, wasteKg: 0 };
  let un = 0;
  for (const b of list) if (!b.moreOut && b.netKg > 0) { z.issuedKg += b.issuedKg; z.returnedKg += b.returnedKg; z.goodKg += b.goodKg; z.rejectKg += b.rejectKg; z.wasteKg += b.wasteKg; un += b.unexplainedKg; }
  const netKg = z.issuedKg - z.returnedKg, lossKg = z.rejectKg + z.wasteKg + un;
  return { issuedKg: r2(z.issuedKg), returnedKg: r2(z.returnedKg), goodKg: r2(z.goodKg), rejectKg: r2(z.rejectKg), wasteKg: r2(z.wasteKg), netKg: r2(netKg), unexplainedKg: r2(un), lossKg: r2(lossKg), pct: netKg > 0 ? Math.round((lossKg / netKg) * 1000) / 10 : null, moreOut: false };
}

/** How big a change it is from one product to the next: the same product again is a restart, not a changeover. */
export type ChangeSize = "restart" | "small" | "medium" | "big";
export type ChangeSide = { code: string; family?: string | null; widthMm?: number | null };
export function changeoverSize(from: ChangeSide, to: ChangeSide): ChangeSize {
  if (from.code === to.code) return "restart";
  const same = !!from.family && from.family === to.family;
  if (!same) return "big";
  return from.widthMm != null && Number(from.widthMm) === Number(to.widthMm) ? "small" : "medium";
}

/**
 * A changeover in working minutes: waiting (the clock start to somebody starting the set-up) and setting up (to the first good metre).
 * Nights and closed days are left out by the calendar, and a breakdown is taken out of whichever part it fell in. With no set-up
 * start on record the two parts cannot be told apart, so they are null and only the total is given.
 */
export function changeoverSplit(i: { from: Date; setupAt: Date | null; firstGoodAt: Date; breakdowns?: Span[] }, c: Cal): { waitingMin: number | null; setupMin: number | null; totalMin: number } {
  const end = i.firstGoodAt, start = i.from < end ? i.from : end;
  const merged: Span[] = [];
  for (const b of [...(i.breakdowns || [])].filter((x) => x.to > x.from).sort((a, b) => a.from.getTime() - b.from.getTime())) {
    const last = merged[merged.length - 1];
    if (last && b.from <= last.to) { if (b.to > last.to) last.to = b.to; } else merged.push({ from: b.from, to: b.to });
  }
  const part = (a: Date, z: Date) => {
    let m = workingMinutesBetween(a, z, c);
    for (const b of merged) { const s = b.from > a ? b.from : a, e = b.to < z ? b.to : z; if (e > s) m -= workingMinutesBetween(s, e, c); }
    return Math.max(0, Math.round(m * 10) / 10);
  };
  if (!i.setupAt) return { waitingMin: null, setupMin: null, totalMin: part(start, end) };
  const mid = i.setupAt < start ? start : i.setupAt > end ? end : i.setupAt;
  const waitingMin = part(start, mid), setupMin = part(mid, end);
  return { waitingMin, setupMin, totalMin: Math.round((waitingMin + setupMin) * 10) / 10 };
}

/** Running half as long again as the target: that is when the tablet asks why. */
export const changeoverLate = (minutes: number, target: number | null | undefined): boolean => !!target && target > 0 && minutes > target * 1.5;

/** What to plan for a changeover: the middle of the last ten of that size once there are three, else the usual figure. `history` is newest first. */
export function plannedChangeover(history: number[], usual: number): { minutes: number; n: number; from: "history" | "usual" } {
  const last = history.slice(0, 10), mid = last.length >= 3 ? median(last) : null;
  return mid === null ? { minutes: usual, n: last.length, from: "usual" } : { minutes: Math.round(mid), n: last.length, from: "history" };
}

/** How much the app knows: facts known over facts needed, as a whole percent. Nothing to check is "cannot say", not 100. */
export function readinessPct(facts: { have: number; of: number }[]): number | null {
  const of = facts.reduce((s, f) => s + f.of, 0);
  return of > 0 ? Math.floor((100 * facts.reduce((s, f) => s + Math.min(f.have, f.of), 0)) / of) : null;
}

/** Grams a metre learnt from packs that were weighed (newest first). Three that agree within 3% are good enough to accept in one tap. */
export function learnedGpm(packs: number[]): { gpm: number; packs: number; agree: boolean } | null {
  const last = packs.filter((x) => x > 0).slice(0, 5); const mid = median(last);
  if (mid === null) return null;
  const three = last.slice(0, 3), m3 = median(three)!;
  return { gpm: Math.round(mid * 100) / 100, packs: last.length, agree: three.length === 3 && three.every((x) => Math.abs(x - m3) <= m3 * 0.03) };
}

// ---------------------------------------------------------------- numbers and lists pasted from Excel
/**
 * A number as people and Excel write it: "R 1 234,50", "1,234.50", "64,5", "(12.00)".
 * Gives the number, null when there is nothing there, or a sentence when it cannot be read without guessing.
 * `whole` is for counts, where "1,200" can only mean 1200.
 */
export function readNumber(raw: unknown, o: { whole?: boolean } = {}): number | string | null {
  const said = String(raw ?? "").trim();
  if (!said) return null;
  const no = `"${said}" is not ${o.whole ? "a whole number" : "a number"}.`;
  const done = (n: number) => (Number.isFinite(n) && (!o.whole || Number.isInteger(n)) ? n : no);
  if (typeof raw === "number" || /^-?\d+(\.\d+)?e[+-]?\d+$/i.test(said)) return done(Number(said)); // Excel writes very small numbers with an e
  let s = said.replace(/[\u00a0\u202f\u2009]/g, " "), sign = 1;
  const minus = () => { if (/^[-\u2212]/.test(s)) { sign = -sign; s = s.slice(1).trim(); } };
  if (/^\(.*\)$/.test(s)) { sign = -1; s = s.slice(1, -1).trim(); }
  if (/-$/.test(s)) { sign = -sign; s = s.slice(0, -1).trim(); }
  minus();
  s = s.replace(/^(ZAR|USD|EUR|GBP|US\$|R|\$|€|£)\s*/i, "").replace(/\s*(ZAR|USD|EUR|GBP|R|€)$/i, "").replace(/^\+/, "");
  minus();
  const spaced = s.includes(" ");
  if (spaced && !/^\d{1,3}( \d{3})+([.,]\d*)?$/.test(s)) return no;
  s = s.replace(/ /g, "");
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return no;
  const grouped = (t: string, mark: string) => new RegExp("^\\d{1,3}(\\" + mark + "\\d{3})+$").test(t);
  const marks = s.replace(/\d/g, "");
  if (!marks) return done(sign * Number(s));
  const last = marks[marks.length - 1], at = s.lastIndexOf(last), int = s.slice(0, at), dec = s.slice(at + 1);
  if (marks.length > 1 && marks.split(last).length === 2) { // both kinds: the last one is the decimal mark, the other separates thousands
    const other = marks[0];
    return grouped(int, other) ? done(sign * Number(int.split(other).join("") + "." + dec)) : no;
  }
  if (marks.length > 1) return grouped(s, last) ? done(sign * Number(s.split(last).join(""))) : no;
  if (last === "," && !spaced && dec.length === 3 && /^[1-9]\d{0,2}$/.test(int)) {
    if (o.whole) return done(sign * Number(int + dec));
    return `"${said}" can be read as ${int}${dec} or as ${int}.${dec}. Write it as ${int}${dec}, or with a point as ${int}.${dec}.`;
  }
  return done(sign * Number((int || "0") + "." + (dec || "0")));
}

/** Column headings people use, and the fact each one means. */
export const PASTE_HEADS: Record<string, string> = {
  code: "code", productcode: "code", product: "code", stockcode: "code", item: "code",
  gramsametre: "pieceWeightGpm", gm: "pieceWeightGpm", gpm: "pieceWeightGpm", weight: "pieceWeightGpm", pieceweight: "pieceWeightGpm", pieceweightgpm: "pieceWeightGpm",
  speed: "runRateMpm", mmin: "runRateMpm", metresaminute: "runRateMpm", runratempm: "runRateMpm",
  tapes: "tapesAcross", tapesacross: "tapesAcross",
  price: "pricePerM", pricepermetre: "pricePerM", sellingprice: "pricePerM", priceperm: "pricePerM",
  packaging: "packaging", boxqty: "boxQty", metresperspool: "boxQty", defaultmetres: "boxQty",
  piecelength: "pieceLenCm", piecelengthcm: "pieceLenCm", piecelencm: "pieceLenCm",
  width: "widthMm", widthmm: "widthMm", minstock: "minStockM", minstockm: "minStockM", maxstock: "maxStockM", maxstockm: "maxStockM",
  dept: "dept", department: "dept", route: "route", soldby: "unit", unit: "unit",
  madefrom: "madeFrom", cord: "madeFrom", cordcode: "madeFrom",
  material: "material", yarn: "material", materialcode: "material", kgper100m: "kgPer100m", priceperkg: "pricePerKg", rkg: "pricePerKg", rakg: "pricePerKg",
};
const headKey = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Splits a line of a pasted block: tabs (straight from Excel), else semicolons, else commas, as the first line shows. */
function splitterFor(firstLine: string): (l: string) => string[] {
  const d = firstLine.includes("\t") ? "\t" : firstLine.includes(";") ? ";" : ",";
  return (l: string) => {
    const out: string[] = []; let cur = "", quoted = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (quoted) { if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') quoted = false; else cur += c; }
      else if (c === '"' && !cur.trim()) { quoted = true; cur = ""; }
      else if (c === d) { out.push(cur.trim()); cur = ""; } else cur += c;
    }
    out.push(cur.trim()); return out;
  };
}

/** A pasted block: tabs (straight from Excel), else semicolons, else commas. The first line names the columns. */
export function readPaste(text: string): { rows: { line: number; cells: Record<string, string> }[]; heads: string[]; ignored: string[]; problem?: string } {
  const none = (problem: string) => ({ rows: [], heads: [], ignored: [], problem });
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const first = lines.findIndex((l) => l.trim()); if (first < 0) return none("Paste the list first.");
  const split = splitterFor(lines[first]);
  const head = split(lines[first]); const keys = head.map((h) => PASTE_HEADS[headKey(h)] || "");
  const heads = keys.filter(Boolean);
  if (!keys.includes("code") && !keys.includes("material")) return none("The first line must name the columns, starting with code (or material, for yarn prices).");
  if (heads.filter((k) => k !== "code" && k !== "material").length === 0) return none("Add a column with something to change, for example grams a metre or speed.");
  const rows = lines.slice(first + 1).map((l, i) => ({ l, line: first + i + 2 })).filter((r) => r.l.trim()).map(({ l, line }) => {
    const c = split(l); const cells: Record<string, string> = {};
    keys.forEach((k, i) => { if (k && c[i]) cells[k] = c[i]; });
    return { line, cells };
  });
  return { rows, heads, ignored: head.filter((h, i) => h && !keys[i] && !/^(name|description)$/i.test(h)) };
}

// ---------------------------------------------------------------- products sold by the piece
// Quantities are typed in pieces and kept as metres of cord, so every sum stays in one measure.

/** The length in a code or name such as "BCTRO16008 - 140CM", in centimetres; null when there is none or it cannot be a cut length. */
export function pieceLenFromText(text: string): number | null {
  const m = /(?<![\d.])(\d{2,3}(?:\.\d)?)\s*cm\b/i.exec(text); const n = m ? Number(m[1]) : 0;
  return n >= 10 && n <= 500 ? n : null;
}
export const metresOfPieces = (pieces: number, lenCm: number): number => Math.round(pieces * lenCm) / 100;
export const piecesOf = (metres: number, lenCm: number): number => Math.round((metres * 100) / lenCm);


// ---------------------------------------------------------------- made from another product (laces cut from braided cord)

/** A code such as "BCTFL32010PEACH - 145CM" is a length of the cord "BCTFL32010PEACH". The cord code to suggest, or "" when the code carries no length. */
export function cordCodeFromLace(code: string): string {
  const m = /^(.*?)[\s-]*\d{2,3}\s?cm\s*$/i.exec(code);
  return m ? m[1].trim() : "";
}
/** Metres of cord for a quantity of the finished product (both in metres). One metre of cord a metre unless the product says otherwise. */
export const cordMetres = (productMetres: number, perM: number): number => Math.round(productMetres * (perM > 0 ? perM : 1) * 10) / 10;
/** Is the cord holding the order back? Past the day it was needed, or planned to finish after it. Dates are YYYY-MM-DD. */
export function cordLate(c: { done: boolean; due: string | null | undefined; end: string | null | undefined; today: string }): boolean {
  if (c.done || !c.due) return false;
  return c.today > c.due || (!!c.end && c.end > c.due);
}

// ---------------------------------------------------------------- matching a list from Sage to ours

/** A customer or item list from Sage: a code and a name on each line. A heading row is used when there is one, else the first column is the code. */
export function readSageList(text: string): { rows: { line: number; code: string; name: string }[]; problem?: string } {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const first = lines.findIndex((l) => l.trim()); if (first < 0) return { rows: [], problem: "Paste the list first." };
  const split = splitterFor(lines[first]); const head = split(lines[first]).map((h) => h.toLowerCase().replace(/[^a-z]/g, ""));
  if (head.length < 2) return { rows: [], problem: "Each line needs a code and a name." };
  let code = head.findIndex((h) => /code|^account$|^accountno|number$/.test(h));
  let name = head.findIndex((h, i) => i !== code && /name|description/.test(h));
  const headed = code >= 0 && name >= 0;
  if (!headed) { if (head.some((h) => /code|name|description/.test(h))) return { rows: [], problem: "The heading row needs both a code column and a name column." }; code = 0; name = 1; }
  const rows = lines.slice(headed ? first + 1 : first).map((l, i) => ({ l, line: (headed ? first + 2 : first + 1) + i })).filter((r) => r.l.trim())
    .map(({ l, line }) => { const c = split(l); return { line, code: (c[code] || "").trim(), name: (c[name] || "").trim() }; }).filter((r) => r.code);
  return rows.length ? { rows } : { rows, problem: "No lines with a code were found." };
}

/** A name with the legal endings and punctuation taken off, so "Acme (Pty) Ltd." and "ACME" read the same. */
export const nameKey = (s: string): string => s.toUpperCase().replace(/&/g, " AND ").replace(/\bT\s*\/\s*A\b/g, " ").replace(/[^A-Z0-9]+/g, " ")
  .split(" ").filter((w) => w && !["PTY", "LTD", "LIMITED", "PROPRIETARY", "CC", "INC", "THE"].includes(w)).join(" ");

const pairsOf = (s: string) => { const t = s.replace(/ /g, ""), m = new Map<string, number>(); for (let i = 0; i < t.length - 1; i++) { const p = t.slice(i, i + 2); m.set(p, (m.get(p) || 0) + 1); } return m; };
/** How alike two names are, 0 to 1: shared pairs of letters, or one name being the other with words added. */
export function nameScore(a: string, b: string): number {
  const x = nameKey(a), y = nameKey(b); if (!x || !y) return 0;
  if (x.replace(/ /g, "") === y.replace(/ /g, "")) return 1;
  const p = pairsOf(x), q = pairsOf(y); let same = 0, n = 0, m = 0;
  for (const [k, v] of p) { n += v; same += Math.min(v, q.get(k) || 0); }
  for (const v of q.values()) m += v;
  const dice = n + m ? (2 * same) / (n + m) : 0;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  const inside = short.length >= 5 && (" " + long + " ").includes(" " + short + " ") ? 0.85 : 0;
  return Math.min(0.99, Math.max(dice, inside));
}

export type SageMatch = { key: string; sageCode: string; sageName: string; how: "code" | "exact" | "close"; score: number };
/**
 * Suggest which Sage code belongs to which of ours. Each side is used once, best matches first. `fuzzy` also offers names that are only alike;
 * a person has to accept those. Nothing is saved here.
 */
export function matchSage(ours: { key: string; name: string; code?: string }[], theirs: { code: string; name: string }[], fuzzy = true): SageMatch[] {
  const flat = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const byCode = new Map<string, number>(), byName = new Map<string, number[]>();
  // the same code first; a code that differs only by a space or a dash counts only when nothing else looks like it, on either side
  const exactCode = new Map(theirs.map((t, i) => [t.code.toUpperCase(), i] as const));
  const seen = (list: string[]) => list.reduce((m, f) => m.set(f, (m.get(f) || 0) + 1), new Map<string, number>());
  const ourFlat = seen(ours.flatMap((o) => (o.code ? [flat(o.code)] : []))), theirFlat = seen(theirs.map((t) => flat(t.code)));
  theirs.forEach((t, i) => { if (theirFlat.get(flat(t.code)) === 1) byCode.set(flat(t.code), i); const k = nameKey(t.name).replace(/ /g, ""); if (k) byName.set(k, [...(byName.get(k) || []), i]); });
  const taken = new Set<number>(), done = new Map<string, SageMatch>();
  const take = (o: { key: string }, i: number, how: SageMatch["how"], score: number) => { taken.add(i); done.set(o.key, { key: o.key, sageCode: theirs[i].code, sageName: theirs[i].name, how, score: Math.round(score * 100) / 100 }); };
  for (const o of ours) { const i = o.code ? exactCode.get(o.code.toUpperCase()) : undefined; if (i !== undefined && !taken.has(i)) take(o, i, "code", 1); }
  for (const o of ours) { if (done.has(o.key) || !o.code || ourFlat.get(flat(o.code)) !== 1) continue; const i = byCode.get(flat(o.code)); if (i !== undefined && !taken.has(i)) take(o, i, "code", 1); }
  for (const o of ours) { if (done.has(o.key)) continue; const i = (byName.get(nameKey(o.name).replace(/ /g, "")) || []).find((j) => !taken.has(j)); if (i !== undefined) take(o, i, "exact", 1); }
  if (fuzzy) {
    const pairs: { o: { key: string; name: string }; i: number; s: number }[] = [];
    for (const o of ours) if (!done.has(o.key)) theirs.forEach((t, i) => { if (!taken.has(i)) { const s = nameScore(o.name, t.name); if (s >= 0.72) pairs.push({ o, i, s }); } });
    for (const p of pairs.sort((a, b) => b.s - a.s)) if (!done.has(p.o.key) && !taken.has(p.i)) take(p.o, p.i, "close", p.s);
  }
  return ours.flatMap((o) => (done.has(o.key) ? [done.get(o.key)!] : []));
}

/** One open order as the lists and dashboards see it. */
export type SummaryOrder = {
  id: number; no: string; customer: string; due: string | null; stage: string; risk: string; lateStep: string | null;
  orderedM: number; producedM: number; packedM: number; depts: string[]; steps: { key: string; state: string; late: boolean }[];
  stockOrder?: boolean;
};
type Count = { n: number; m: number };
const mondayAfter = (day: string, weeks: number): string => { const d = new Date(day + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + weeks * 7); return d.toISOString().slice(0, 10); };

/**
 * Every figure the Orders tiles, Home and the dashboards show about open orders, so that they cannot disagree and the orders themselves
 * need not be sent to the screen to be counted. today is the South African day.
 */
export function orderSummary(all: SummaryOrder[], today: string) {
  const open = all.filter((o) => o.stage !== "dispatched" && o.stage !== "cancelled");
  const late = open.filter((o) => o.risk === "late").sort((a, b) => String(a.due || "9999").localeCompare(String(b.due || "9999")));
  const atRisk = open.filter((o) => o.risk === "at_risk");
  const nextMonday = mondayAfter(today, 1), after = mondayAfter(today, 2);
  const inWeek = (from: string, to: string) => open.filter((o) => !!o.due && o.due >= from && o.due < to);
  const thisWeek = inWeek(today, nextMonday), nextWeek = inWeek(nextMonday, after);
  const metres = (list: SummaryOrder[]) => Math.round(list.reduce((s, o) => s + o.orderedM, 0) * 10) / 10;
  const count = (list: SummaryOrder[]): Count => ({ n: list.length, m: metres(list) });
  const stages: Record<string, Count> = {};
  for (const o of open) { const c = (stages[o.stage] ||= { n: 0, m: 0 }); c.n++; c.m = Math.round((c.m + o.orderedM) * 10) / 10; }
  const byCustomer = new Map<string, number>();
  for (const o of open) byCustomer.set(o.customer, (byCustomer.get(o.customer) || 0) + Math.max(0, o.orderedM - o.packedM));
  const depts: Record<string, { open: number; late: number; atRisk: number }> = {};
  for (const o of open) for (const d of o.depts) { const c = (depts[d] ||= { open: 0, late: 0, atRisk: 0 }); c.open++; if (o.risk === "late") c.late++; if (o.risk === "at_risk") c.atRisk++; }
  // an order is at a step when that step is running, or is the next one waiting after the finished ones
  const steps: Record<string, { at: number; running: number; late: number }> = {};
  for (const o of open) {
    const mine = o.steps.filter((x) => x.state !== "na" && x.key !== "setup"); const next = mine.find((x) => x.state !== "done"); // set-up is a sign-off, not a place an order waits
    for (const x of mine) if (x.state === "running" || (x === next && x.state === "waiting")) { const c = (steps[x.key] ||= { at: 0, running: 0, late: 0 }); c.at++; if (x.state === "running") c.running++; if (x.late) c.late++; }
  }
  const noDue = open.filter((o) => !o.due && !o.stockOrder); // made to stock: there is no customer date to miss
  const brief = (o: SummaryOrder) => ({ id: o.id, no: o.no, customer: o.customer, due: o.due, lateStep: o.lateStep, producedM: o.producedM, orderedM: o.orderedM });
  return {
    open: open.length, openM: metres(open), unplanned: open.filter((o) => o.stage === "waiting").length, late: late.length, atRisk: atRisk.length,
    noDue: { n: noDue.length, first: noDue[0]?.no ?? null },
    thisWeek: { ...count(thisWeek), notOnTrack: thisWeek.filter((o) => o.risk !== "on_track").length }, nextWeek: count(nextWeek),
    stages, customers: [...byCustomer].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([customer, m]) => ({ customer, m: Math.round(m * 10) / 10 })),
    lateList: late.slice(0, 10).map(brief), riskList: atRisk.slice(0, 4).map(brief), depts, steps,
  };
}
export type OrderSummary = ReturnType<typeof orderSummary>;
export type OrdersFigures = OrderSummary & { created7: { n: number; m: number } }; // what GET /api/ax/orders/summary sends

/** The order of the machines on the tablet: the person's own first, then the ones with something going on, then the idle ones.
 *  Within each group the server's order stays, so a machine does not jump about while its state changes. */
export function tabletOrder<T extends { code: string; state: string }>(tiles: T[], mine: Iterable<string>): T[] {
  const own = new Set(mine);
  const group = (t: T) => (own.has(t.code) ? 0 : t.state === "idle" ? 2 : 1);
  return [...tiles].sort((a, b) => group(a) - group(b));
}

/** A printed sign-in badge: "AXB" and 12 hex characters. It can arrive alone, or inside the web address a camera or scanner reads. */
export const badgeFrom = (typed: string): string => (/AXB[0-9A-F]{12}(?![0-9A-F])/.exec(String(typed || "").toUpperCase()) || [""])[0];

/** Why a job is late, in one line, and where to go to fix it. The first thing that would stop it wins. */
export type LateFacts = { status: string; machine: string; down: string | null; stop: string | null; held: boolean; shortOf: string | null; start: Date | null; end: Date | null; due: string | null; now: Date };
export type LateWhy = { why: string; fix: "plan" | "care" | "machine" | "materials" | "quality" | "job" };
export function lateWhy(f: LateFacts): LateWhy {
  if (f.held) return { why: "On a quality hold", fix: "quality" };
  if (f.status === "queued") return { why: f.shortOf ? "Not on a machine yet, and short of " + f.shortOf : "Not on a machine yet", fix: "plan" };
  if (f.status === "draft") return { why: "Only drafted: the plan is not approved yet", fix: "plan" };
  if (f.down !== null) return { why: f.machine + " is down" + (f.down ? ": " + f.down : ""), fix: "care" };
  if (f.stop !== null) return { why: f.machine + " is stopped" + (f.stop ? ": " + f.stop : ""), fix: "machine" };
  if (f.shortOf) return { why: "Short of " + f.shortOf, fix: "materials" };
  if (f.status !== "running" && f.start && f.start < f.now) return { why: "Should have started by now on " + f.machine, fix: "job" };
  if (f.status !== "running") return { why: "Waiting behind other work on " + f.machine, fix: "machine" };
  return { why: f.end && f.due && saDay(f.end) > f.due ? "Running, but finishes after the due date" : "Past its due date", fix: "job" };
}

/** The last whole week (Monday to Sunday) before today, then the ones before it, newest first. today is the South African day. */
export function wholeWeeks(today: string, n: number): { from: string; to: string }[] {
  const d = new Date(today + "T00:00:00Z"); const monday = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86400000);
  const day = (back: number) => new Date(monday.getTime() - back * 86400000).toISOString().slice(0, 10);
  return Array.from({ length: n }, (_, i) => ({ from: day(7 * (i + 1)), to: day(7 * i + 1) }));
}

/** Of the orders due in a period, how many were sent in full on or before their date. Not sent at all counts as not on time. */
export function onTimeShare(orders: { due: string; sentOn: string | null }[]): { due: number; onTime: number; pct: number | null } {
  const onTime = orders.filter((o) => o.sentOn !== null && o.sentOn <= o.due).length;
  return { due: orders.length, onTime, pct: orders.length ? Math.round((onTime / orders.length) * 100) : null };
}

/** A customer's order number as people read it: "PO 123" for 123, but an entry already written "PO123" is not given a second PO. */
export const poText = (po: string): string => (/^p\.?\s?o\.?[\s.:#_-]*\d/i.test(po.trim()) ? po.trim() : "PO " + po.trim());

/**
 * What one machine would have made in a period running every planned minute ("metres at 100%", our reading): planned minutes x metres a minute on one head x its heads.
 * The speed is that of what it ran, weighted by how long each thing ran. Null when nothing says what speed it runs at.
 */
export function machineCapacityM(plannedMin: number, heads: number, ran: { metresPerMin: number; weight: number }[]): number | null {
  const used = ran.filter((r) => r.metresPerMin > 0), total = used.reduce((s, r) => s + Math.max(0, r.weight), 0);
  if (!used.length) return null;
  const speed = total > 0 ? used.reduce((s, r) => s + r.metresPerMin * Math.max(0, r.weight), 0) / total : used[0].metresPerMin;
  return Math.round(Math.max(0, plannedMin) * speed * Math.max(1, heads));
}

/** Packed metres as a percent of capacity, or null ("cannot say") when the machines with a known speed cover under 60% of the planned minutes. */
export function shareOfCapacity(packedM: number, capacityM: number, coveredMin: number, plannedMin: number): number | null {
  if (!(capacityM > 0) || !(plannedMin > 0) || coveredMin / plannedMin < 0.6) return null;
  return Math.round((packedM / capacityM) * 1000) / 10;
}

/** The metres at which to stop an order line for a customer who takes at most so many percent over. Null when they have no rule. */
export const overStopM = (orderedM: number, overPct: number | null | undefined): number | null => (overPct === null || overPct === undefined || !(orderedM > 0) || overPct < 0 ? null : Math.round(orderedM * (1 + overPct / 100)));

/**
 * A machine's counter against the scale: the middle of (counter metres / weighed metres) over its jobs, as a percent over (+) or under (-).
 * A job weighed at under 70% of its counter is taken as not yet packed. Null with fewer than three jobs, because one odd job says nothing.
 */
export function counterDriftPct(jobs: { counterM: number; weighedM: number }[]): number | null {
  const r = jobs.filter((j) => j.counterM > 0 && j.weighedM >= 0.7 * j.counterM && j.weighedM > 0).map((j) => j.counterM / j.weighedM);
  return r.length < 3 ? null : Math.round((median(r)! - 1) * 1000) / 10;
}

/**
 * Changeover minutes saved by running each neighbouring pair of a machine's queue the other way round. `before` is what is on the machine now
 * ("" when nothing). Entry i is for swapping products i and i + 1; a negative figure means the swap would cost time.
 */
export function swapSavings(before: string, products: string[], minutes: (from: string, to: string) => number): number[] {
  const total = (list: string[]) => list.reduce((sum, p, i) => { const prev = i ? list[i - 1] : before; return sum + (prev && prev !== p ? minutes(prev, p) : 0); }, 0);
  const now = total(products);
  return products.slice(0, -1).map((_, i) => { const l = [...products]; [l[i], l[i + 1]] = [l[i + 1], l[i]]; return Math.round(now - total(l)); });
}

/** A change to the order of work is only suggested when no job gets later than it may be: it may move as long as it still leaves by its date, or leaves no later than before. */
export const noneLater = (jobs: { before: string; after: string; due: string | null }[]): boolean => jobs.every((j) => j.after <= j.before || !j.due || j.after <= j.due);
