// Run with: cd artifacts/api-server && ../../node_modules/.bin/tsx src/purchasing/util.check.ts
import { round2 } from "./util";
let failed = 0;
const check = (n: string, ok: boolean) => { if (!ok) failed++; console.log((ok ? "PASS " : "FAIL ") + n); };

check("1.005 rounds up to 1.01 (plain float rounding gives 1.00)", round2(1.005) === 1.01);
check("2.675 rounds to 2.68", round2(2.675) === 2.68);
check("1.255 rounds to 1.26", round2(1.255) === 1.26);
check("a whole number is unchanged", round2(100) === 100);
check("two decimals are unchanged", round2(12.34) === 12.34);
check("a value just under half stays down: 1.0049 gives 1.00", round2(1.0049) === 1);
check("negative half goes away from zero: -1.005 gives -1.01", round2(-1.005) === -1.01);
check("zero stays zero", round2(0) === 0);
check("tiny numbers do not break: 1e-9 gives 0", round2(1e-9) === 0);
check("large numbers are fine: 123456789.125 gives 123456789.13", round2(123456789.125) === 123456789.13);
check("15% VAT on 33.33 is 5 after rounding", round2(33.33 * 0.15) === 5);
check("not a number stays not a number", Number.isNaN(round2(NaN)));
if (failed) { console.log(failed + " failed"); process.exit(1); }
console.log("all passed");
