// Run with: cd artifacts/api-server && npx tsx ../fabric-wms/src/modules/robot/lib/planCalendar.check.ts
import { blockDays, dailyGoalFor, isWorking, nextWorking, planEnd, plannedDays, shiftWorking, workingList, workingOffset } from "./planCalendar";

let failed = 0;
const check = (name: string, ok: boolean, detail?: string) => {
  if (!ok) failed++;
  console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " (" + detail + ")" : ""));
};

// Worked example C: 2,400 golfers, SMV 12.0, 18 operators, 480 minutes, 65% efficiency.
const goal = dailyGoalFor(18, 480, 65, 12);
check("C daily goal is 468", goal === 468, String(goal));
check("C planned days is 5.13", plannedDays(2400, goal) === 5.13, String(plannedDays(2400, goal)));
check("C blocks 6 working days", blockDays(plannedDays(2400, goal)) === 6);
check("exact whole days block exactly that many", blockDays(5) === 5 && blockDays(0.2) === 1);

// 26/10/2026 is a Monday.
check("Monday is a working day", isWorking("2026-10-26", []));
check("Saturday is not", !isWorking("2026-10-31", []));
check("a non-working date is skipped", !isWorking("2026-10-28", ["2026-10-28"]));
check("next working day from Saturday is Monday", nextWorking("2026-10-31", []) === "2026-11-02");
check("6 working days from Monday 26/10 end on Monday 02/11", planEnd("2026-10-26", 5.13, []) === "2026-11-02", planEnd("2026-10-26", 5.13, []));
check("a holiday pushes the end by a day", planEnd("2026-10-26", 5.13, ["2026-10-28"]) === "2026-11-03", planEnd("2026-10-26", 5.13, ["2026-10-28"]));
check("start on a weekend begins on Monday", planEnd("2026-10-24", 1, []) === "2026-10-26");
check("shift back over a weekend", shiftWorking("2026-11-02", -1, []) === "2026-10-30");
check("shift forward over a weekend", shiftWorking("2026-10-30", 1, []) === "2026-11-02");
check("working offset forward", workingOffset("2026-10-26", "2026-11-02", []) === 5);
check("working offset backward", workingOffset("2026-11-02", "2026-10-26", []) === -5);
check("working offset skips holidays", workingOffset("2026-10-26", "2026-11-02", ["2026-10-28"]) === 4);
const list = workingList("2026-10-24", 20, []);
check("20 working days start on Monday and end on Friday 20/11", list.length === 20 && list[0] === "2026-10-26" && list[19] === "2026-11-20", list[0] + " .. " + list[19]);
console.log(failed === 0 ? "\nALL CHECKS PASSED" : "\n" + failed + " CHECK(S) FAILED");
process.exit(failed === 0 ? 0 : 1);
