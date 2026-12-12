import { shiftFor, type ShiftConfig } from "@workspace/production-calc";

export type Garment = { id: string; name: string; target: string };
export type Line = { id: string; name: string; garmentId: string; target: string };
/** An hourly slot. minutes is how long it really is (a half-hour slot is 30); older settings have none and mean 60. */
export type Slot = { id: string; label: string; minutes?: number; start?: string; end?: string };
export type Config = {
  lines: Line[];
  garments: Garment[];
  slots: Slot[];
  redBelow: string;
  greenFrom: string;
  holidays?: string[];
  /** End of shift: lost-time reasons (offStandard = outside the line's control) and defect types */
  lostReasons?: { reason: string; offStandard: boolean }[];
  defectTypes?: string[];
  /** OEE target, % */
  oeeTarget?: string;
  /** The shift calendar: patterns of slots, the week, holidays and overrides (see @workspace/production-calc). */
  shift?: ShiftConfig;
  /** What sets the daily targets: "standard" (time study speed, the same whoever is on the line; the default) or "skills" (each person at the speed their level gives) */
  targetBasis?: "standard" | "skills";
};

/** The settings with the hourly slots of one day, from the shift calendar: the Board, Enter scores, History and the TV read the hours of the day they show.
 *  A day the factory is closed shows the first pattern, so the page is never empty. */
export function cfgForDay(cfg: Config, day: string): Config {
  if (!cfg.shift) return cfg;
  const r = shiftFor(cfg.shift, day);
  const slots = r.working ? r.slots : cfg.shift.patterns[0] ? cfg.shift.patterns[0].slots : [];
  return { ...cfg, slots: slots.map((s) => ({ id: s.id, label: s.label, minutes: s.minutes, start: s.start, end: s.end })) };
}

/** The minutes people work on a day for a line, from the shift calendar; `fallback` when the calendar has none for that day (a closed day or no calendar). */
export function dayMinutes(cfg: Config | null | undefined, day: string, lineId: string, fallback: number): number {
  if (!cfg || !cfg.shift) return fallback;
  const r = shiftFor(cfg.shift, day, lineId);
  return r.working && r.shiftMinutes > 0 ? r.shiftMinutes : fallback;
}

/** The minutes behind a line's day: earned, at work, and lost for reasons outside the line's control (from /minutes). */
export type MinutesRow = { lineId: string; earnedMinutes: number; presentMinutes: number; offStandardMinutes: number; presentSource?: string };

/** Efficiency on standard minutes as a fraction: summed earned over summed (present less off-standard). null when nothing is known. */
export function onStandardRatio(rows: MinutesRow[]): number | null {
  let e = 0, a = 0;
  for (const r of rows) { if (r.presentMinutes > 0) { e += r.earnedMinutes; a += Math.max(0, r.presentMinutes - r.offStandardMinutes); } }
  return a > 0 ? e / a : null;
}
/** Gross efficiency as a fraction: summed earned over summed minutes at work. */
export function grossRatio(rows: MinutesRow[]): number | null {
  let e = 0, p = 0;
  for (const r of rows) { if (r.presentMinutes > 0) { e += r.earnedMinutes; p += r.presentMinutes; } }
  return p > 0 ? e / p : null;
}

const slotWeight = (cfg: Config, slotId: string) => { const sl = cfg.slots.find((x) => x.id === slotId); return sl && sl.minutes !== undefined ? sl.minutes / 60 : 1; };
export type Score = { lineId: string; slotId: string; value: number };
export type Target = { target: number; garment: string };
export type DayData = { scores: Score[]; targets: Record<string, Target>; targetSource?: Record<string, "setup" | "default"> };
export type HistoryRow = { day: string; lineId: string; total: number; hourly: number; target: number; slotsFilled: number; /** shift minutes of the hours that have a score (0 on rows from before the shift calendar) */ scoredMinutes?: number };

/** Units expected for the hours scored: the hourly target for the minutes of those hours (older rows count each hour as 60 minutes). */
export const expectedUnits = (r: HistoryRow) => (r.scoredMinutes && r.scoredMinutes > 0 ? (r.hourly * r.scoredMinutes) / 60 : r.hourly * r.slotsFilled);

export const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
export const num = (v: unknown) => {
  const x = parseFloat(String(v === undefined || v === null ? "" : v));
  return isFinite(x) ? x : 0;
};

const pad = (x: number) => (x < 10 ? "0" + x : String(x));
export const todayStr = () => {
  const d = new Date();
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
};
export const fmtDay = (s: string) => s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4);
export const pct = (v: number | null) => (v === null ? "" : Math.round(v * 100) + "%");

export function lineStats(lineId: string, cfg: Config, data: DayData) {
  const t = data.targets[lineId] ? data.targets[lineId].target : 0;
  const vals: Record<string, number> = {};
  data.scores.forEach((s) => {
    if (s.lineId === lineId) vals[s.slotId] = s.value;
  });
  const filled = Object.keys(vals).length;
  const total = Object.keys(vals).reduce((a, k) => a + vals[k], 0);
  // A slot's target is the hourly target scaled by how long the slot is (a half-hour slot expects half).
  const filledTarget = Object.keys(vals).reduce((a, k) => a + t * slotWeight(cfg, k), 0);
  const dailyTarget = cfg.slots.reduce((a, sl) => a + t * (sl.minutes !== undefined ? sl.minutes / 60 : 1), 0);
  const running = t > 0 && filled > 0 ? total / filledTarget : null;
  const eod = t > 0 && dailyTarget > 0 ? total / dailyTarget : null;
  return { target: t, vals, filled, total, running, eod, dailyTarget };
}

// Factory efficiency is weighted: total output divided by total target of the slots that have a score.
export function factoryStats(cfg: Config, data: DayData) {
  let out = 0;
  let tgt = 0;
  let dailyOut = 0;
  let dailyTgt = 0;
  const perSlot: Record<string, number | null> = {};
  cfg.slots.forEach((sl) => {
    let o = 0;
    let t = 0;
    cfg.lines.forEach((l) => {
      const st = lineStats(l.id, cfg, data);
      if (st.vals[sl.id] !== undefined) {
        o += st.vals[sl.id];
        t += st.target;
      }
    });
    const w = sl.minutes !== undefined ? sl.minutes / 60 : 1;
    perSlot[sl.id] = t > 0 ? o / (t * w) : null;
    out += o;
    tgt += t * w;
  });
  cfg.lines.forEach((l) => {
    const st = lineStats(l.id, cfg, data);
    dailyOut += st.total;
    dailyTgt += st.dailyTarget;
  });
  return { running: tgt > 0 ? out / tgt : null, eod: dailyTgt > 0 ? dailyOut / dailyTgt : null, perSlot, out: dailyOut, dailyTarget: dailyTgt };
}

export function band(eff: number | null, cfg: Config): "none" | "red" | "amber" | "green" {
  if (eff === null) return "none";
  const e = eff * 100;
  if (e < num(cfg.redBelow)) return "red";
  if (e < num(cfg.greenFrom)) return "amber";
  return "green";
}

export const BAND_CLASS: Record<string, string> = {
  none: "text-gray-400",
  red: "text-red-700",
  amber: "text-amber-600",
  green: "text-green-700",
};
