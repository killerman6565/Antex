import test from "node:test";
import assert from "node:assert/strict";
import { swapSavings, noneLater, counterDriftPct, overStopM, machineCapacityM, shareOfCapacity, poText, wholeWeeks, onTimeShare, changeoverSize, changeoverSplit, changeoverLate, plannedChangeover, readinessPct, learnedGpm, readNumber, readPaste, pieceLenFromText, metresOfPieces, piecesOf, targetGrossG, metresFromGross, weightCheck, rejectMetres, yarnKg, rateFromStopwatch, measuredRate, durationMin, chooseRate, addWorkingMinutes, workStart, workingMinutesBetween, saDay, planStatus, uptimePct, overproduction, rejectPct, minuteRate, pointValue, stockState, splitMetres, lineSuffix, lineSettled, lineRisk, runMinutes, median, chooseRate as pickRate, shiftOf, actualTime, bookingCheck, minuteRates, weekMinutes, weightFor, shiftWindow, pickTarget, judge, cordCodeFromLace, cordMetres, cordLate, matchSage, nameKey, readSageList, orderSummary } from "../src/antex";

const cal = { minutesPerDay: 552, workDays: 5, dayStart: "07:00" };

test("packing weights", () => {
  assert.equal(targetGrossG(1000, 12.5, 250), 12750);            // 1,000 m at 12.5 g/m plus a 250 g spool
  assert.equal(metresFromGross(12750, 250, 12.5), 1000);          // and back again
  assert.equal(weightCheck(12750, 1000, 12.5, 250, 1).status, "ok");
  assert.equal(weightCheck(12000, 1000, 12.5, 250, 1).status, "low");
  assert.equal(weightCheck(13000, 1000, 12.5, 250, 1).status, "high");
  assert.equal(weightCheck(null, 1000, 12.5, 250, 1).status, "none");
  assert.equal(rejectMetres(2, 10), 200);                         // 2 kg of 10 g/m tape is 200 m
  assert.equal(Math.round(yarnKg(1000, 12.5, 5) * 100) / 100, 13.13);
});

test("run rates and durations", () => {
  assert.equal(rateFromStopwatch(120, 10), 5);                    // 10 m in two minutes
  assert.equal(measuredRate(900, 100, 3), 3);                     // 900 m, 100 minutes, three heads
  assert.equal(Math.round(durationMin(1700, 5, 1, 85)), 400);     // 1,700 m at 5 m/min is 340 run minutes, 400 planned at 85%
  assert.equal(chooseRate({ rate: 4.2, runs: 5 }, 5, 3).source, "measured");
  assert.equal(chooseRate({ rate: 4.2, runs: 1 }, 5, 3).source, "product");
  assert.equal(chooseRate(null, null, 3).source, "default");
});

test("machine calendar skips evenings and weekends", () => {
  // Thursday 10 December 2026, 07:00 SA = 05:00 UTC. 552 minutes is a whole day, so +552 ends at 16:12 SA the same day, +553 rolls to Friday.
  const thu = new Date("2026-12-10T05:00:00Z");
  assert.equal(addWorkingMinutes(thu, 552, cal).toISOString(), "2026-12-10T14:12:00.000Z");
  assert.equal(addWorkingMinutes(thu, 553, cal).toISOString(), "2026-12-11T05:01:00.000Z");
  // Friday afternoon plus a day lands on Monday
  const fri = new Date("2026-12-11T05:00:00Z");
  assert.equal(saDay(addWorkingMinutes(fri, 552 + 1, cal)), "2026-12-14");
  assert.equal(workStart(new Date("2026-12-12T08:00:00Z"), cal).toISOString(), "2026-12-14T05:00:00.000Z"); // Saturday morning waits for Monday 07:00
  assert.equal(workingMinutesBetween(thu, new Date("2026-12-14T05:00:00Z"), cal), 1104);                // Thursday and Friday
});

test("prediction", () => {
  const f = new Date("2026-12-10T10:00:00Z");
  assert.equal(planStatus(f, "2026-12-20", 1, 1), "on_track");
  assert.equal(planStatus(f, "2026-12-12", 1, 1), "at_risk");
  assert.equal(planStatus(f, "2026-12-10", 1, 1), "late");
  assert.equal(planStatus(null, "2026-12-10"), "no_date");
});

test("figures", () => {
  assert.equal(uptimePct(420, 552), 76.1);
  assert.equal(uptimePct(420, 600, 48), 76.1);                    // management stop minutes leave the base
  assert.deepEqual(overproduction(1000, 1080), { overM: 80, overPct: 8 });
  assert.equal(rejectPct(5, 1000), 0.5);                        // 5 kg rejected out of 1,000 kg made
  // Antex: R15,957,470 a year over 47 machines x 2,490 min x 48 weeks at 85% is R3.342 a minute; one point is about R187,735
  const rate = minuteRate(15957470, 47, 2490, 48, 85);
  assert.equal(Math.round(rate * 1000) / 1000, 3.342);
  assert.equal(Math.round(pointValue(47, 2490, 48, rate)), 187735);
  assert.equal(stockState(10, 20, 100), "below_min");
  assert.equal(stockState(150, 20, 100), "above_max");
  assert.equal(stockState(50, 20, 100), "ok");
  assert.equal(stockState(50), "none");
  assert.deepEqual(splitMetres(1000, 3), [333, 333, 334]);
  assert.equal(lineSuffix(2, 1), "2-1");
});

import { placeAroundBlocks, runningHours, serviceState } from "../src/antex";
test("planned stops move work, running hours count once", () => {
  // Monday 2026-12-14 07:00 SA = 05:00 UTC. A 2 h service from 08:00 to 10:00 SA pushes a 3 h job (1 h before, 2 h after) to end at 12:00 SA.
  const mon = new Date("2026-12-14T05:00:00Z"), block = { from: new Date("2026-12-14T06:00:00Z"), to: new Date("2026-12-14T08:00:00Z") };
  const p = placeAroundBlocks(mon, 180, cal, [block]);
  assert.equal(p.start.toISOString(), mon.toISOString());
  assert.equal(p.end.toISOString(), "2026-12-14T10:00:00.000Z");
  // a block that covers the start moves the start
  assert.equal(placeAroundBlocks(mon, 60, cal, [{ from: new Date("2026-12-14T04:00:00Z"), to: block.to }]).start.toISOString(), "2026-12-14T08:00:00.000Z");
  // no blocks: same as plain working minutes
  assert.equal(placeAroundBlocks(mon, 60, cal, []).end.toISOString(), addWorkingMinutes(mon, 60, cal).toISOString());
  const h = (s: string) => new Date("2026-12-14T" + s + ":00Z");
  // two heads overlapping 05:00-07:00 and 06:00-08:00 count 3 h, a 1 h stop inside takes it to 2 h
  assert.equal(runningHours([{ from: h("05:00"), to: h("07:00") }, { from: h("06:00"), to: h("08:00") }], [], h("00:00"), h("23:00")), 3);
  assert.equal(runningHours([{ from: h("05:00"), to: h("07:00") }, { from: h("06:00"), to: h("08:00") }], [{ from: h("06:00"), to: h("07:00") }], h("00:00"), h("23:00")), 2);
  assert.equal(serviceState(95, 100), "soon"); assert.equal(serviceState(100, 100), "overdue"); assert.equal(serviceState(10, 100), "ok");
});

import { daysOfCover, metreCost, marginPct, deliveryScore, weekStats, yarnBalance, sumBalances } from "../src/antex";
test("materials and costing", () => {
  assert.equal(daysOfCover(100, 25), 4); assert.equal(daysOfCover(-5, 10), 0); assert.equal(daysOfCover(100, 0), null);
  // 2 kg per 100 m at R80 a kg with a 5% allowance is R1.68 a metre; a metre takes 0.25 minutes at R3.342
  const c = metreCost([{ kgPer100m: 2, pricePerKg: 80 }, { kgPer100m: 1, pricePerKg: null }], 5, 0.25, 3.342);
  assert.equal(c.yarn, 1.68); assert.equal(c.machine, 0.8355); assert.equal(c.total, 2.5155); assert.equal(c.missing, 1);
  assert.equal(marginPct(10, 7.5), 25); assert.equal(marginPct(0, 5), null);
  assert.deepEqual(deliveryScore("2026-12-10", "2026-12-12", 100, 99), { daysLate: 2, onTime: false, inFull: true });
  assert.deepEqual(deliveryScore("2026-12-10", "2026-12-09", 100, 90), { daysLate: 0, onTime: true, inFull: false });
  assert.deepEqual(deliveryScore(null, "2026-12-09", 100, 100), { daysLate: 0, onTime: true, inFull: true });
});

test("a line is finished within the tolerance, or closed short", () => {
  assert.equal(lineSettled(1000, 980, 2), true);
  assert.equal(lineSettled(1000, 979, 2), false);
  assert.equal(lineSettled(1000, 0, 2), false);
  assert.equal(lineSettled(1000, 0, 2, true), true);
  assert.equal(lineSettled(0, 0, 2), false);
});

test("past the due date and not fully sent is late, whatever the stage", () => {
  const base = { settled: false, packed: false, due: "2026-12-10", today: "2026-12-11", finish: null };
  assert.equal(lineRisk(base), "late");
  assert.equal(lineRisk({ ...base, packed: true }), "late");               // packed and still on the floor after the date
  assert.equal(lineRisk({ ...base, settled: true }), "on_track");
  assert.equal(lineRisk({ ...base, due: "2026-12-11", packed: true }), "on_track"); // due today, packed
  assert.equal(lineRisk({ ...base, due: null }), "no_date");
  assert.equal(lineRisk({ ...base, due: "2026-12-20", finish: new Date("2026-12-12T10:00:00+02:00") }), "on_track");
});

test("run minutes leave out nights, weekends and stops", () => {
  const knit = { minutesPerDay: 498, workDays: 5, dayStart: "07:00" };
  const at = (d: string, t: string) => new Date("2026-12-" + d + "T" + t + ":00+02:00");
  assert.equal(runMinutes({ start: at("01", "07:00"), end: at("02", "15:18") }, [], knit), 996);   // a night between
  assert.equal(runMinutes({ start: at("04", "07:00"), end: at("07", "15:18") }, [], knit), 996);   // a weekend between
  assert.equal(runMinutes({ start: at("01", "07:00"), end: at("02", "15:18") }, [{ start: at("01", "14:18"), end: at("02", "08:00") }], knit), 876); // a stop across the end of the shift: 60 + 60 min
  assert.equal(runMinutes({ start: at("01", "07:00"), end: at("01", "15:18") }, [{ start: at("01", "08:00"), end: at("01", "09:00"), share: 1 / 8 }], knit), 490.5); // one head of eight
  assert.equal(runMinutes({ start: at("01", "07:00"), end: at("01", "15:18") }, [{ start: at("01", "08:00"), end: at("01", "09:00") }, { start: at("01", "08:00"), end: at("01", "09:00"), share: 1 / 8 }], knit), 438); // not twice
  assert.equal(runMinutes({ start: at("05", "07:00"), end: at("05", "09:00") }, [], knit), 120);   // Saturday overtime still took two hours
  assert.equal(runMinutes({ start: at("05", "07:00"), end: at("05", "09:00") }, [], knit, "ignore"), 0);
});

test("a measured speed far from the product's own waits to be accepted", () => {
  assert.equal(median([6, 3, 6.2]), 6);
  assert.equal(median([4, 6]), 5);
  assert.equal(median([]), null);
  assert.deepEqual(pickRate({ rate: 13, runs: 5 }, 6, 3), { rate: 6, source: "product" });
  assert.deepEqual(pickRate({ rate: 13, runs: 5, accepted: true }, 6, 3), { rate: 13, source: "measured" });
  assert.deepEqual(pickRate({ rate: 7, runs: 5 }, 6, 3), { rate: 7, source: "measured" });
});

test("closed days, short days, two shifts, night shifts and shutdowns", () => {
  const at = (d: string, t: string) => new Date(d + "T" + t + ":00+02:00");
  const base = { minutesPerDay: 552, workDays: 5, dayStart: "07:00" };
  // Monday 4 January 2027 closed: work starts on Tuesday
  const closed = { ...base, special: { "2027-01-04": { kind: "closed" as const } } };
  assert.equal(workStart(at("2027-01-04", "08:00"), closed).toISOString(), at("2027-01-05", "07:00").toISOString());
  assert.equal(workingMinutesBetween(at("2027-01-04", "00:00"), at("2027-01-05", "23:00"), closed), 552);
  // two shifts
  const two = { ...base, shifts: [shiftOf({ start: "06:00", end: "14:00" }), shiftOf({ start: "14:00", end: "22:00", breakMin: 30 })] };
  assert.equal(workingMinutesBetween(at("2027-01-05", "00:00"), at("2027-01-05", "23:59"), two), 480 + 450);
  // a night shift over midnight, Monday to Friday
  const night = { ...base, shifts: [shiftOf({ start: "22:00", end: "06:00" })] };
  assert.equal(workStart(at("2027-01-06", "01:00"), night).toISOString(), at("2027-01-06", "01:00").toISOString()); // Tuesday's night shift is still running
  assert.equal(addWorkingMinutes(at("2027-01-05", "22:00"), 480 + 60, night).toISOString(), at("2027-01-06", "23:00").toISOString());
  // a short day and an extra Saturday
  const odd = { ...base, special: { "2027-01-05": { kind: "short" as const, minutes: 300 }, "2027-01-09": { kind: "extra" as const } } };
  assert.equal(workingMinutesBetween(at("2027-01-05", "00:00"), at("2027-01-05", "23:59"), odd), 300);
  assert.equal(workingMinutesBetween(at("2027-01-09", "00:00"), at("2027-01-09", "23:59"), odd), 552);
  // a shutdown: a job placed on 15 December with a shutdown to 11 January finishes in January
  const special: Record<string, { kind: "closed" }> = {};
  for (let d = Date.parse("2026-12-16"); d <= Date.parse("2027-01-11"); d += 86400000) special[new Date(d).toISOString().slice(0, 10)] = { kind: "closed" };
  assert.equal(addWorkingMinutes(at("2026-12-15", "07:00"), 1000, { ...base, special }).toISOString(), at("2027-01-12", "14:28").toISOString());
});

test("a queued save gets the time it was pressed, whatever the tablet clock says", () => {
  const now = new Date("2027-01-12T10:00:00Z"), wrongClock = Date.parse("2020-05-05T00:00:00Z");
  assert.equal((actualTime(now, wrongClock - 40 * 60000, wrongClock) as Date).toISOString(), "2027-01-12T09:20:00.000Z");
  assert.equal(actualTime(now, wrongClock - 25 * 3600000, wrongClock), "too_old");
  assert.equal(actualTime(now, wrongClock + 3600000, wrongClock), "future");
});

test("an impossible booking is asked about, then refused", () => {
  assert.equal(bookingCheck(1000, 552, 4, 1).verdict, "ok");
  assert.equal(bookingCheck(9600, 60, 4, 1).verdict, "refuse");       // 40 hours of work in one hour
  assert.equal(bookingCheck(9600, 60, 4, 1).hours, 40);
  assert.equal(bookingCheck(1000, 60, 4, 1).verdict, "ask");
});

test("the minute rate is worked out from the yearly cost and the machines ticked for it", () => {
  const knit = Array.from({ length: 47 }, (_, i) => ({ code: "K" + i, dept: "knitting", counted: true, weekMinutes: 2490 }));
  const r = minuteRates({ yearlyCost: 15957470, weeks: 48, effPct: 85, machines: [...knit, { code: "W1", dept: "weaving", counted: false, weekMinutes: 2760 }] });
  assert.equal(Math.round(r.machine("K0")! * 1000) / 1000, 3.342);
  assert.equal(Math.round(r.pointYear), 187735);                  // the proposal's figure
  assert.equal(Math.round(r.pointWeek * 48), 187735);             // a week x weeks is a year
  assert.equal(r.machine("W1"), null);                            // not ticked: no rate, not a borrowed one
  assert.equal(r.dept("weaving"), null);
  assert.equal(r.counted, 47);
});

test("a department with its own yearly cost has its own rate", () => {
  const ms = [{ code: "K1", dept: "knitting", counted: true, weekMinutes: 1000 }, { code: "W1", dept: "weaving", counted: true, weekMinutes: 2000 }];
  const r = minuteRates({ yearlyCost: 100000, weeks: 50, effPct: 100, ownCost: { weaving: 300000 }, machines: ms });
  assert.equal(r.machine("K1"), 2);                               // 100,000 / (1,000 x 50)
  assert.equal(r.machine("W1"), 3);                               // 300,000 / (2,000 x 50)
  assert.equal(r.pointYear, 4000);                                // 1% of each cost
  assert.equal(minuteRates({ yearlyCost: 100000, weeks: 50, effPct: 100, machines: [] }).shared, null);
});

test("minutes in an ordinary week", () => {
  assert.equal(weekMinutes({ minutesPerDay: 498, workDays: 5, dayStart: "07:00", special: { "2026-01-07": { kind: "closed" } } }), 2490);
});

test("one order of choice for the weight a metre", () => {
  assert.equal(weightFor(12, 11, 10), 12);      // this run's sample
  assert.equal(weightFor(null, "11", 10), 11);  // then the order line
  assert.equal(weightFor(0, null, 10), 10);     // then the product
  assert.equal(weightFor(null, undefined, 0), null);
});

test("day and night shift reports split the day with nothing counted twice", () => {
  const two = { minutesPerDay: 600, workDays: 5, dayStart: "06:00", shifts: [shiftOf({ start: "06:00", end: "16:00" }), shiftOf({ start: "18:00", end: "04:00" })] };
  const d = shiftWindow("2026-06-01", two, "day"), n = shiftWindow("2026-06-01", two, "night"), all = shiftWindow("2026-06-01", two);
  assert.equal(d.from.toISOString(), "2026-06-01T04:00:00.000Z");   // 06:00 in South Africa
  assert.equal(d.to.getTime(), n.from.getTime());
  assert.equal(n.from.toISOString(), "2026-06-01T16:00:00.000Z");   // 18:00
  assert.equal(all.from.getTime(), d.from.getTime()); assert.equal(all.to.getTime(), n.to.getTime());
  assert.equal(all.to.getTime() - all.from.getTime(), 86400000);
  assert.equal(shiftWindow("2026-06-01", cal, "night").from.toISOString(), "2026-06-01T17:00:00.000Z");   // one shift from 07:00: night is from 19:00
});

test("the closest target that had started by that day wins", () => {
  const row = (scope: string, key: string, value: number | null, from: string) => ({ kind: "reject_pct", scope, key, value, warn: null, from, est: true });
  const rows = [row("factory", "", 2, "2000-01-01"), row("dept", "knitting", 0.5, "2000-01-01"), row("dept", "knitting", 0.8, "2026-06-01"), row("machine", "KM1", 1.5, "2026-03-01"), row("machine", "KM1", null, "2026-07-01")];
  const at = (day: string, machine?: string, dept = "knitting") => pickTarget(rows, "reject_pct", { machine, dept }, day)?.value ?? null;
  assert.equal(at("2026-05-31"), 0.5);            // last month keeps last month's target
  assert.equal(at("2026-06-01"), 0.8);
  assert.equal(at("2026-04-01", "KM1"), 1.5);     // the machine's own
  assert.equal(at("2026-02-01", "KM1"), 0.5);     // not started yet: the department's
  assert.equal(at("2026-07-02", "KM1"), 0.8);     // taken off again: back to the department's
  assert.equal(at("2026-07-02", undefined, "weaving"), 2);
  assert.equal(pickTarget(rows, "waste_pct", {}, "2026-07-02"), null);
});

test("good, amber or red against a target", () => {
  const up = { value: 85, warn: 75 }, rej = { value: 0.5, warn: null };
  assert.deepEqual([90, 80, 70].map((x) => judge(x, up, true)), ["good", "warn", "bad"]);
  assert.deepEqual([0.4, 0.6].map((x) => judge(x, rej, false)), ["good", "bad"]);
  assert.equal(judge(null, up, true), null);
  assert.equal(judge(50, null, true), null);
});


test("what was really done: the middle week and the best quarter, the right way up", () => {
  assert.deepEqual(weekStats([60, null, 80, 70, 90], true), { n: 4, middle: 75, best: 90 }); // higher is better: the best quarter of 4 weeks is the best week
  assert.deepEqual(weekStats([0.9, 0.4, 0.6, 0.5, 0.7, 0.8, 1.2, 0.3], false), { n: 8, middle: 0.65, best: 0.4 }); // lower is better
  assert.deepEqual(weekStats([null, null], true), { n: 0, middle: null, best: null });
});

test("yarn balance: 100 issued, 10 returned, 85 packed, 2 rejected, 1 waste is 5.6% with 2 kg not explained", () => {
  const b = yarnBalance({ issuedKg: 100, returnedKg: 10, goodKg: 85, rejectKg: 2, wasteKg: 1 });
  assert.equal(b.netKg, 90); assert.equal(b.unexplainedKg, 2); assert.equal(b.lossKg, 5); assert.equal(b.pct, 5.6); assert.equal(b.moreOut, false);
});
test("yarn balance never shows a negative: more out than in gives no percent, a little over is rounding", () => {
  assert.equal(yarnBalance({ issuedKg: 50, returnedKg: 0, goodKg: 60, rejectKg: 0, wasteKg: 0 }).pct, null);
  assert.equal(yarnBalance({ issuedKg: 50, returnedKg: 0, goodKg: 60, rejectKg: 0, wasteKg: 0 }).moreOut, true);
  const near = yarnBalance({ issuedKg: 100, returnedKg: 0, goodKg: 101, rejectKg: 0, wasteKg: 0 }); assert.equal(near.unexplainedKg, 0); assert.equal(near.pct, 0); assert.equal(near.moreOut, false);
  assert.equal(yarnBalance({ issuedKg: 0, returnedKg: 0, goodKg: 0, rejectKg: 0, wasteKg: 0 }).pct, null);
});
test("yarn balances add up, leaving out the ones that cannot be right", () => {
  const a = yarnBalance({ issuedKg: 100, returnedKg: 10, goodKg: 85, rejectKg: 2, wasteKg: 1 }), bad = yarnBalance({ issuedKg: 50, returnedKg: 0, goodKg: 60, rejectKg: 0, wasteKg: 0 });
  const s = sumBalances([a, bad, a]); assert.equal(s.netKg, 180); assert.equal(s.lossKg, 10); assert.equal(s.pct, 5.6);
});

test("changeover: waiting and setting up, working minutes only, breakdowns out", () => {
  const at = (s: string) => new Date("2026-12-" + s + "+02:00");
  // finished Thursday 14:00, set-up started 14:20, first metre 15:05: 20 waiting and 45 setting up
  assert.deepEqual(changeoverSplit({ from: at("10T14:00:00"), setupAt: at("10T14:20:00"), firstGoodAt: at("10T15:05:00") }, cal), { waitingMin: 20, setupMin: 45, totalMin: 65 });
  // over a night (the day ends 16:12): 12 minutes left on Thursday, then 8 on Friday before set-up starts at 07:08
  assert.deepEqual(changeoverSplit({ from: at("10T16:00:00"), setupAt: at("11T07:08:00"), firstGoodAt: at("11T07:53:00") }, cal), { waitingMin: 20, setupMin: 45, totalMin: 65 });
  // a 15 minute breakdown while setting up, logged twice over (stop and breakdown), comes out once
  const bd = [{ from: at("10T14:30:00"), to: at("10T14:45:00") }, { from: at("10T14:35:00"), to: at("10T14:40:00") }];
  assert.deepEqual(changeoverSplit({ from: at("10T14:00:00"), setupAt: at("10T14:20:00"), firstGoodAt: at("10T15:05:00"), breakdowns: bd }, cal), { waitingMin: 20, setupMin: 30, totalMin: 50 });
  // nobody recorded the start of the set-up: only the total can be said
  assert.deepEqual(changeoverSplit({ from: at("10T14:00:00"), setupAt: null, firstGoodAt: at("10T15:05:00") }, cal), { waitingMin: null, setupMin: null, totalMin: 65 });
});

test("changeover size and when to ask why", () => {
  const a = { code: "A", family: "Elastic", widthMm: 20 };
  assert.equal(changeoverSize(a, a), "restart");
  assert.equal(changeoverSize(a, { code: "B", family: "Elastic", widthMm: 20 }), "small");
  assert.equal(changeoverSize(a, { code: "C", family: "Elastic", widthMm: 40 }), "medium");
  assert.equal(changeoverSize(a, { code: "D", family: "Tape", widthMm: 20 }), "big");
  assert.equal(changeoverSize({ code: "E" }, { code: "F" }), "big");
  assert.equal(changeoverLate(90, 60), false);
  assert.equal(changeoverLate(91, 60), true);
  assert.equal(changeoverLate(500, null), false);
});

test("the plan learns from the last changeovers of the same size", () => {
  assert.deepEqual(plannedChangeover([], 60), { minutes: 60, n: 0, from: "usual" });
  assert.deepEqual(plannedChangeover([40, 40], 60), { minutes: 60, n: 2, from: "usual" });
  assert.deepEqual(plannedChangeover([40, 40, 40], 60), { minutes: 40, n: 3, from: "history" });
  // only the last ten count, and one bad one cannot move the middle
  assert.deepEqual(plannedChangeover([45, 40, 500, 45, 45, 45, 45, 45, 45, 45, 1, 1, 1, 1], 60), { minutes: 45, n: 10, from: "history" });
});

test("how much the app knows, and grams a metre from weighed packs", () => {
  assert.equal(readinessPct([]), null);
  assert.equal(readinessPct([{ have: 0, of: 10 }]), 0);
  assert.equal(readinessPct([{ have: 5, of: 10 }, { have: 10, of: 10 }]), 75);
  assert.equal(readinessPct([{ have: 199, of: 200 }]), 99); // never says 100 until it is
  assert.equal(learnedGpm([]), null);
  assert.deepEqual(learnedGpm([7.82, 7.8]), { gpm: 7.81, packs: 2, agree: false });
  assert.deepEqual(learnedGpm([7.82, 7.8, 7.9, 12]), { gpm: 7.86, packs: 4, agree: true });
  assert.equal(learnedGpm([7.8, 9, 7.8])!.agree, false);
});

test("numbers and lists pasted from Excel", () => {
  assert.equal(readNumber("2,5"), 2.5);
  assert.equal(readNumber("1 000"), 1000);
  assert.equal(readNumber("R 1 234,50"), 1234.5);
  assert.equal(typeof readNumber("1,500"), "string"); // could be 1500 or 1.5: ask
  assert.equal(typeof readNumber("about 7"), "string");
  const p = readPaste("Code\tGrams a metre\tSpeed\tColour\nAB1\t7,82\t\tred\n\nCD2\t\t3.5\t");
  assert.deepEqual(p.rows, [{ line: 2, cells: { code: "AB1", pieceWeightGpm: "7,82" } }, { line: 4, cells: { code: "CD2", runRateMpm: "3.5" } }]);
  assert.deepEqual(p.ignored, ["Colour"]);
  assert.deepEqual(readPaste('code;price\n"A;1";1 000,50').rows[0].cells, { code: "A;1", pricePerM: "1 000,50" });
  assert.equal(readPaste("code,speed\nA,2.5").rows[0].cells.runRateMpm, "2.5");
  assert.ok(readPaste("A\t2").problem);
  assert.ok(readPaste("code\tname\nA\tB").problem);
  assert.equal(readPaste("material\tprice per kg\nY1\t80").problem, undefined);
});

test("pieces and cord metres", () => {
  assert.equal(pieceLenFromText("BCTRO16008OWGMT - 140CM"), 140);
  assert.equal(pieceLenFromText("TASSELS - 75 cm"), 75);
  assert.equal(pieceLenFromText("38mm PP Webbing Black"), null);
  assert.equal(pieceLenFromText("2.5CM tape"), null);
  assert.equal(metresOfPieces(1000, 145), 1450);
  assert.equal(piecesOf(1450, 145), 1000);
  assert.equal(piecesOf(metresOfPieces(999, 127), 127), 999);
});


test("the cord code behind a lace", () => {
  assert.equal(cordCodeFromLace("BCTFL32010PEACH - 145CM"), "BCTFL32010PEACH");
  assert.equal(cordCodeFromLace("BCCAC32008CBLKBMBT120 -120CM"), "BCCAC32008CBLKBMBT120");
  assert.equal(cordCodeFromLace("BCFLA21015BLK-120cm"), "BCFLA21015BLK");
  assert.equal(cordCodeFromLace("BCTFL32010BLK"), "");
});
test("cord needed for laces, and when the cord is late", () => {
  assert.equal(cordMetres(1450, 1), 1450);
  assert.equal(cordMetres(1450, 1.02), 1479);
  assert.equal(cordMetres(100, 0), 100);
  const today = "2026-12-30";
  assert.equal(cordLate({ done: false, due: "2026-12-29", end: null, today }), true);
  assert.equal(cordLate({ done: false, due: "2027-01-05", end: "2027-01-08", today }), true);
  assert.equal(cordLate({ done: false, due: "2027-01-05", end: "2027-01-04", today }), false);
  assert.equal(cordLate({ done: false, due: "2027-01-05", end: null, today }), false);
  assert.equal(cordLate({ done: true, due: "2026-12-01", end: null, today }), false);
});

test("a Sage list is read with or without its heading row", () => {
  assert.deepEqual(readSageList("Account Code\tAccount Name\nAC01\tAcme (Pty) Ltd\n\nAC02\tBeta").rows.map((r) => [r.code, r.name]), [["AC01", "Acme (Pty) Ltd"], ["AC02", "Beta"]]);
  assert.deepEqual(readSageList('AC01,"Acme, Durban"').rows.map((r) => [r.code, r.name]), [["AC01", "Acme, Durban"]]);
  assert.ok(readSageList("Name,Balance\nAcme,1").problem);
  assert.ok(readSageList("").problem);
});

test("matching to Sage: code, then the same name, then names a person has to accept", () => {
  assert.equal(nameKey("The Acme & Co. (Pty) Ltd."), "ACME AND CO");
  const ours = [{ key: "1", name: "Sample Textiles (Pty) Ltd" }, { key: "2", name: "Sample Clothing" }, { key: "3", name: "Sample Uniforms Durban" }, { key: "4", name: "Nothing Like It" }, { key: "5", name: "x", code: "AB-12" }];
  const theirs = [{ code: "S1", name: "SAMPLE TEXTILES" }, { code: "S2", name: "Sample Clothng" }, { code: "S3", name: "Sample Uniforms" }, { code: "AB12", name: "Different words" }];
  const m = matchSage(ours, theirs);
  assert.deepEqual(m.map((x) => [x.key, x.sageCode, x.how]), [["1", "S1", "exact"], ["2", "S2", "close"], ["3", "S3", "close"], ["5", "AB12", "code"]]);
  assert.equal(matchSage(ours, theirs, false).length, 2, "without fuzzy only code and exact names");
  assert.equal(matchSage([{ key: "a", name: "Sample One" }, { key: "b", name: "Sample One" }], [{ code: "S9", name: "Sample One" }]).length, 1, "a Sage code is used once");
});

test("two codes that differ only by a space are not mixed up", () => {
  const ours = [{ key: "a", name: "one", code: "AB 12" }, { key: "b", name: "two", code: "AB12" }];
  assert.deepEqual(matchSage(ours, [{ code: "AB12", name: "x" }, { code: "AB 12", name: "y" }], false).map((m) => [m.key, m.sageCode]), [["a", "AB 12"], ["b", "AB12"]]);
  assert.equal(matchSage(ours, [{ code: "AB-12", name: "x" }], false).length, 0, "which of the two is meant cannot be said");
});

test("the open-order figures: one set for tiles, Home and dashboards", () => {
  const o = (id: number, due: string | null, risk: string, stage = "planned", extra: object = {}) => ({ id, no: "SO-" + id, customer: "Sample customer " + (id % 2 ? "A" : "B"), due, stage, risk, lateStep: risk === "late" ? "main" : null,
    orderedM: 100, producedM: 40, packedM: 10, depts: ["knitting"], steps: [{ key: "cord", state: "na", late: false }, { key: "prep", state: "done", late: false }, { key: "main", state: "waiting", late: risk === "late" }], ...extra });
  // 30 December 2026 is a Wednesday: this week ends before Monday 4 January
  const s = orderSummary([o(1, "2026-12-29", "late"), o(2, "2026-12-20", "late"), o(3, "2027-01-02", "at_risk"), o(4, "2027-01-04", "on_track", "waiting"), o(5, null, "on_track", "running", { depts: ["weaving", "knitting"], steps: [{ key: "main", state: "running", late: false }] }), o(6, "2026-12-31", "on_track", "dispatched")], "2026-12-30");
  assert.equal(s.open, 5); assert.equal(s.openM, 500); assert.equal(s.unplanned, 1);
  assert.deepEqual([s.late, s.atRisk], [2, 1]); assert.deepEqual(s.lateList.map((x) => x.no), ["SO-2", "SO-1"]);
  assert.deepEqual(s.noDue, { n: 1, first: "SO-5" });
  assert.equal(orderSummary([o(9, null, "on_track", "running", { stockOrder: true })], "2026-12-30").noDue.n, 0, "a make-to-stock order is not missing a date");
  assert.deepEqual(s.thisWeek, { n: 1, m: 100, notOnTrack: 1 }); assert.deepEqual(s.nextWeek, { n: 1, m: 100 });
  assert.deepEqual(s.depts.knitting, { open: 5, late: 2, atRisk: 1 }); assert.deepEqual(s.depts.weaving, { open: 1, late: 0, atRisk: 0 });
  assert.deepEqual(s.steps.main, { at: 5, running: 1, late: 2 }); assert.equal(s.steps.prep, undefined);
  assert.deepEqual(s.customers[0], { customer: "Sample customer A", m: 270 });
});

import { tabletOrder, badgeFrom } from "../src/antex";
test("the tablet shows my machines, then the busy ones, then the idle ones, without reordering inside a group", () => {
  const t = (code: string, state: string) => ({ code, state });
  const got = tabletOrder([t("KM1", "idle"), t("KM2", "running"), t("KM3", "idle"), t("KM4", "stopped"), t("KM5", "running")], ["KM5", "KM3"]);
  assert.deepEqual(got.map((x) => x.code), ["KM3", "KM5", "KM2", "KM4", "KM1"]);
});
test("a badge is read on its own or out of a web address, and nothing else is", () => {
  assert.equal(badgeFrom("AXB0123456789AB"), "AXB0123456789AB");
  assert.equal(badgeFrom("https://x.example/tablet#badge=axb0123456789ab"), "AXB0123456789AB");
  assert.equal(badgeFrom("602"), "");
  assert.equal(badgeFrom("AXB0123456789ABCDEF"), "");
});

import { lateWhy } from "../src/antex";
test("the first thing that stops a late job is the reason given", () => {
  const now = new Date("2026-12-30T08:00:00+02:00");
  const f = { status: "running", machine: "WM3", down: null, stop: null, held: false, shortOf: null, start: null, end: new Date("2027-01-08T10:00:00+02:00"), due: "2026-12-29", now };
  assert.deepEqual(lateWhy(f), { why: "Running, but finishes after the due date", fix: "job" });
  assert.equal(lateWhy({ ...f, stop: "Yarn shortage" }).why, "WM3 is stopped: Yarn shortage");
  assert.equal(lateWhy({ ...f, stop: "Yarn shortage", down: "Broken needle" }).why, "WM3 is down: Broken needle");
  assert.equal(lateWhy({ ...f, down: "Broken needle", held: true }).fix, "quality");
  assert.equal(lateWhy({ ...f, status: "queued", shortOf: "Cotton" }).why, "Not on a machine yet, and short of Cotton");
  assert.equal(lateWhy({ ...f, status: "planned", start: new Date("2026-12-29T07:00:00+02:00") }).why, "Should have started by now on WM3");
  assert.equal(lateWhy({ ...f, status: "planned", start: new Date("2027-01-02T07:00:00+02:00") }).why, "Waiting behind other work on WM3");
});

test("whole weeks before today, newest first", () => {
  // 30 December 2026 is a Wednesday, so the last whole week is 21 to 27 December
  assert.deepEqual(wholeWeeks("2026-12-30", 2), [{ from: "2026-12-21", to: "2026-12-27" }, { from: "2026-12-14", to: "2026-12-20" }]);
  assert.deepEqual(wholeWeeks("2026-12-28", 1), [{ from: "2026-12-21", to: "2026-12-27" }]);
  assert.deepEqual(wholeWeeks("2026-12-27", 1), [{ from: "2026-12-14", to: "2026-12-20" }]);
});

test("on time counts only what was sent in full by the date", () => {
  const due = "2026-12-22";
  assert.deepEqual(onTimeShare([{ due, sentOn: "2026-12-22" }, { due, sentOn: "2026-12-23" }, { due, sentOn: null }, { due, sentOn: "2026-12-18" }]), { due: 4, onTime: 2, pct: 50 });
  assert.deepEqual(onTimeShare([]), { due: 0, onTime: 0, pct: null });
});

test("a PO number is not given a second PO", () => {
  assert.equal(poText("PO89648"), "PO89648");
  assert.equal(poText("P.O. 12"), "P.O. 12");
  assert.equal(poText("po-7"), "po-7");
  assert.equal(poText("89648"), "PO 89648");
  assert.equal(poText("POOL-3"), "PO POOL-3");
});

test("metres at 100%: planned minutes at the speed of what ran, weighted by how long, on every head", () => {
  assert.equal(machineCapacityM(2000, 1, [{ metresPerMin: 3, weight: 60 }, { metresPerMin: 6, weight: 30 }]), 8000);
  assert.equal(machineCapacityM(1000, 6, [{ metresPerMin: 2, weight: 0 }]), 12000);
  assert.equal(machineCapacityM(1000, 1, []), null);
  assert.equal(shareOfCapacity(4000, 8000, 900, 1000), 50);
  assert.equal(shareOfCapacity(4000, 8000, 500, 1000), null);
  assert.equal(shareOfCapacity(0, 0, 0, 0), null);
});

test("a customer's over-delivery limit gives the metre to stop at, and no rule gives none", () => {
  assert.equal(overStopM(1000, 10), 1100);
  assert.equal(overStopM(1000, 0), 1000);
  assert.equal(overStopM(1000, null), null);
  assert.equal(overStopM(0, 5), null);
});

test("a counter that reads high shows as a percent over the scale, only with three jobs to go by", () => {
  const job = (c: number, w: number) => ({ counterM: c, weighedM: w });
  assert.equal(counterDriftPct([job(1040, 1000), job(2080, 2000), job(520, 500)]), 4);
  assert.equal(counterDriftPct([job(1040, 1000), job(2080, 2000)]), null);
  assert.equal(counterDriftPct([job(1040, 1000), job(2080, 2000), job(1000, 300)]), null); // the third is not packed yet
  assert.equal(counterDriftPct([job(1040, 1000), job(2080, 2000), job(520, 500), job(1000, 1250)]), 4);
});

test("running the same product back to back saves a changeover, and nothing that makes a job late is suggested", () => {
  const hour = () => 60;
  assert.deepEqual(swapSavings("", ["A", "B", "A"], hour), [60, 60]);
  assert.deepEqual(swapSavings("A", ["B", "A"], hour), [60]);
  assert.deepEqual(swapSavings("", ["A", "A", "B"], hour), [0, -60]);
  assert.equal(noneLater([{ before: "2027-01-10", after: "2027-01-12", due: "2027-01-12" }]), true);
  assert.equal(noneLater([{ before: "2027-01-10", after: "2027-01-13", due: "2027-01-12" }]), false);
  assert.equal(noneLater([{ before: "2027-01-20", after: "2027-01-21", due: "2027-01-12" }]), false);
  assert.equal(noneLater([{ before: "2027-01-20", after: "2027-01-19", due: "2027-01-12" }]), true);
});
