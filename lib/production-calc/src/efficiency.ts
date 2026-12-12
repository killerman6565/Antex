// The one efficiency formula, in standard minutes.
//
//   earned      E = units x SMV
//   present     P = minutes the people on the line were at work: for each operator, the minutes of the hours that were scored less the
//                   minutes they missed. Absent, on leave and in training count 0. Someone moved to this line counts here, not on their home line.
//                   When there is no roll call for the day it falls back to operators x those minutes, and says so (presentSource "run").
//   off-standard O = lost operator minutes for the reasons marked as outside the line's control
//   available   A = max(0, P - O)
//
//   on-standard efficiency = E / A   (the headline: colours and the board's percentage)
//   gross efficiency       = E / P   (shown beside it)
//
// Factory, week and month figures add the minutes and units first and divide once. Never average percentages.

export type LostReason = { reason: string; offStandard: boolean };
export type AttendanceStatus = "present" | "absent" | "late" | "leave" | "training" | "moved";
export type OperatorDay = { status: AttendanceStatus | string; minutesMissed?: number };

export const WORKING_STATUSES = ["present", "late", "moved"];

export const DEFAULT_LOST_REASONS: LostReason[] = [
  { reason: "Machine breakdown", offStandard: false },
  { reason: "Waiting for work", offStandard: true },
  { reason: "Style changeover", offStandard: false },
  { reason: "Power cut", offStandard: true },
  { reason: "Quality rework", offStandard: false },
  { reason: "Other", offStandard: false },
];

export const sumValues = (o: Record<string, number> | null | undefined): number => Object.values(o || {}).reduce((a, b) => a + (Number(b) || 0), 0);

/** Operator minutes lost for reasons marked off-standard. A reason that is not in the list counts as inside the line's control. */
export function offStandardMinutes(lost: Record<string, number> | null | undefined, reasons: LostReason[]): number {
  const off = new Set(reasons.filter((r) => r.offStandard).map((r) => r.reason));
  return Object.entries(lost || {}).reduce((a, [k, v]) => a + (off.has(k) ? Number(v) || 0 : 0), 0);
}

/** Minutes at work for the people on a line, over `scoredMinutes` of shift. */
export function presentMinutes(operators: OperatorDay[], scoredMinutes: number): number {
  let total = 0;
  for (const o of operators) {
    if (!WORKING_STATUSES.includes(String(o.status))) continue;
    total += Math.max(0, scoredMinutes - Math.min(scoredMinutes, Math.max(0, Number(o.minutesMissed) || 0)));
  }
  return total;
}

export type LineDayInput = {
  units: number;
  smv: number;
  /** shift minutes of the hours that have a score */
  scoredMinutes: number;
  /** the roll call for the line, or null when there is none for the day */
  operators: OperatorDay[] | null;
  /** headcount from Line setup, used only when there is no roll call */
  fallbackOperators: number;
  lost: Record<string, number> | null;
  reasons: LostReason[];
};

export type LineDay = {
  earned: number;
  present: number;
  presentSource: "attendance" | "run";
  offStandard: number;
  lost: number;
  available: number;
  /** percent, or null when it cannot be worked out */
  onStandard: number | null;
  gross: number | null;
};

export function lineDay(i: LineDayInput): LineDay {
  const earned = Math.max(0, i.units) * Math.max(0, i.smv);
  const source = i.operators ? "attendance" : "run";
  const present = i.operators ? presentMinutes(i.operators, i.scoredMinutes) : Math.max(0, i.fallbackOperators) * Math.max(0, i.scoredMinutes);
  const offStandard = offStandardMinutes(i.lost, i.reasons);
  const available = Math.max(0, present - offStandard);
  return {
    earned, present, presentSource: source, offStandard, lost: sumValues(i.lost), available,
    onStandard: available > 0 && earned > 0 ? (earned / available) * 100 : available > 0 ? 0 : null,
    gross: present > 0 ? (earned / present) * 100 : null,
  };
}

/** Percent from summed minutes: use for a factory, a week, a style or a job. */
export function onStandardPct(earned: number, present: number, offStandard: number): number | null {
  const a = Math.max(0, present - offStandard);
  return a > 0 ? (earned / a) * 100 : null;
}
export function grossPct(earned: number, present: number): number | null {
  return present > 0 ? (earned / present) * 100 : null;
}
