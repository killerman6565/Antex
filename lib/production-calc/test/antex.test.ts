import test from "node:test";
import assert from "node:assert/strict";
import { targetGrossG, metresFromGross, weightCheck, rejectMetres, yarnKg, rateFromStopwatch, measuredRate, durationMin, chooseRate, addWorkingMinutes, workStart, workingMinutesBetween, saDay, planStatus, uptimePct, overproduction, rejectPct, minuteRate, pointValue, stockState, splitMetres, lineSuffix } from "../src/antex";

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
  assert.equal(rejectPct(5, 995), 0.5);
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
