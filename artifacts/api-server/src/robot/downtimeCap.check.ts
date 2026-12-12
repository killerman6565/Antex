// Run with: cd artifacts/api-server && ./node_modules/.bin/tsx src/robot/downtimeCap.check.ts
import { stoppageEnd } from "./downtimeCap";
let failed = 0;
const check = (n: string, ok: boolean) => { if (!ok) failed++; console.log((ok ? "PASS " : "FAIL ") + n); };
const MIN = 60000;
const start = Date.UTC(2026, 10, 20, 13, 0);
check("a short stoppage books the time it ran", stoppageEnd(start, start + 25 * MIN, null).minutes === 25);
check("under a minute is booked as one", stoppageEnd(start, start + 5000, null).minutes === 1);
const shiftEnd = start + 3 * 60 * MIN;
check("inside the shift the shift end does not matter", stoppageEnd(start, start + 20 * MIN, shiftEnd).minutes === 20);
check("left open overnight it stops at the shift end", stoppageEnd(start, start + 20 * 60 * MIN, shiftEnd).minutes === 180);
check("started after the shift end it books the real time", stoppageEnd(shiftEnd + 10 * MIN, shiftEnd + 40 * MIN, shiftEnd).minutes === 30);
check("no shift to read: capped at 1440", stoppageEnd(start, start + 3000 * MIN, null).minutes === 1440);
check("a clock running backwards never gives a negative stoppage", stoppageEnd(start, start - 5 * MIN, null).minutes === 1);
console.log(failed ? failed + " FAILED" : "all passed");
process.exit(failed ? 1 : 0);
