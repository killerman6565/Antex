// Run with: cd artifacts/api-server && npx tsx ../fabric-wms/src/modules/robot/lib/losses.check.ts
// The OEE and quality formulas as set out in losses.ts: quality over the line's whole output, OEE = good units x SMV / minutes at work.
import { addMinutes, emptyMinutes, minutesFor, ratesOf } from "./losses";

let failed = 0;
const check = (name: string, ok: boolean, detail?: string) => {
  if (!ok) failed++;
  console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " (" + detail + ")" : ""));
};
const near = (a: number | null, b: number) => a !== null && Math.abs(a - b) < 1e-6;

// 10 operators x 480 minutes = 4,800 minutes at work. 400 units of SMV 10 = 4,000 earned minutes. 20 rejects and 30 reworks.
const day = { operators: 10, minutesWorked: 480, total: 400, smv: 10 };
const m = minutesFor(day, { lost: {}, quality: { checked: 400, rejected: 20, reworked: 30, defects: {} } }, []);
const r = ratesOf(m);
check("efficiency is earned / available", near(r.efficiency, (4000 / 4800) * 100));
check("quality is good units / output", near(r.quality, (350 / 400) * 100), String(r.quality));
check("reject rate is rejects / output", near(r.rejectRate, 5));
check("rework rate is reworks / output", near(r.reworkRate, 7.5));
check("OEE is good units x SMV / minutes at work", near(r.oee, (350 * 10 / 4800) * 100), String(r.oee));

// Quality is over output, not over the sample: only 100 of the 400 were checked, with 10 rejects.
const sampled = ratesOf(minutesFor(day, { lost: {}, quality: { checked: 100, rejected: 10, reworked: 0, defects: {} } }, []));
check("a sample check is still read against the whole output", near(sampled.rejectRate, 2.5), String(sampled.rejectRate));

// A day with no quality record is not read as a perfect day.
const none = ratesOf(minutesFor(day, { lost: {}, quality: null }, []));
check("no quality record gives no quality and no OEE", none.quality === null && none.oee === null);

// Days add up as minutes and units, never as averages.
let two = emptyMinutes();
two = addMinutes(two, m);
two = addMinutes(two, minutesFor({ operators: 10, minutesWorked: 480, total: 200, smv: 10 }, { lost: {}, quality: { checked: 200, rejected: 0, reworked: 0, defects: {} } }, []));
const rr = ratesOf(two);
check("two days: OEE is total good units x SMV / total minutes", near(rr.oee, ((350 + 200) * 10 / 9600) * 100), String(rr.oee));
check("two days: quality is total good units / total output", near(rr.quality, (550 / 600) * 100));

// More rejects and reworks than units never takes quality below nothing.
const over = ratesOf(minutesFor({ operators: 1, minutesWorked: 60, total: 10, smv: 1 }, { lost: {}, quality: { checked: 40, rejected: 30, reworked: 10, defects: {} } }, []));
check("quality never goes below 0", over.quality === 0, String(over.quality));

console.log(failed === 0 ? "\nALL CHECKS PASSED" : "\n" + failed + " CHECK(S) FAILED");
process.exit(failed === 0 ? 0 : 1);
