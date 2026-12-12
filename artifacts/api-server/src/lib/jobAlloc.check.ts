// Run with: cd artifacts/api-server && node_modules/.bin/tsx src/lib/jobAlloc.check.ts
import { usableOf, inQuarantine } from "./jobAlloc";
let failed = 0;
const check = (n: string, ok: boolean) => { if (!ok) failed++; console.log((ok ? "PASS " : "FAIL ") + n); };

check("no marker length: the whole roll is usable", usableOf(37.456, 0) === 37.46);
check("with a marker, only whole lays count: 37 m of 3.5 m lays is 10 lays = 35 m", usableOf(37, 3.5) === 35);
check("a roll shorter than one lay gives nothing", usableOf(3, 3.5) === 0);
check("an exact fit is not lost to rounding: 10.5 m of 3.5 m lays is 3 lays", usableOf(10.5, 3.5) === 10.5);
check("a roll with nothing left gives nothing", usableOf(0, 3.5) === 0 && usableOf(0, 0) === 0);
check("a roll in the quarantine area is in quarantine, whatever the case", inQuarantine({ storageLoc: "QUARANTINE" }) && inQuarantine({ storageLoc: " quarantine " }));
check("a roll in a bin or with no location is not in quarantine", !inQuarantine({ storageLoc: "A-1-2" }) && !inQuarantine({}));
if (failed) { console.log(failed + " failed"); process.exit(1); }
console.log("all passed");
