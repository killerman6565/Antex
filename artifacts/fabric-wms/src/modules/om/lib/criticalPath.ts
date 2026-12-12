import { addDays, differenceInCalendarDays, format, parseISO, startOfDay } from "date-fns";
import { targetDates, projectedDates, type Calendars, type SchedStep } from "@workspace/production-calc";

// Critical path template. Lead times are in calendar days.
// The template is edited in the Control Panel and served by /api/config.
// Critical steps chain in list order: each finishes leadDays after the previous critical step.
export type ConfigStep = {
  key: string;
  stem: string;
  name: string;
  leadDays: number;
  critical: boolean;
  daysBeforeDispatch: number | null;
  qtyDependent: boolean;
  canSkip: boolean;
  isDispatch: boolean;
  needsOutcome: boolean;
  needsLateReason: boolean;
  needsReadiness: boolean;
  // The lead time of this step is the order's expected production days (Sewing end), when that is set.
  usesProductionDays?: boolean;
  // Left off the critical path of a repeat style.
  skipOnRepeat?: boolean;
  // Phase 4a: who owns and manages the step, which calendar its lead time counts on (and whether it counts working days), a date that does not move,
  // the PPB flag, and the step it follows when that is not the step before. Filled in from /api/cp-extras (see withTemplate).
  ownerRole?: string;
  managerRole?: string;
  calendarId?: string;
  workingDays?: boolean;
  isFixed?: boolean;
  ppbCritical?: boolean;
  dependsOnKey?: string;
};

export type CpStep = {
  key: string; // stable id, never changes when steps are reordered
  no: number; // position in the template, 1-based
  stem: string;
  name: string;
  leadDays: number;
  dependsOn: number | null;
  critical: boolean;
  qtyDependent?: boolean;
  canSkip?: boolean;
  isDispatch?: boolean;
  needsOutcome?: boolean;
  needsLateReason?: boolean;
  needsReadiness?: boolean;
  usesProductionDays?: boolean;
  daysBeforeDispatch?: number; // parallel steps anchored to dispatch instead of a predecessor
  ownerRole?: string;
  managerRole?: string;
  calendarId?: string;
  workingDays?: boolean;
  isFixed?: boolean;
  ppbCritical?: boolean;
};

// ---- Phase 4a: calendars, templates per category and step owners, from /api/cp-extras ----
export type CpExtras = {
  calendars: { id: string; name: string; workdays: string; holidays: string[] }[];
  stepMeta: Record<string, { ownerRole: string; managerRole: string; calendarId: string; workingDays: boolean; isFixed: boolean; ppbCritical: boolean; dependsOnKey: string }>;
  orderTemplates: Record<string, number>;
  templates: { id: number; name: string; steps: { key: string; included: boolean; leadDays: number | null }[] }[];
};
let EXTRAS: CpExtras | null = null;
/** Set once the extras have loaded (by useConfig). Until then the schedule is the calendar-day one it always was. */
export function setCpExtras(e: CpExtras | null) { EXTRAS = e; }
export function getCpExtras() { return EXTRAS; }

/** The steps of one job: the template for its category (steps left out, other lead times) and each step's owner and calendar. */
export function withTemplate(steps: ConfigStep[], orderId: string): ConfigStep[] {
  if (!EXTRAS) return steps;
  const tid = EXTRAS.orderTemplates[orderId];
  const t = tid ? EXTRAS.templates.find((x) => x.id === tid) : undefined;
  const over = new Map((t ? t.steps : []).map((x) => [x.key, x]));
  return steps
    .filter((s) => !over.has(s.key) || over.get(s.key)!.included)
    .map((s) => {
      const m = EXTRAS!.stepMeta[s.key];
      const o = over.get(s.key);
      return { ...s, ...(m || {}), leadDays: o && o.leadDays !== null ? o.leadDays : s.leadDays };
    });
}

const calendarsOf = (): Calendars => { const out: Calendars = {}; for (const c of EXTRAS ? EXTRAS.calendars : []) out[c.id] = { ...c }; return out; };

/**
 * A repeat style reuses an approved pattern, so the steps marked "left off repeat styles" in the Control Panel
 * (pattern, fit and the final pattern amendments) are left off its critical path. A template saved before that
 * marking existed has none marked, so the Fit stage is used instead.
 */
export function withoutRepeatSteps(steps: ConfigStep[], isRepeat: boolean | undefined): ConfigStep[] {
  if (!isRepeat) return steps;
  if (steps.some((s) => s.skipOnRepeat)) return steps.filter((s) => !s.skipOnRepeat);
  return steps.filter((s) => s.stem.trim().toLowerCase() !== "fit");
}

/** Sets the lead time of the step(s) that use the order's expected production days. Left as is when no days are entered. */
export function withProductionDays(steps: ConfigStep[], days: number | null | undefined): ConfigStep[] {
  if (days === null || days === undefined || !isFinite(Number(days))) return steps;
  return steps.map((s) => (s.usesProductionDays ? { ...s, leadDays: Math.max(0, Math.round(Number(days))) } : s));
}

export function toSteps(cfg: ConfigStep[]): CpStep[] {
  let prev: number | null = null;
  return cfg.map((c, i) => {
    const no = i + 1;
    // A step follows the step before it on the chain, or the step it names (which must come earlier).
    const dep = c.dependsOnKey ? cfg.findIndex((x) => x.key === c.dependsOnKey) : -1;
    const s: CpStep = {
      key: c.key, no, stem: c.stem, name: c.name, leadDays: c.leadDays,
      dependsOn: c.critical ? (dep >= 0 && dep < i ? dep + 1 : prev) : null, critical: c.critical,
      ownerRole: c.ownerRole, managerRole: c.managerRole, calendarId: c.calendarId, workingDays: c.workingDays, isFixed: c.isFixed, ppbCritical: c.ppbCritical,
      qtyDependent: c.qtyDependent, canSkip: c.canSkip, isDispatch: c.isDispatch, needsOutcome: c.needsOutcome, needsLateReason: c.needsLateReason, needsReadiness: c.needsReadiness, usesProductionDays: c.usesProductionDays,
    };
    if (!c.critical) s.daysBeforeDispatch = c.daysBeforeDispatch ?? 0;
    if (c.critical) prev = no;
    return s;
  });
}

const d = (key: string, stem: string, name: string, leadDays: number, o: Partial<ConfigStep> = {}): ConfigStep => ({
  key, stem, name, leadDays, critical: true, daysBeforeDispatch: null, qtyDependent: false, canSkip: false, isDispatch: false, needsOutcome: false, needsLateReason: false, needsReadiness: false, ...o,
});

// Fallback used until the saved template loads. Matches the seeded template.
export const CP_STEPS: CpStep[] = toSteps([
  d("s1", "Briefing", "Tech pack received", 0),
  d("s2", "Briefing", "Costing submitted", 3),
  d("s3", "Briefing", "Approval and PO raised", 7),
  d("labdip", "Briefing", "Lab dip approval", 0, { canSkip: true }),
  d("s4", "Fit", "Pattern created", 7),
  d("s5", "Fit", "Fit sample created", 7),
  d("s6", "Fit", "Submission and approval", 3, { needsOutcome: true }),
  d("s11", "Fit", "Approval", 3),
  d("s12", "PPS", "Approval & final amendments to pattern", 7),
  d("s13", "PPS", "PPS submission", 14),
  d("s14", "PPS", "PPS approval", 3, { needsOutcome: true }),
  d("s15", "PPS", "Seal receiving", 7),
  d("s16", "Production", "Cutting", 0, { qtyDependent: true }),
  d("s17a", "Production", "Sewing start", 0, { qtyDependent: true }),
  d("s17", "Production", "Sewing end", 0, { qtyDependent: true, usesProductionDays: true }),
  d("s18", "Production", "Packing", 0, { qtyDependent: true }),
  d("s19", "Production", "Quality inspection (RBA)", 1),
  d("s20", "Production", "Book DC", 0, { critical: false, daysBeforeDispatch: 14 }),
  d("s21", "Production", "Dispatch", 0, { isDispatch: true }),
]);

export type CpActuals = Record<string, string | null | undefined>; // stepKey -> yyyy-MM-dd

export type CpRow = CpStep & {
  finishDay: number;
  targetDate: string;
  /** where the step now looks like finishing: its actual date, or the later of its target and what the step it follows allows (never in the past) */
  projectedDate: string;
  actualDate: string | null;
  varianceDays: number | null; // + = behind target, - = ahead of target
};

export type CpPrediction = {
  status: "no-date" | "not-started" | "on-time" | "ahead" | "late" | "dispatched-on-time" | "dispatched-late";
  slipDays: number; // + = late, - = early
  predictedDispatch: string | null;
  lastCompletedStep: number | null; // step position (no)
  nextStep: number | null; // step position (no)
};

// An invalid date (a missing or odd delivery date, or a step with no lead time) gives an empty text instead of throwing, so one bad order cannot blank the page.
const fmt = (x: Date) => (isNaN(x.getTime()) ? "" : format(x, "yyyy-MM-dd"));
const toDay = (s: string) => startOfDay(parseISO(s));

/** Forward pass: finish day of every step relative to step 1 (day 0), keyed by position. */
export function finishDays(steps: CpStep[] = CP_STEPS): Record<number, number> {
  const f: Record<number, number> = {};
  for (const s of steps) {
    if (s.daysBeforeDispatch === undefined) {
      f[s.no] = (s.dependsOn === null ? 0 : f[s.dependsOn]) + s.leadDays;
    }
  }
  const disp = steps.find((s) => s.isDispatch);
  const total = disp ? f[disp.no] : 0;
  for (const s of steps) {
    if (s.daysBeforeDispatch !== undefined) f[s.no] = total - s.daysBeforeDispatch;
  }
  return f;
}

/** Backward schedule from the required delivery date, with variance per step. Dates come from the shared schedule (production-calc): lead times
 *  in calendar days, or in working days of the step's calendar when the step counts them. */
export function buildPlan(deliveryDate: string, actuals: CpActuals, steps: CpStep[] = CP_STEPS): CpRow[] {
  const f = finishDays(steps);
  const day = String(deliveryDate || "").slice(0, 10);
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(day) && !isNaN(parseISO(day).getTime());
  const sched: SchedStep[] = steps.map((s) => ({ no: s.no, key: s.key, leadDays: s.leadDays, dependsOn: s.dependsOn, critical: s.critical, isDispatch: s.isDispatch, daysBeforeDispatch: s.daysBeforeDispatch, workingDays: s.workingDays, calendarId: s.calendarId }));
  const cals = calendarsOf();
  const targets = valid ? targetDates(sched, day, cals) : {};
  const projected = valid ? projectedDates(sched, targets, actuals, format(new Date(), "yyyy-MM-dd"), cals) : {};
  return steps.map((s) => {
    const target = targets[s.no] || "";
    const actual = actuals[s.key] || null;
    return {
      ...s,
      finishDay: f[s.no],
      targetDate: target,
      projectedDate: projected[s.no] || "",
      actualDate: actual,
      varianceDays: actual && target ? differenceInCalendarDays(toDay(actual), toDay(target)) : null,
    };
  });
}

/**
 * Predict dispatch against the required delivery date.
 * Only steps with an actual date entered count. Slip on the latest completed critical step
 * carries forward to dispatch. Steps without an actual date are ignored.
 */
export function predict(
  deliveryDate: string | null | undefined,
  actuals: CpActuals,
  today: Date = new Date(),
  steps: CpStep[] = CP_STEPS,
): CpPrediction {
  const none: CpPrediction = { status: "no-date", slipDays: 0, predictedDispatch: null, lastCompletedStep: null, nextStep: null };
  if (!deliveryDate) return none;
  const rows = buildPlan(deliveryDate, actuals, steps);
  const crit = rows.filter((r) => r.critical);
  const dispatch = crit.find((r) => r.isDispatch);
  if (!dispatch) return none;

  if (dispatch.actualDate) {
    const slip = dispatch.varianceDays!;
    return {
      status: slip > 0 ? "dispatched-late" : "dispatched-on-time",
      slipDays: slip,
      predictedDispatch: dispatch.actualDate,
      lastCompletedStep: dispatch.no,
      nextStep: null,
    };
  }

  const done = crit.filter((r) => r.actualDate);
  const last = done.length ? done[done.length - 1] : null;
  const slip = last ? last.varianceDays! : 0;
  const next = crit.find((r) => r.no > (last ? last.no : 0) && !r.actualDate) || null;

  const status: CpPrediction["status"] =
    !last && slip <= 0 ? "not-started" : slip > 0 ? "late" : slip < 0 ? "ahead" : "on-time";

  return {
    status,
    slipDays: slip,
    predictedDispatch: fmt(addDays(toDay(deliveryDate), slip)),
    lastCompletedStep: last ? last.no : null,
    nextStep: next ? next.no : null,
  };
}

/**
 * Latest date cutting can start so the order can still dispatch on its delivery date:
 * dispatch target, minus the lead days that follow the last quantity-based step, minus the production days.
 */
export function latestCuttingStart(plan: CpRow[], productionDays: number | null | undefined) {
  if (productionDays === null || productionDays === undefined) return null;
  const disp = plan.find((r) => r.isDispatch);
  const qty = plan.filter((r) => r.qtyDependent);
  if (!disp || !qty.length) return null;
  const first = qty[0];
  const last = qty[qty.length - 1];
  const afterLead = disp.finishDay - last.finishDay;
  return {
    date: fmt(addDays(toDay(disp.targetDate), -(afterLead + Number(productionDays)))),
    stepName: first.name,
    cuttingActual: first.actualDate,
  };
}

export const MAX_RESUBMISSIONS = 5;

/**
 * Approval steps (needsOutcome) record Passed, Resubmission or Failed - order cancelled.
 * Every "resubmit" adds a resubmission step straight after the approval step (or after the previous
 * resubmission). It is a critical step with the stage's resubmission lead time, so it pushes the later
 * steps and the predicted dispatch out. Keys are the approval step key plus "~r1", "~r2" and so on.
 * "fail" was the old name for a resubmission and is treated the same way.
 */
export function withResubmissions(
  steps: ConfigStep[],
  outcomeOf: (key: string) => string | null | undefined,
  leadFor: (stem: string) => number,
): ConfigStep[] {
  const out: ConfigStep[] = [];
  for (const s of steps) {
    out.push(s);
    if (!s.needsOutcome) continue;
    let k = s.key;
    for (let n = 1; n <= MAX_RESUBMISSIONS; n++) {
      const o = outcomeOf(k);
      if (o !== "resubmit" && o !== "fail") break;
      k = s.key + "~r" + n;
      out.push({
        ...s, key: k, name: s.stem + " resubmission " + n, leadDays: leadFor(s.stem), critical: true, daysBeforeDispatch: null,
        qtyDependent: false, canSkip: false, isDispatch: false, needsOutcome: true, needsLateReason: false, needsReadiness: false,
      });
    }
  }
  return out;
}
