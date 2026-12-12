import { test } from "node:test";
import assert from "node:assert/strict";
import {
  defaultShift, migrateLegacySlots, shiftFor, legacySlots, validateShift, validatePattern, normalisePattern, netSlotMinutes, weekdayOf,
  addWorkingDays, nextWorkingDay, workingDaysBetween, workingMinutesBetween, isWorkingDay,
  lineDay, presentMinutes, offStandardMinutes, onStandardPct, grossPct, DEFAULT_LOST_REASONS,
  ratePerHour, slotTarget, dailyTarget, scoredTarget, scoredMinutes, slotRatio,
  cycleDay, cyclePreset, slotSpans, productionDay, activeAt, type Pattern, type ShiftConfig,
} from "../src/index";

// 2026-11-16 is a Monday.
const MON = "2026-11-16", THU = "2026-11-19", FRI = "2026-11-20", SAT = "2026-11-21", NEXT_MON = "2026-11-23";

test("the default shift is valid: Monday to Thursday 510 minutes in nine slots, Friday 345 in six", () => {
  const s = defaultShift();
  assert.deepEqual(validateShift(s), []);
  const mon = shiftFor(s, MON);
  assert.equal(mon.working, true);
  assert.equal(mon.slots.length, 9);
  assert.equal(mon.shiftMinutes, 510);
  assert.deepEqual(mon.slots.map((x) => x.id), ["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8", "s9"]);
  assert.equal(mon.slots[8].minutes, 30, "the last slot is half an hour");
  const fri = shiftFor(s, FRI);
  assert.equal(fri.slots.length, 6);
  assert.equal(fri.shiftMinutes, 345);
  assert.equal(shiftFor(s, SAT).working, false);
  assert.equal(shiftFor(s, SAT).reason, "weekend");
});

test("a short Friday has fewer slots, and the same slot ids as the other days", () => {
  const s = defaultShift();
  const ids = new Set(shiftFor(s, MON).slots.map((x) => x.id));
  for (const sl of shiftFor(s, FRI).slots) assert.ok(ids.has(sl.id));
});

test("holidays, day overrides and line overrides", () => {
  const s = defaultShift();
  s.holidays = [THU];
  assert.equal(shiftFor(s, THU).working, false);
  assert.equal(shiftFor(s, THU).reason, "holiday");
  s.dayOverrides[SAT] = "friday";
  assert.equal(shiftFor(s, SAT).working, true, "a Saturday opened by an override");
  assert.equal(shiftFor(s, SAT).shiftMinutes, 345);
  s.dayOverrides[THU] = "standard";
  assert.equal(shiftFor(s, THU).working, true, "an override beats a holiday");
  s.lineOverrides["l1"] = { week: { fri: "standard" }, dayOverrides: { [MON]: "" } };
  assert.equal(shiftFor(s, FRI, "l1").shiftMinutes, 510, "line 1 works a full Friday");
  assert.equal(shiftFor(s, FRI, "l2").shiftMinutes, 345, "other lines do not");
  assert.equal(shiftFor(s, MON, "l1").working, false, "the line's own day override closes Monday for that line");
  assert.equal(shiftFor(s, MON, "l2").working, true);
});

test("slot minutes are net of breaks", () => {
  assert.equal(netSlotMinutes("09:00", "11:00", [{ label: "Tea", start: "10:00", end: "10:15" }]), 105);
  assert.equal(netSlotMinutes("09:00", "10:00", [{ label: "Tea", start: "10:00", end: "10:15" }]), 60);
  assert.equal(netSlotMinutes("10:00", "10:00", []), 0);
  assert.equal(netSlotMinutes("10:00", "09:00", []), 1380, "an end before the start means after midnight");
});

test("the old list of hourly slots migrates without changing ids or labels", () => {
  const legacy = ["08:00", "09:00", "10:00", "11:15", "12:15", "13:30", "14:30", "15:30", "16:30"].map((label, i) => ({ id: "s" + (i + 1), label }));
  const s = migrateLegacySlots(legacy, ["2026-12-25"]);
  const day = shiftFor(s, MON);
  assert.deepEqual(day.slots.map((x) => x.id), legacy.map((x) => x.id));
  assert.deepEqual(day.slots.map((x) => x.label), legacy.map((x) => x.label));
  assert.equal(day.shiftMinutes, 540, "nine one-hour slots");
  assert.equal(day.slots[2].end, "11:00");
  assert.equal(s.patterns[0].breaks.length, 2, "the gaps before 11:15 and 13:30 become breaks");
  assert.deepEqual(s.holidays, ["2026-12-25"]);
  assert.equal(shiftFor(s, "2026-12-25").working, false);
  assert.equal(shiftFor(s, FRI).working, true, "legacy has no short Friday");
  assert.deepEqual(validateShift(s), []);
  assert.deepEqual(legacySlots(s), legacy);
});

test("legacy slots with labels that are not times still migrate", () => {
  const s = migrateLegacySlots([{ id: "s1", label: "Hour 1" }, { id: "s2", label: "Hour 2" }]);
  assert.equal(shiftFor(s, MON).slots.length, 2);
  assert.equal(shiftFor(s, MON).shiftMinutes, 120);
});

test("legacySlots lists every slot id the patterns use, in order", () => {
  const l = legacySlots(defaultShift());
  assert.deepEqual(l.map((x) => x.id), ["s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8", "s9"]);
  assert.equal(l[3].label, "10:15");
});

test("a pattern with problems says what they are", () => {
  const p = defaultShift().patterns[0];
  const bad = { ...p, slots: [{ ...p.slots[0], end: p.slots[0].start }, { ...p.slots[0] }, { id: "s25", label: "x", start: "9", end: "10:00", minutes: 0 }] };
  const errs = validatePattern(bad);
  assert.ok(errs.some((e) => /must end after/.test(e)));
  assert.ok(errs.some((e) => /used twice/.test(e)));
  assert.ok(errs.some((e) => /not one of s1 to s24/.test(e)));
  assert.ok(errs.some((e) => /hh:mm/.test(e)));
  const c = defaultShift();
  c.week.mon = "nope";
  assert.ok(validateShift(c).some((e) => /does not exist/.test(e)));
});

test("normalisePattern recomputes slot minutes from the times and breaks", () => {
  const p = defaultShift().patterns[0];
  const edited = { ...p, slots: p.slots.map((s) => (s.id === "s9" ? { ...s, end: "16:30", minutes: 0 } : s)) };
  assert.equal(normalisePattern(edited).slots[8].minutes, 60);
});

test("weekdays and working days", () => {
  assert.equal(weekdayOf(MON), "mon");
  assert.equal(weekdayOf(SAT), "sat");
  const s = defaultShift();
  assert.equal(nextWorkingDay(s, FRI), NEXT_MON);
  assert.equal(addWorkingDays(s, THU, 1), FRI);
  assert.equal(addWorkingDays(s, THU, 2), NEXT_MON, "skips the weekend");
  assert.equal(addWorkingDays(s, SAT, 0), NEXT_MON, "zero from a closed day gives the next working day");
  assert.equal(addWorkingDays(s, NEXT_MON, -1), FRI);
  s.holidays = [NEXT_MON];
  assert.equal(addWorkingDays(s, THU, 2), "2026-11-24", "skips the holiday too");
  assert.equal(isWorkingDay(s, NEXT_MON), false);
  assert.equal(workingDaysBetween(s, MON, NEXT_MON), 5);
  assert.equal(workingDaysBetween(defaultShift(), MON, NEXT_MON), 6);
  assert.equal(workingMinutesBetween(defaultShift(), MON, FRI), 4 * 510 + 345);
});

test("present minutes: absent, leave and training count 0, late loses the minutes missed, moved counts here", () => {
  const ops = [{ status: "present" }, { status: "present" }, { status: "absent" }, { status: "leave" }, { status: "training" }, { status: "late", minutesMissed: 90 }, { status: "moved" }];
  assert.equal(presentMinutes(ops, 480), 480 + 480 + 390 + 480);
  assert.equal(presentMinutes([{ status: "late", minutesMissed: 9999 }], 120), 0, "cannot miss more than the hours scored");
});

test("off-standard minutes only count the reasons flagged outside the line's control", () => {
  assert.equal(offStandardMinutes({ "Waiting for work": 120, "Machine breakdown": 200, "Power cut": 30 }, DEFAULT_LOST_REASONS), 150);
  assert.equal(offStandardMinutes({ "Something new": 50 }, DEFAULT_LOST_REASONS), 0);
});

test("on-standard efficiency is never below gross, and the numbers add up", () => {
  const r = lineDay({ units: 500, smv: 8, scoredMinutes: 510, operators: Array.from({ length: 10 }, () => ({ status: "present" })), fallbackOperators: 0, lost: { "Waiting for work": 300, "Machine breakdown": 100 }, reasons: DEFAULT_LOST_REASONS });
  assert.equal(r.earned, 4000);
  assert.equal(r.present, 5100);
  assert.equal(r.presentSource, "attendance");
  assert.equal(r.offStandard, 300);
  assert.equal(r.available, 4800);
  assert.ok(Math.abs((r.onStandard as number) - (4000 / 4800) * 100) < 1e-9);
  assert.ok(Math.abs((r.gross as number) - (4000 / 5100) * 100) < 1e-9);
  assert.ok((r.onStandard as number) >= (r.gross as number));
  assert.equal(r.lost, 400);
});

test("with no roll call the headcount from Line setup is used and flagged", () => {
  const r = lineDay({ units: 100, smv: 10, scoredMinutes: 60, operators: null, fallbackOperators: 20, lost: null, reasons: DEFAULT_LOST_REASONS });
  assert.equal(r.presentSource, "run");
  assert.equal(r.present, 1200);
  assert.ok(Math.abs((r.gross as number) - (1000 / 1200) * 100) < 1e-9);
});

test("nothing present gives no efficiency, not zero or a crash", () => {
  const r = lineDay({ units: 100, smv: 10, scoredMinutes: 60, operators: [], fallbackOperators: 0, lost: null, reasons: [] });
  assert.equal(r.onStandard, null);
  assert.equal(r.gross, null);
  assert.equal(lineDay({ units: 0, smv: 10, scoredMinutes: 60, operators: [{ status: "present" }], fallbackOperators: 0, lost: null, reasons: [] }).onStandard, 0);
});

test("summed minutes, never averaged percentages", () => {
  // Line A 2000 earned over 4000 present, line B 1000 earned over 1000 present: the factory is 3000/5000 = 60%, not the average of 50 and 100.
  assert.equal(grossPct(3000, 5000), 60);
  assert.equal(onStandardPct(3000, 5000, 1000), 75);
  assert.equal(onStandardPct(0, 0, 0), null);
});

test("targets scale with the length of the slot", () => {
  assert.equal(ratePerHour(10, 65, 8), 48.75);
  assert.equal(ratePerHour(0, 65, 8), 0);
  assert.equal(slotTarget(60, 30), 30, "a half-hour slot expects half an hour's units");
  assert.equal(slotTarget(60, 60), 60);
  const mon = shiftFor(defaultShift(), MON);
  assert.equal(dailyTarget(60, mon.slots), 60 * 510 / 60);
  assert.equal(dailyTarget(60, shiftFor(defaultShift(), FRI).slots), 345);
  assert.equal(scoredTarget(60, mon.slots, ["s1", "s9"]), 60 + 30);
  assert.equal(scoredMinutes(mon.slots, ["s1", "s9"]), 90);
  assert.equal(slotRatio(30, 60, 30), 1);
  assert.equal(slotRatio(15, 60, 30), 0.5);
  assert.equal(slotRatio(5, 0, 30), null);
});

// ---- critical path schedule ----
import { targetDates, projectedDates, subtractLead, addLead, isWorkingOn, DEFAULT_CALENDAR, daysBetween, type SchedStep } from "../src/index";

// The seeded template, as the web app's toSteps() makes it: critical steps chain in list order, Book DC runs 14 days before dispatch.
const tpl: [string, number, boolean, number | null, boolean][] = [["s1", 0, true, null, false], ["s2", 3, true, null, false], ["s3", 7, true, null, false], ["labdip", 0, true, null, false], ["s4", 7, true, null, false], ["s5", 7, true, null, false], ["s6", 3, true, null, false], ["s11", 3, true, null, false], ["s12", 7, true, null, false], ["s13", 14, true, null, false], ["s14", 3, true, null, false], ["s15", 7, true, null, false], ["s16", 0, true, null, false], ["s17a", 0, true, null, false], ["s17", 0, true, null, false], ["s18", 0, true, null, false], ["s19", 1, true, null, false], ["s20", 0, false, 14, false], ["s21", 0, true, null, true]];
function chain(): SchedStep[] {
  let prev: number | null = null;
  return tpl.map(([key, lead, critical, before, isDispatch], i) => { const s: SchedStep = { no: i + 1, key, leadDays: lead, dependsOn: critical ? prev : null, critical, isDispatch }; if (!critical) s.daysBeforeDispatch = before ?? 0; if (critical) prev = s.no; return s; });
}
// The old calculation (finishDays then delivery - (total - finish)), kept here to prove the new one gives the same dates for calendar-day templates.
function oldTargets(steps: SchedStep[], delivery: string) {
  const f: Record<number, number> = {};
  for (const s of steps) if (s.daysBeforeDispatch === undefined) f[s.no] = (s.dependsOn === null ? 0 : f[s.dependsOn]) + s.leadDays;
  const total = f[steps.find((s) => s.isDispatch)!.no];
  for (const s of steps) if (s.daysBeforeDispatch !== undefined) f[s.no] = total - s.daysBeforeDispatch;
  const out: Record<number, string> = {};
  for (const s of steps) { const d = new Date(delivery + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - (total - f[s.no])); out[s.no] = d.toISOString().slice(0, 10); }
  return out;
}

test("the new target dates equal the old calculation for the seeded template", () => {
  for (const delivery of ["2026-11-30", "2027-01-15", "2026-12-24"]) assert.deepEqual(targetDates(chain(), delivery), oldTargets(chain(), delivery));
});

test("working-day lead times skip weekends and holidays; calendar-day ones do not", () => {
  const cal = { ...DEFAULT_CALENDAR, holidays: ["2026-11-18"] };
  assert.equal(subtractLead("2026-11-23", 1, true, cal), "2026-11-20", "one working day before Monday is Friday");
  assert.equal(subtractLead("2026-11-23", 3, true, cal), "2026-11-17", "three working days back skips the weekend and the Wednesday holiday");
  assert.equal(subtractLead("2026-11-23", 3, false, cal), "2026-11-20");
  assert.equal(addLead("2026-11-20", 1, true, cal), "2026-11-23");
  assert.equal(isWorkingOn(cal, "2026-11-18"), false);
  assert.equal(isWorkingOn({ ...cal, workdays: "123456" }, "2026-11-21"), true, "a Saturday-working calendar");
});

test("a step on a working-day calendar moves its predecessors' targets", () => {
  const s = chain().map((x) => (x.key === "s19" ? { ...x, workingDays: true } : x));
  const t = targetDates(s, "2026-11-23"); // Monday: s19 has 1 lead day, so s18 is the Friday before
  assert.equal(t[s.find((x) => x.key === "s18")!.no], "2026-11-20");
  assert.equal(targetDates(chain(), "2026-11-23")[s.find((x) => x.key === "s18")!.no], "2026-11-22");
});

test("explicit dependencies: a step with two successors is due before the earlier one needs it", () => {
  const steps: SchedStep[] = [
    { no: 1, key: "a", leadDays: 0, dependsOn: null, critical: true },
    { no: 2, key: "b", leadDays: 5, dependsOn: 1, critical: true },
    { no: 3, key: "c", leadDays: 2, dependsOn: 1, critical: true },
    { no: 4, key: "d", leadDays: 0, dependsOn: 2, critical: true, isDispatch: true },
  ];
  const t = targetDates(steps, "2026-12-10");
  assert.equal(t[2], "2026-12-10"); assert.equal(t[4], "2026-12-10");
  assert.equal(t[1], "2026-12-05", "a feeds b, which takes 5 days");
  assert.equal(t[3], "2026-12-10", "c feeds nothing, so it is due at delivery");
});

test("a late step moves the steps that depend on it; an early one does not pull them in", () => {
  const steps = chain();
  const t = targetDates(steps, "2026-12-31");
  const key = (k: string) => steps.find((x) => x.key === k)!.no;
  const onTime = projectedDates(steps, t, { s1: t[key("s1")] }, "2026-10-01");
  assert.equal(onTime[key("s21")], "2026-12-31");
  const lateAct = projectedDates(steps, t, { s1: addLeadDays(t[key("s1")], 10) }, "2026-10-01");
  assert.equal(lateAct[key("s2")], addLeadDays(t[key("s2")], 10), "the next step moves by the same ten days");
  assert.equal(lateAct[key("s21")], addLeadDays(t[key("s21")], 10), "and so does dispatch");
  const early = projectedDates(steps, t, { s1: addLeadDays(t[key("s1")], -5) }, "2026-10-01");
  assert.equal(early[key("s21")], t[key("s21")], "finishing early does not bring the later steps forward");
  assert.equal(projectedDates(steps, t, {}, "2027-02-01")[key("s1")], "2027-02-01", "an unfinished step is never projected into the past");
  assert.equal(daysBetween("2026-12-10", "2026-12-01"), 9);
});
function addLeadDays(d: string, n: number) { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }

// ---- prediction ----
import { predictCompletion, median, type PredictInput } from "../src/index";
const base = (o: Partial<PredictInput> = {}): PredictInput => ({
  today: "2026-11-16", delivery: "2026-12-18", dispatched: false, dispatchedDate: null, totalUnits: 5000, doneUnits: 0, smv: 8, lineId: "l1", startDay: "2026-11-16", operators: 10, observedEfficiency: 60, plannedEfficiency: 60,
  samples: 5, changeoverMinutes: 0, shift: defaultShift(), fabric: { received: true, readyBy: null }, trims: { received: true, readyBy: null }, materialLeadDays: 2, finishLeadDays: 2, planProjectedDispatch: "2026-12-20", ...o,
});

test("prediction walks the remaining minutes over the shift calendar at the line's own pace", () => {
  // 5000 units x 8 min = 40 000 min; 10 people x 510 min x 60% = 3 060 per Monday to Thursday, 10 x 345 x 0.6 = 2 070 on a Friday: 13 working days of sewing, then 2 of finishing.
  const p = predictCompletion(base());
  assert.equal(p.method, "smv_rate"); assert.equal(p.confidence, "high");
  assert.equal(p.startsOn, "2026-11-16");
  // 4 days x 3060 + 1 x 2070 = 14 310 per week; 40 000 needs 2 weeks (28 620) plus 11 380 = three more full days + part of the fourth, so the sixth Thursday
  assert.ok(p.predicted! > "2026-12-01" && p.predicted! < "2026-12-18", p.predicted!);
  assert.equal(p.cause, "none"); assert.ok(p.daysLate < 0);
});

test("units already sewn shorten it, and a dispatched job reports its dispatch date", () => {
  assert.ok(predictCompletion(base({ doneUnits: 4000 })).predicted! < predictCompletion(base()).predicted!);
  const d = predictCompletion(base({ dispatched: true, dispatchedDate: "2026-12-20", delivery: "2026-12-18" }));
  assert.equal(d.method, "delivered"); assert.equal(d.daysLate, 2); assert.equal(d.predicted, "2026-12-20");
});

test("a slower line, fewer people or a changeover push the date out", () => {
  const p0 = predictCompletion(base()).predicted!;
  assert.ok(predictCompletion(base({ observedEfficiency: 40 })).predicted! > p0);
  assert.ok(predictCompletion(base({ operators: 6 })).predicted! > p0);
  assert.ok(predictCompletion(base({ changeoverMinutes: 300 })).predicted! > p0);
});

test("fabric not received pushes the start, and is named as the cause when it makes the job late", () => {
  const p = predictCompletion(base({ delivery: "2026-12-10", fabric: { received: false, readyBy: "2026-11-30" } }));
  assert.equal(p.startsOn, "2026-12-02", "two working days after the fabric is due");
  assert.equal(p.cause, "fabric"); assert.ok(p.daysLate > 0);
  assert.equal(predictCompletion(base({ delivery: "2026-12-28", fabric: { received: false, readyBy: "2026-11-30" } })).cause, "none", "late materials that still allow delivery are not a cause");
  const t = predictCompletion(base({ delivery: "2026-12-10", fabric: { received: false, readyBy: "2026-11-30" }, trims: { received: false, readyBy: "2026-12-04" } }));
  assert.equal(t.cause, "trims", "the later gate wins");
});

test("late with materials fine: a line running well below plan is the rate, otherwise capacity", () => {
  assert.equal(predictCompletion(base({ delivery: "2026-11-30", observedEfficiency: 40 })).cause, "rate");
  assert.equal(predictCompletion(base({ delivery: "2026-11-30" })).cause, "capacity");
});

test("with no line or no pace it falls back to the critical path date, and says so", () => {
  const p = predictCompletion(base({ startDay: null }));
  assert.equal(p.method, "plan"); assert.equal(p.confidence, "low"); assert.equal(p.predicted, "2026-12-20"); assert.equal(p.daysLate, 2);
  assert.equal(predictCompletion(base({ startDay: null, planProjectedDispatch: null })).method, "none");
  assert.equal(predictCompletion(base({ operators: null })).method, "plan");
});

test("confidence follows how much recent data there is, and an unknown efficiency uses the plan's", () => {
  assert.equal(predictCompletion(base({ samples: 1 })).confidence, "medium");
  const none = predictCompletion(base({ samples: 0, observedEfficiency: null }));
  assert.equal(none.confidence, "low"); assert.match(none.note, /planned efficiency/);
  assert.equal(median([3, 1, 2]), 2); assert.equal(median([1, 2, 3, 4]), 2.5); assert.equal(median([]), 0);
});

// ---- AQL ----
import { aqlPlan, newAqlPlan, aqlResult } from "../src/index";
test("AQL plan: lot size to sample size and accept numbers (ISO 2859-1 level II)", () => {
  assert.deepEqual(aqlPlan(500, 2.5), { code: "H", sample: 50, ac: 3 });
  assert.deepEqual(aqlPlan(500, 4), { code: "H", sample: 50, ac: 5 });
  assert.equal(aqlPlan(3200, 2.5).sample, 125); assert.equal(aqlPlan(3200, 2.5).ac, 7);
  assert.equal(aqlPlan(10, 2.5).sample, 10, "a tiny lot is inspected in full");
  assert.equal(aqlPlan(0, 2.5).sample, 0);
});
test("AQL audit: one sample for both levels and the result", () => {
  const p = newAqlPlan(1000);
  assert.equal(p.code, "J"); assert.equal(p.sample, 80); assert.equal(p.acMajor, 5); assert.equal(p.acMinor, 7);
  assert.equal(aqlResult(p, { critical: 0, major: 5, minor: 7 }), "pass");
  assert.equal(aqlResult(p, { critical: 0, major: 6, minor: 0 }), "fail");
  assert.equal(aqlResult(p, { critical: 0, major: 0, minor: 8 }), "fail");
  assert.equal(aqlResult(p, { critical: 1, major: 0, minor: 0 }), "fail", "any critical defect fails");
  assert.equal(aqlResult(newAqlPlan(0), { critical: 0, major: 0, minor: 0 }), "fail", "no sample, no pass");
});

// ---- Costing ----
import { calcProposal, minuteRate, bucketVariance } from "../src/index";
test("costing: minute rate and a proposal's buckets add up to the final cost", () => {
  const s = { operators: "100", daysPerMonth: "20", hoursPerDay: "8", efficiency: "60", costLines: [{ amount: "480000", period: "monthly" }] };
  assert.equal(Math.round(minuteRate(s) * 1000) / 1000, 0.833); // 480000 / (100 x 20 x 8 x 60 x 0.6)
  const p = { units: "1000", blocks: { fabric: true, trims: true, cmt: true, finance: true }, fabricRows: [{ costPerM: "50", rating: "1.2" }], shrinkage: "5", trimRows: [{ cost: "2", qty: "3" }], cmtRows: [{ smv: "10" }], rateOverride: "", rejectRate: "2", markup: "10", merchandiser: "1", financePct: "1" };
  const c = calcProposal(p, s);
  assert.equal(Math.round(c.fabric * 100) / 100, 63); assert.equal(c.trims, 6);
  assert.equal(Math.round(c.cmt * 100) / 100, 8.33);
  assert.ok(Math.abs(c.subtotal - (c.fabric + c.trims + c.cmt)) < 1e-9);
  assert.ok(Math.abs(c.finalCost - (c.totalCost + c.merch + c.finance)) < 1e-9);
  assert.equal(c.merch, 1);
});
test("costing: a bucket with no actual is not a saving; variance is costed less actual", () => {
  const none = bucketVariance("fabric", 1000, null);
  assert.equal(none.captured, false); assert.equal(none.variance, null);
  const v = bucketVariance("fabric", 1000, 1150, { costedQty: 100, actualQty: 115, costedPrice: 10, actualPrice: 10 });
  assert.equal(v.variance, -150); assert.equal(v.causeKind, "quantity");
  const pr = bucketVariance("trims", 500, 560, { costedQty: 100, actualQty: 100, costedPrice: 5, actualPrice: 5.6 });
  assert.equal(pr.variance, -60); assert.equal(pr.causeKind, "price");
  const cm = bucketVariance("cmt", 800, 1000, { stdMinutes: 600, actualMinutes: 750, lostMinutes: 40, topLostReason: "Waiting for work" });
  assert.equal(cm.causeKind, "efficiency"); assert.ok(/150 minutes over standard/.test(cm.cause) && /Waiting for work/.test(cm.cause));
  assert.equal(bucketVariance("cmt", 800, 800).cause, "On costing");
});

// ---- dynamic shifts: weekends, rotations, night shifts, two shifts a day ----
const night = (): Pattern => normalisePattern({ id: "night", name: "Night", breaks: [{ label: "Meal", start: "01:00", end: "01:30" }], slots: [
  { id: "s1", label: "22:00", start: "22:00", end: "23:00", minutes: 0, shift: "Night" }, { id: "s2", label: "23:00", start: "23:00", end: "00:00", minutes: 0, shift: "Night" },
  { id: "s3", label: "00:00", start: "00:00", end: "01:00", minutes: 0, shift: "Night" }, { id: "s4", label: "01:00", start: "01:00", end: "02:00", minutes: 0, shift: "Night" },
  { id: "s5", label: "02:00", start: "02:00", end: "06:00", minutes: 0, shift: "Night" }] });

test("a slot that ends before it starts runs past midnight and breaks after midnight count", () => {
  assert.equal(netSlotMinutes("23:00", "00:00", []), 60);
  assert.equal(netSlotMinutes("22:00", "06:00", []), 480);
  assert.equal(netSlotMinutes("01:00", "02:00", [{ label: "Meal", start: "01:00", end: "01:30" }]), 30);
  assert.equal(netSlotMinutes("23:30", "00:30", [{ label: "Meal", start: "23:50", end: "00:10" }]), 40);
  assert.equal(netSlotMinutes("08:00", "08:00", []), 0);
});
test("a night pattern is valid and sits on one line of minutes that runs past 1440", () => {
  const n = night();
  assert.deepEqual(validatePattern(n), []);
  assert.equal(n.slots.reduce((a, s) => a + s.minutes, 0), 450);
  const sp = slotSpans(n.slots);
  assert.equal(sp[0].start, 1320); assert.equal(sp[1].end, 1440); assert.equal(sp[4].end, 1800);
});
test("slots in the wrong order or more than 24 hours are refused; s10 to s24 are allowed", () => {
  const p = defaultShift().patterns[0];
  const bad = { ...p, slots: [p.slots[0], { ...p.slots[1], start: "07:30", end: "08:30" }] };
  assert.ok(validatePattern(bad).some((e) => /starts before the slot/.test(e)));
  const long = normalisePattern({ id: "x", name: "Long", breaks: [], slots: [{ id: "s1", label: "06:00", start: "06:00", end: "20:00", minutes: 0 }, { id: "s2", label: "20:00", start: "20:00", end: "08:00", minutes: 0 }] });
  assert.ok(validatePattern(long).some((e) => /24 hours/.test(e)));
  const many = normalisePattern({ id: "m", name: "Two shifts", breaks: [], slots: Array.from({ length: 16 }, (_, i) => ({ id: "s" + (i + 1), label: "", start: String(6 + i).padStart(2, "0") + ":00", end: String(7 + i).padStart(2, "0") + ":00", minutes: 0 })) });
  assert.deepEqual(validatePattern(many), []);
  assert.equal(many.slots.reduce((a, s) => a + s.minutes, 0), 960);
  assert.ok(validatePattern({ ...p, slots: [{ ...p.slots[0], id: "s25" }] }).some((e) => /s1 to s24/.test(e)));
});
test("the week can work weekends", () => {
  const s = defaultShift();
  s.week.sat = "friday"; s.week.sun = "friday";
  assert.equal(shiftFor(s, SAT).working, true);
  assert.equal(shiftFor(s, "2026-11-22").shiftMinutes, 345);
  assert.deepEqual(validateShift(s), []);
});
test("a rotation of four on, four off repeats and a second line can start four days later", () => {
  const s = defaultShift();
  const c = cyclePreset(4, 4, "standard", MON, "Crew A");
  assert.deepEqual(c.days, ["standard", "standard", "standard", "standard", "", "", "", ""]);
  s.cycle = c;
  assert.equal(shiftFor(s, MON).working, true);
  assert.equal(shiftFor(s, "2026-11-19").working, true);
  assert.equal(shiftFor(s, "2026-11-20").working, false, "a Friday that is a day off in the rotation");
  assert.equal(shiftFor(s, "2026-11-20").reason, "closed");
  assert.equal(shiftFor(s, "2026-11-24").working, true, "the second block starts on the 9th day");
  assert.equal(shiftFor(s, "2026-11-14").working, false, "before the anchor the cycle runs backwards");
  assert.equal(cycleDay(c, "2026-11-15"), "", "the day before the anchor is the last day off of the cycle");
});
test("a line's own rotation beats the factory week; holidays and one-off days beat both", () => {
  const s = defaultShift();
  s.lineOverrides = { l2: { cycle: cyclePreset(2, 2, "standard", MON) } };
  assert.equal(shiftFor(s, MON, "l2").working, true);
  assert.equal(shiftFor(s, "2026-11-18", "l2").working, false, "Wednesday is off in the line's rotation");
  assert.equal(shiftFor(s, "2026-11-18", "l1").working, true, "other lines keep the factory week");
  assert.equal(shiftFor(s, "2026-11-22", "l2").working, false, "Sunday is the third day of the line cycle");
  s.lineOverrides.l2.cycle = cyclePreset(2, 2, "standard", MON);
  s.holidays = [MON];
  assert.equal(shiftFor(s, MON, "l2").working, false);
  s.dayOverrides = { [MON]: "friday" };
  assert.equal(shiftFor(s, MON, "l2").shiftMinutes, 345);
  const bad: ShiftConfig = { ...defaultShift(), cycle: { anchor: "x", days: ["nope", ""] } };
  assert.ok(validateShift(bad).length >= 2);
  assert.ok(validateShift({ ...defaultShift(), cycle: { anchor: MON, days: ["", ""] } }).some((e) => /at least one working day/.test(e)));
});
test("a night shift belongs to the day it starts: after midnight it is still yesterday's production day", () => {
  const s = defaultShift();
  s.patterns.push(night());
  s.week = { mon: "night", tue: "night", wed: "night", thu: "night", fri: "", sat: "", sun: "" };
  const r = shiftFor(s, MON);
  assert.equal(r.startMinute, 1320); assert.equal(r.endMinute, 1800);
  assert.equal(productionDay(s, "2026-11-17", 30, ""), MON, "00:30 on Tuesday is Monday's night shift");
  assert.equal(productionDay(s, "2026-11-17", 6 * 60 + 30, ""), MON, "half an hour after the shift: still Monday, so the end of shift can be filled in");
  assert.equal(productionDay(s, "2026-11-17", 8 * 60, ""), "2026-11-17");
  assert.deepEqual(activeAt(s, "2026-11-17", 90, ""), { day: MON, slotId: "s4", shiftName: "Night" });
  assert.equal(activeAt(s, MON, 23 * 60 + 10, "").slotId, "s2");
  assert.equal(activeAt(s, "2026-11-17", 7 * 60, "").slotId, null);
  assert.equal(productionDay(s, "2026-11-21", 60, ""), "2026-11-21", "Friday has no night shift, so Saturday 01:00 is Saturday");
});
