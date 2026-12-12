import { addWorkingDays, onOrAfterWorkingDay, addDays } from "./calendar";
import { shiftFor, type ShiftConfig } from "./shift";
import { daysBetween } from "./schedule";

// When will this job finish? One function, used by the job page, the planning board hover, the jobs-at-risk list and the nightly record, so every
// screen gives the same date. It picks the best method it has the facts for, says which it used and how sure it is, and when the job will be
// late it says why (fabric, trims, rate or capacity).
//
//   smv_rate  a plan bar puts the job on a line and the line has recent days: the remaining standard minutes (units left x SMV) are worked through at
//             the line's own pace (people at work x shift minutes x the efficiency on standard it has actually run at), day by day over the shift
//             calendar from the later of today, the planned start and when fabric and trims allow cutting to begin, then examining and packing.
//   plan      nothing is on a line yet: the critical path's own projected dispatch date. Low confidence.
//   (a bundle-rate method, from scanned bundles, arrives with phase 5c.)

export type PredictInput = {
  today: string;
  delivery: string | null;
  dispatched: boolean;
  dispatchedDate: string | null;
  totalUnits: number;
  /** units already sewn (off the line) */
  doneUnits: number;
  smv: number | null;
  lineId: string;
  /** the day the plan bar starts, or null when the job is not on a line */
  startDay: string | null;
  /** people at work on the line on a normal day (present minutes over the minutes scored), from recent days; null when unknown */
  operators: number | null;
  /** efficiency on standard minutes the line has actually run at, percent; null when unknown */
  observedEfficiency: number | null;
  /** efficiency the plan assumed, percent */
  plannedEfficiency: number;
  /** line-days of recent data behind observedEfficiency */
  samples: number;
  /** minutes lost to changing over to this job (the line's median changeover), 0 when unknown */
  changeoverMinutes: number;
  shift: ShiftConfig;
  fabric: { received: boolean; readyBy: string | null };
  trims: { received: boolean; readyBy: string | null };
  /** working days between materials arriving and the first cut or sew */
  materialLeadDays: number;
  /** working days of examining and packing after the last garment is sewn */
  finishLeadDays: number;
  /** the critical path's projected dispatch date, when it has one */
  planProjectedDispatch: string | null;
};

// "steps": not on a line yet, and the critical path steps still to do run past the delivery date (not a capacity problem).
export type Cause = "none" | "fabric" | "trims" | "capacity" | "rate" | "quality" | "steps";
export type Confidence = "high" | "medium" | "low";
export type Prediction = {
  predicted: string | null;
  method: "smv_rate" | "plan" | "delivered" | "none";
  confidence: Confidence;
  cause: Cause;
  /** days after the delivery date (negative = early), 0 when there is no delivery date */
  daysLate: number;
  /** the first day sewing can start, after the plan and the material gates */
  startsOn: string | null;
  note: string;
  stages: { stage: string; done: number; total: number; eta: string | null }[];
};

const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };
export { median };

// The day the remaining minutes are finished, working through the shift calendar from `start` at `perMinute` earned minutes per minute at work.
function walk(i: PredictInput, start: string, minutes: number, people: number, eff: number): string {
  let d = onOrAfterWorkingDay(i.shift, start, i.lineId);
  // the changeover is minutes of the whole line standing, so it costs what the line would have earned in them
  let left = minutes + i.changeoverMinutes * people * (eff / 100);
  for (let n = 0; n < 500; n++) {
    const day = shiftFor(i.shift, d, i.lineId);
    const cap = people * day.shiftMinutes * (eff / 100);
    if (cap >= left) return d;
    left -= cap;
    d = onOrAfterWorkingDay(i.shift, addDays(d, 1), i.lineId);
  }
  return d;
}

export function predictCompletion(i: PredictInput): Prediction {
  const stagesOf = (eta: string | null): Prediction["stages"] => {
    const t = Math.max(0, i.totalUnits);
    return [
      { stage: "sewn", done: Math.min(i.doneUnits, t), total: t, eta: null },
      { stage: "shipped", done: i.dispatched ? t : 0, total: t, eta },
    ];
  };
  if (i.dispatched) {
    return { predicted: i.dispatchedDate, method: "delivered", confidence: "high", cause: "none", daysLate: i.delivery && i.dispatchedDate ? daysBetween(i.dispatchedDate, i.delivery) : 0, startsOn: null, note: "Dispatched.", stages: stagesOf(i.dispatchedDate) };
  }
  const late = (p: string) => (i.delivery ? daysBetween(p, i.delivery) : 0);
  const remainingUnits = Math.max(0, i.totalUnits - i.doneUnits);

  // Not on a line yet, or not enough known to work through the minutes: the critical path's own projection.
  const canWalk = i.startDay !== null && !!i.smv && i.smv > 0 && !!i.operators && i.operators > 0 && i.totalUnits > 0;
  if (!canWalk) {
    const p = i.planProjectedDispatch;
    return { predicted: p, method: p ? "plan" : "none", confidence: "low", cause: p && late(p) > 0 ? "steps" : "none", daysLate: p ? late(p) : 0, startsOn: null,
      note: p ? "Not on a line yet: this is the critical path's projected dispatch date." : "There is not enough to predict from yet (no plan bar and no critical path date).", stages: stagesOf(p) };
  }

  const eff = i.observedEfficiency && i.observedEfficiency > 0 ? i.observedEfficiency : i.plannedEfficiency;
  const minutes = remainingUnits * (i.smv as number);
  const planned = onOrAfterWorkingDay(i.shift, i.startDay! > i.today ? i.startDay! : i.today, i.lineId);

  // Materials: sewing cannot start before fabric and trims are in and the first lay is cut.
  const gate = (m: { received: boolean; readyBy: string | null }) => (m.received || !m.readyBy ? null : addWorkingDays(i.shift, m.readyBy, i.materialLeadDays, i.lineId));
  const fg = gate(i.fabric), tg = gate(i.trims);
  let start = planned, gated: Cause = "none";
  if (fg && fg > start) { start = fg; gated = "fabric"; }
  if (tg && tg > start) { start = tg; gated = "trims"; }

  const sewnBy = walk(i, start, minutes, i.operators as number, eff);
  const predicted = addWorkingDays(i.shift, sewnBy, i.finishLeadDays, i.lineId);
  const daysLate = late(predicted);

  // Why it is late: the materials if on time without them; otherwise the line running slower than planned; otherwise there simply is not the capacity.
  let cause: Cause = "none";
  if (daysLate > 0) {
    const noGate = addWorkingDays(i.shift, walk(i, planned, minutes, i.operators as number, eff), i.finishLeadDays, i.lineId);
    if (gated !== "none" && late(noGate) <= 0) cause = gated;
    else if (i.observedEfficiency && i.observedEfficiency < i.plannedEfficiency * 0.9) cause = "rate";
    else cause = gated !== "none" ? gated : "capacity";
  }
  const confidence: Confidence = i.samples >= 3 && i.observedEfficiency ? "high" : i.samples >= 1 ? "medium" : "low";
  return {
    predicted, method: "smv_rate", confidence, cause, daysLate, startsOn: start,
    note: Math.round(minutes).toLocaleString("en-ZA") + " standard minutes left at " + Math.round(eff) + "% with " + Math.round(i.operators as number) + " people" + (i.observedEfficiency ? " (the line's own recent pace)" : " (the planned efficiency: the line has no recent days)") + ".",
    stages: stagesOf(predicted),
  };
}
