// End of shift maths: lost time, quality and OEE, shared by the End of shift page and the dashboard.
//
// Available minutes = minutes at work (the roll call, or the headcount in Line setup, over the hours scored, from the shift calendar)
// Earned minutes    = units x SMV
// Efficiency        = earned / available
// OEE (labour-based, for sewing lines, in operator minutes), as Wian set it out:
//   Good units   = output - rejects - reworks                       (output = every unit the line made)
//   OEE          = good units x SMV / available minutes             (= efficiency x quality)
//   Reject rate  = rejects / output        Rework rate = reworks / output
//   Quality      = good units / output     (first time right)
//   Availability = (available - logged lost time) / available       } shown beside it; availability x performance
//   Performance  = earned / (available - logged lost time)          } is the same as efficiency
// Quality is over the line's whole output, not over a sample. Only line days that have a quality record count towards it.
// Factory and multi-day figures always add the minutes and units first, then divide. Never average percentages.

import { band, type Config } from "./calc";

export type LostReason = { reason: string; offStandard: boolean };
export type Quality = { checked: number; rejected: number; reworked: number; defects: Record<string, number> };
/** What was typed for one reason: minutes lost and how many operators it affected. Operator minutes = minutes x operators. */
export type LostDetail = { minutes: number; operators: number };
export type LossRow = { day: string; lineId: string; lost: Record<string, number>; detail?: Record<string, LostDetail>; quality: Quality | null; notes: string; updated: string; /** false while the row only holds stoppages captured at the line */ reviewed?: boolean };
/** The reason given for one hour that came in under target (Enter scores). */
export type HourReason = { day: string; lineId: string; slotId: string; reason: string };

/** An hour that is not in the green band (below the green-from setting) is asked for a reason. */
export const needsReason = (efficiency: number | null, cfg: Config) => efficiency !== null && band(efficiency, cfg) !== "green";

// A short hour can also be short because the target itself is wrong (the SMV, the units per hour, the planner's efficiency). That reason is
// always offered, after the reasons from Settings, and is not a lost-time reason: nobody lost time, the target was never reachable.
// Enough hours put down to it, or a line that keeps missing its target by the same margin, is flagged on the dashboard.
export const TARGET_REASON = "Target or SMV too high";
/** Every reason offered under a short hour: the lost-time reasons from Settings, then the target one. */
export const hourReasonsOf = (cfg: Config | null): string[] => {
  const names = lostReasonsOf(cfg).map((r) => r.reason);
  return names.includes(TARGET_REASON) ? names : [...names, TARGET_REASON];
};

export const DEFAULT_LOST_REASONS: LostReason[] = [
  { reason: "Machine breakdown", offStandard: false },
  { reason: "Waiting for work", offStandard: true },
  { reason: "Style changeover", offStandard: false },
  { reason: "Power cut", offStandard: true },
  { reason: "Quality rework", offStandard: false },
  { reason: "Other", offStandard: false },
];
export const DEFAULT_DEFECT_TYPES = ["Broken stitch", "Open seam", "Measurement out of tolerance", "Puckering", "Shading", "Stains or soiling"];

export const lostReasonsOf = (cfg: Config | null): LostReason[] =>
  cfg && Array.isArray(cfg.lostReasons) && cfg.lostReasons.length ? cfg.lostReasons : DEFAULT_LOST_REASONS;
export const defectTypesOf = (cfg: Config | null): string[] =>
  cfg && Array.isArray(cfg.defectTypes) && cfg.defectTypes.length ? cfg.defectTypes : DEFAULT_DEFECT_TYPES;

export const sumValues = (o: Record<string, number> | null | undefined) => Object.values(o || {}).reduce((a, b) => a + (Number(b) || 0), 0);

/** One line-day (or many added together) as minutes and units. */
export type Minutes = { available: number; earned: number; lost: number; offStandard: number; checked: number; output: number; rejected: number; reworked: number };

export const emptyMinutes = (): Minutes => ({ available: 0, earned: 0, lost: 0, offStandard: 0, checked: 0, output: 0, rejected: 0, reworked: 0 });

export function addMinutes(a: Minutes, b: Minutes): Minutes {
  return {
    available: a.available + b.available,
    earned: a.earned + b.earned,
    lost: a.lost + b.lost,
    offStandard: a.offStandard + b.offStandard,
    checked: a.checked + b.checked,
    output: a.output + b.output,
    rejected: a.rejected + b.rejected,
    reworked: a.reworked + b.reworked,
  };
}

export function minutesFor(
  dash: { operators: number; minutesWorked: number; total: number; smv: number; presentMinutes?: number; presentSource?: string } | null,
  loss: Pick<LossRow, "lost" | "quality"> | null,
  reasons: LostReason[],
): Minutes {
  const off = new Set(reasons.filter((r) => r.offStandard).map((r) => r.reason));
  const lost = loss ? sumValues(loss.lost) : 0;
  const offStandard = loss ? Object.entries(loss.lost || {}).reduce((a, [k, v]) => a + (off.has(k) ? Number(v) || 0 : 0), 0) : 0;
  // Minutes at work come from the roll call or Line setup, over the hours scored (presentMinutes, when the day's record has them); older rows only
  // have the headcount and the minutes worked.
  const fromMinutes = !!dash && !!dash.presentSource && (dash.presentMinutes || 0) > 0;
  const hasEff = !!dash && dash.smv > 0 && (fromMinutes || (dash.operators > 0 && dash.minutesWorked > 0));
  const q = loss && loss.quality && loss.quality.checked > 0 ? loss.quality : null;
  return {
    available: hasEff ? (fromMinutes ? dash!.presentMinutes! : dash!.operators * dash!.minutesWorked) : 0,
    earned: hasEff ? dash!.total * dash!.smv : 0,
    lost: hasEff ? lost : 0,
    offStandard: hasEff ? offStandard : 0,
    checked: q ? q.checked : 0,
    // Output is what the line made (the hourly scores). Only counted on a day that has a quality record, so a day with no check is not read as a perfect one.
    // With no hourly scores the units checked stand in for it.
    output: q ? (dash && dash.total > 0 ? dash.total : q.checked) : 0,
    rejected: q ? q.rejected : 0,
    reworked: q ? q.reworked : 0,
  };
}

export type Rates = {
  efficiency: number | null;
  onStandard: number | null;
  availability: number | null;
  performance: number | null;
  quality: number | null;
  oee: number | null;
  rejectRate: number | null;
  reworkRate: number | null;
};

/** Percentages from summed minutes. Quality is unknown (null) when there is no quality record, so OEE is then null too. */
export function ratesOf(m: Minutes): Rates {
  const run = Math.max(0, m.available - m.lost);
  const efficiency = m.available > 0 ? (m.earned / m.available) * 100 : null;
  const onStandard = m.available - m.offStandard > 0 ? (m.earned / (m.available - m.offStandard)) * 100 : null;
  const availability = m.available > 0 ? (run / m.available) * 100 : null;
  const performance = run > 0 ? (m.earned / run) * 100 : null;
  // Good units over output. Rejects and reworks can never take it below nothing, even if more were counted than the scores show.
  const quality = m.output > 0 ? (Math.max(0, m.output - m.rejected - m.reworked) / m.output) * 100 : null;
  // Good units x SMV over available minutes: the same as efficiency x quality.
  const oee = efficiency !== null && quality !== null ? (efficiency * quality) / 100 : null;
  return {
    efficiency,
    onStandard,
    availability,
    performance,
    quality,
    oee,
    rejectRate: m.output > 0 ? (m.rejected / m.output) * 100 : null,
    reworkRate: m.output > 0 ? (m.reworked / m.output) * 100 : null,
  };
}

export const pct = (v: number | null, dp = 1) => (v === null ? "--" : v.toFixed(dp) + "%");
