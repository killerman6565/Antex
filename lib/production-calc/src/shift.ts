// The shift calendar. One place that says, for any day and any line, whether the factory works, which hourly slots there are, how long
// each one is, and where the breaks fall. Every screen and every calculation reads it through shiftFor(), so the Board, the targets, the
// hourly sheet and the efficiency all use the same minutes.
//
// Slot ids (s1 to s24) are part of the key of the stored hourly scores and never change. A pattern lists the slots it uses: a short
// Friday simply has fewer of them, a two-shift day has sixteen. A slot whose end is earlier than its start runs past midnight (22:00 to
// 06:00 is a night shift); the day it belongs to is the day it started.
//
// Who works when: the week gives a pattern to each weekday (weekends too). A rotation (a cycle of days, such as four on and four off, or
// two on and two off) can replace the week for the whole factory or for one line. One-off days and holidays beat both.

export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
export const WEEKDAYS: Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

export type Slot = { id: string; label: string; start: string; end: string; minutes: number; /** optional name of the shift the slot belongs to, such as Day or Night */ shift?: string };
export type Break = { label: string; start: string; end: string };
export type Pattern = { id: string; name: string; slots: Slot[]; breaks: Break[] };
/** A rotation: days[i] is the pattern id for the i-th day of the cycle ("" is a day off). The first entry falls on `anchor`, then it repeats. */
export type Cycle = { name?: string; anchor: string; days: string[] };
export type LineOverride = { week?: Partial<Record<Weekday, string>>; cycle?: Cycle | null; dayOverrides?: Record<string, string> };

export type ShiftConfig = {
  patterns: Pattern[];
  /** pattern id for each weekday; an empty string means the factory does not work that day */
  week: Record<Weekday, string>;
  /** a rotation for the whole factory; when set it replaces `week` */
  cycle?: Cycle | null;
  /** yyyy-mm-dd days the factory is closed */
  holidays: string[];
  /** yyyy-mm-dd to pattern id (an empty string closes that day). Beats the week and holidays. */
  dayOverrides: Record<string, string>;
  lineOverrides: Record<string, LineOverride>;
};

export type ResolvedShift = {
  day: string;
  lineId: string;
  working: boolean;
  /** why the day is not working, or where the pattern came from */
  reason: "pattern" | "weekend" | "holiday" | "closed" | "override";
  pattern: Pattern | null;
  slots: Slot[];
  breaks: Break[];
  /** minutes people are at work, net of breaks: the sum of the slot minutes */
  shiftMinutes: number;
  /** minute of the day (0 is midnight) the first slot starts, and the last one ends; more than 1440 when the shift runs past midnight */
  startMinute: number;
  endMinute: number;
};

const TIME = /^([01]?\d|2[0-3]):([0-5]\d)$/;
export const isTime = (s: unknown): s is string => typeof s === "string" && TIME.test(s);
export const isDayString = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

export function toMinutes(t: string): number {
  const m = TIME.exec(t);
  if (!m) return NaN;
  return Number(m[1]) * 60 + Number(m[2]);
}
export function fromMinutes(n: number): string {
  const h = Math.floor(n / 60) % 24;
  const m = Math.round(n % 60);
  return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");
}

/** Minutes of a slot that people work: its length less any break that falls inside it. An end earlier than the start means after midnight. */
export function netSlotMinutes(start: string, end: string, breaks: Break[]): number {
  const s = toMinutes(start);
  let e = toMinutes(end);
  if (!Number.isFinite(s) || !Number.isFinite(e) || e === s) return 0;
  if (e < s) e += 1440;
  let n = e - s;
  for (const b of breaks) {
    const bs = toMinutes(b.start);
    let be = toMinutes(b.end);
    if (!Number.isFinite(bs) || !Number.isFinite(be) || be === bs) continue;
    if (be < bs) be += 1440;
    for (const off of [-1440, 0, 1440]) n -= Math.max(0, Math.min(e, be + off) - Math.max(s, bs + off));
  }
  return Math.max(0, n);
}

/** Where each slot sits on a line of minutes that starts at midnight of the day the pattern belongs to (so a night shift runs past 1440). */
export function slotSpans(slots: { id: string; start: string; end: string }[]): { id: string; start: number; end: number }[] {
  const out: { id: string; start: number; end: number }[] = [];
  let prevEnd = -1;
  for (const s of slots) {
    const a0 = toMinutes(s.start), b0 = toMinutes(s.end);
    if (!Number.isFinite(a0) || !Number.isFinite(b0)) { out.push({ id: s.id, start: NaN, end: NaN }); continue; }
    let a = a0;
    if (prevEnd >= 0) while (a < prevEnd) a += 1440;
    let b = b0;
    while (b < a) b += 1440;
    out.push({ id: s.id, start: a, end: b });
    prevEnd = b;
  }
  return out;
}

/** Recomputes every slot's minutes from its start, end and the breaks. Always call this after a pattern is edited. */
export function normalisePattern(p: Pattern): Pattern {
  const breaks = p.breaks.map((b) => ({ label: b.label, start: b.start, end: b.end }));
  return { id: p.id, name: p.name, breaks, slots: p.slots.map((s) => { const o: Slot = { id: s.id, label: s.label || s.start, start: s.start, end: s.end, minutes: netSlotMinutes(s.start, s.end, breaks) }; if (s.shift) o.shift = s.shift; return o; }) };
}

const SLOT_ID = /^s([1-9]|1\d|2[0-4])$/;

/** Problems with a pattern, in plain words. An empty list means it can be saved. */
export function validatePattern(p: Pattern): string[] {
  const out: string[] = [];
  if (!p.name.trim()) out.push("A pattern needs a name.");
  if (!p.slots.length) out.push(p.name + ": it needs at least one hourly slot.");
  const seen = new Set<string>();
  let bad = false;
  for (const s of p.slots) {
    if (!SLOT_ID.test(s.id)) out.push(p.name + ": slot " + s.id + " is not one of s1 to s24.");
    if (seen.has(s.id)) out.push(p.name + ": slot " + s.id + " is used twice.");
    seen.add(s.id);
    if (!isTime(s.start) || !isTime(s.end)) { out.push(p.name + ": " + s.id + " needs a start and an end time as hh:mm."); bad = true; }
    else if (toMinutes(s.start) === toMinutes(s.end)) { out.push(p.name + ": " + s.id + " must end after it starts."); bad = true; }
  }
  if (!bad) {
    const spans = slotSpans(p.slots);
    let prevEnd = -1;
    for (const sp of spans) {
      if (prevEnd >= 0 && sp.start - prevEnd > 720) out.push(p.name + ": " + sp.id + " starts before the slot before it has finished.");
      prevEnd = sp.end;
    }
    if (spans.length && spans[spans.length - 1].end - spans[0].start > 1440) out.push(p.name + ": a pattern cannot be longer than 24 hours from its first slot to its last.");
  }
  for (const b of p.breaks) {
    if (!isTime(b.start) || !isTime(b.end) || toMinutes(b.end) === toMinutes(b.start)) out.push(p.name + ": the break " + (b.label || "") + " needs a start and an end as hh:mm.");
  }
  return out;
}

function dayOffset(a: string, b: string): number {
  return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
}

/** The pattern id a rotation gives to a day ("" for a day off). */
export function cycleDay(c: Cycle, day: string): string {
  const n = c.days.length;
  if (!n) return "";
  const i = ((dayOffset(c.anchor, day) % n) + n) % n;
  return c.days[i] || "";
}

/** Ready-made rotations. `on` working days then `off` days off, using the given pattern. Two crews on 2 on 2 off start two days apart. */
export function cyclePreset(on: number, off: number, patternId: string, anchor: string, name?: string): Cycle {
  return { name: name || on + " on, " + off + " off", anchor, days: [...Array(on).fill(patternId), ...Array(off).fill("")] };
}

function validateCycle(c: Cycle, ids: Set<string>, who: string): string[] {
  const out: string[] = [];
  if (!isDayString(c.anchor)) out.push(who + ": the rotation needs a start date as yyyy-mm-dd.");
  if (!Array.isArray(c.days) || c.days.length < 2 || c.days.length > 56) out.push(who + ": a rotation needs between 2 and 56 days.");
  else {
    for (const d of c.days) if (d && !ids.has(d)) out.push(who + ": the rotation uses a pattern that does not exist.");
    if (!c.days.some((d) => d)) out.push(who + ": a rotation needs at least one working day.");
  }
  return out;
}

export function validateShift(c: ShiftConfig): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  for (const p of c.patterns) {
    if (!p.id || ids.has(p.id)) out.push("Pattern ids must be unique.");
    ids.add(p.id);
    out.push(...validatePattern(p));
  }
  for (const d of WEEKDAYS) if (c.week[d] && !ids.has(c.week[d])) out.push("The pattern chosen for " + d + " does not exist.");
  for (const [day, id] of Object.entries(c.dayOverrides)) {
    if (!isDayString(day)) out.push("A day override must be yyyy-mm-dd.");
    else if (id && !ids.has(id)) out.push("The pattern chosen for " + day + " does not exist.");
  }
  for (const h of c.holidays) if (!isDayString(h)) out.push("A holiday must be yyyy-mm-dd.");
  if (c.cycle) out.push(...validateCycle(c.cycle, ids, "The factory"));
  for (const [line, lo] of Object.entries(c.lineOverrides || {})) {
    if (lo && lo.cycle) out.push(...validateCycle(lo.cycle, ids, "Line " + line));
    if (lo && lo.week) for (const [d, id] of Object.entries(lo.week)) if (id && !ids.has(id)) out.push("Line " + line + ": the pattern chosen for " + d + " does not exist.");
  }
  return out;
}

const slot = (id: string, start: string, end: string, breaks: Break[]): Slot => ({ id, label: start, start, end, minutes: netSlotMinutes(start, end, breaks) });

/**
 * The starting pattern: Monday to Thursday 07:00 to 16:00 with a 15 minute tea break and a 15 minute lunch break (510 minutes at
 * work, the nine slots s1 to s9), and a short Friday to 13:00 (345 minutes, s1 to s6). Weekends closed.
 * This is a sensible default, not the factory's real timetable: Settings, Shift patterns is where it is set.
 */
export function defaultShift(): ShiftConfig {
  const std: Break[] = [{ label: "Tea", start: "10:00", end: "10:15" }, { label: "Lunch", start: "12:15", end: "12:30" }];
  const fri: Break[] = [{ label: "Tea", start: "10:00", end: "10:15" }];
  const standard: Pattern = {
    id: "standard", name: "Monday to Thursday", breaks: std,
    slots: [slot("s1", "07:00", "08:00", std), slot("s2", "08:00", "09:00", std), slot("s3", "09:00", "10:00", std), slot("s4", "10:15", "11:15", std), slot("s5", "11:15", "12:15", std),
      slot("s6", "12:30", "13:30", std), slot("s7", "13:30", "14:30", std), slot("s8", "14:30", "15:30", std), slot("s9", "15:30", "16:00", std)],
  };
  const friday: Pattern = {
    id: "friday", name: "Friday", breaks: fri,
    slots: [slot("s1", "07:00", "08:00", fri), slot("s2", "08:00", "09:00", fri), slot("s3", "09:00", "10:00", fri), slot("s4", "10:15", "11:15", fri), slot("s5", "11:15", "12:15", fri), slot("s6", "12:15", "13:00", fri)],
  };
  return { patterns: [standard, friday], week: { mon: "standard", tue: "standard", wed: "standard", thu: "standard", fri: "friday", sat: "", sun: "" }, holidays: [], dayOverrides: {}, lineOverrides: {} };
}

/**
 * Builds a shift from the old list of hourly slots, which only had a label. The label is taken as the start time; a slot runs to the next
 * slot's start, or an hour, whichever is shorter, and a gap before the next slot is a break. Used once, the first time a database that
 * has no shift calendar is read, so nothing that was entered changes. The old slot ids and labels are kept.
 */
export function migrateLegacySlots(slots: { id: string; label: string }[], holidays: string[] = []): ShiftConfig {
  const parsed = slots.map((s, i) => ({ id: s.id, label: s.label, start: toMinutes(String(s.label || "").trim()) }));
  const usable = parsed.length > 0 && parsed.every((p) => Number.isFinite(p.start));
  const starts = usable ? parsed.map((p) => p.start) : parsed.map((_, i) => 8 * 60 + i * 60);
  const breaks: Break[] = [];
  const out: Slot[] = parsed.map((p, i) => {
    const s = starts[i];
    const next = i + 1 < parsed.length ? starts[i + 1] : s + 60;
    const e = Math.min(s + 60, next > s ? next : s + 60);
    if (next > e && i + 1 < parsed.length) breaks.push({ label: "Break", start: fromMinutes(e), end: fromMinutes(next) });
    return { id: p.id, label: p.label || fromMinutes(s), start: fromMinutes(s), end: fromMinutes(e), minutes: e - s };
  });
  const pattern: Pattern = { id: "standard", name: "Standard day", slots: out, breaks };
  return { patterns: [pattern], week: { mon: "standard", tue: "standard", wed: "standard", thu: "standard", fri: "standard", sat: "", sun: "" }, holidays: [...holidays], dayOverrides: {}, lineOverrides: {} };
}

export function weekdayOf(day: string): Weekday {
  const d = new Date(day + "T00:00:00Z");
  return WEEKDAYS[(d.getUTCDay() + 6) % 7];
}

/** Which pattern applies to a day for a line, and why. Order: the line's own day override, a day override, a holiday, the line's own rotation or week, the factory rotation or week. */
export function shiftFor(shift: ShiftConfig, day: string, lineId = ""): ResolvedShift {
  const lo = lineId ? shift.lineOverrides[lineId] : undefined;
  const wd = weekdayOf(day);
  let id: string | undefined;
  let reason: ResolvedShift["reason"] = "pattern";
  if (lo && lo.dayOverrides && day in lo.dayOverrides) { id = lo.dayOverrides[day]; reason = "override"; }
  else if (day in shift.dayOverrides) { id = shift.dayOverrides[day]; reason = "override"; }
  else if (shift.holidays.includes(day)) { id = ""; reason = "holiday"; }
  else if (lo && lo.cycle && lo.cycle.days && lo.cycle.days.length) { id = cycleDay(lo.cycle, day); }
  else if (lo && lo.week && wd in lo.week) { id = lo.week[wd] || ""; }
  else if (shift.cycle && shift.cycle.days && shift.cycle.days.length) { id = cycleDay(shift.cycle, day); }
  else { id = shift.week[wd] || ""; }
  const pattern = id ? shift.patterns.find((p) => p.id === id) || null : null;
  if (!pattern) {
    const rotating = !!((lo && lo.cycle) || shift.cycle);
    const why = reason === "holiday" ? "holiday" : reason === "override" ? "closed" : !rotating && (wd === "sat" || wd === "sun") ? "weekend" : "closed";
    return { day, lineId, working: false, reason: why, pattern: null, slots: [], breaks: [], shiftMinutes: 0, startMinute: 0, endMinute: 0 };
  }
  const spans = slotSpans(pattern.slots);
  const startMinute = spans.length ? spans[0].start : 0;
  const endMinute = spans.length ? spans[spans.length - 1].end : 0;
  return { day, lineId, working: true, reason, pattern, slots: pattern.slots, breaks: pattern.breaks, shiftMinutes: pattern.slots.reduce((a, s) => a + s.minutes, 0), startMinute, endMinute };
}

/**
 * The production day a moment belongs to. A night shift that started on Monday evening is still Monday's at 01:00 on Tuesday, and for
 * `graceMinutes` after it ends (so the end-of-shift page can still be filled in). Otherwise it is the calendar day.
 */
export function productionDay(shift: ShiftConfig, calendarDay: string, minuteOfDay: number, lineId = "", graceMinutes = 60): string {
  const yesterday = new Date(Date.parse(calendarDay + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);
  const y = shiftFor(shift, yesterday, lineId);
  if (y.working && y.endMinute > 1440 && minuteOfDay < y.endMinute - 1440 + graceMinutes) return yesterday;
  return calendarDay;
}

/** The slot running at a moment (looking at yesterday's night shift too). slotId is null between slots, in a break or when the line is not working. */
export function activeAt(shift: ShiftConfig, calendarDay: string, minuteOfDay: number, lineId = ""): { day: string; slotId: string | null; shiftName: string } {
  const day = productionDay(shift, calendarDay, minuteOfDay, lineId, 0);
  const r = shiftFor(shift, day, lineId);
  const m = day === calendarDay ? minuteOfDay : minuteOfDay + 1440;
  const spans = slotSpans(r.slots);
  for (let i = 0; i < spans.length; i++) if (m >= spans[i].start && m < spans[i].end) return { day, slotId: spans[i].id, shiftName: r.slots[i].shift || "" };
  return { day, slotId: null, shiftName: "" };
}

/** The old flat list of slots (id and label) that older screens read: every slot used by a pattern on the regular timetable (the week, a rotation or a line's own timetable), in order, labelled by its start. Patterns kept only for one-off days do not add to it. */
export function legacySlots(shift: ShiftConfig): { id: string; label: string }[] {
  const used = new Set<string>();
  const add = (id: string | undefined) => { if (id) used.add(id); };
  for (const d of WEEKDAYS) add(shift.week[d]);
  if (shift.cycle) shift.cycle.days.forEach(add);
  for (const lo of Object.values(shift.lineOverrides || {})) { if (lo.week) Object.values(lo.week).forEach(add); if (lo.cycle) lo.cycle.days.forEach(add); }
  const regular = shift.patterns.filter((p) => used.has(p.id));
  const pool = regular.length ? regular : shift.patterns.slice(0, 1);
  const byId = new Map<string, string>();
  const first = pool[0];
  for (const s of first ? first.slots : []) byId.set(s.id, s.label || s.start);
  for (const p of pool) for (const s of p.slots) if (!byId.has(s.id)) byId.set(s.id, s.label || s.start);
  return Array.from(byId.entries()).sort((a, b) => Number(a[0].slice(1)) - Number(b[0].slice(1))).map(([id, label]) => ({ id, label }));
}
