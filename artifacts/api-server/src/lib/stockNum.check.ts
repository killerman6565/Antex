// Run with: cd artifacts/api-server && node_modules/.bin/tsx src/lib/stockNum.check.ts
import { cleanNumber, positiveNumber, nonNegativeNumber } from "./stockNum";
let failed = 0;
const check = (n: string, ok: boolean) => { if (!ok) failed++; console.log((ok ? "PASS " : "FAIL ") + n); };

check("a number passes", cleanNumber(12.5) === 12.5);
check("a numeric string passes", cleanNumber(" 12.5 ") === 12.5 && cleanNumber("-3") === -3);
check("5abc is refused", cleanNumber("5abc") === null);
check("abc is refused", cleanNumber("abc") === null);
check("NaN and Infinity are refused", cleanNumber(NaN) === null && cleanNumber(Infinity) === null && cleanNumber("Infinity") === null);
check("empty, null, undefined, booleans, objects are refused", cleanNumber("") === null && cleanNumber(null) === null && cleanNumber(undefined) === null && cleanNumber(true) === null && cleanNumber({}) === null && cleanNumber([5]) === null);
check("a comma decimal is refused, not read as 5", cleanNumber("5,5") === null);
check("an absurd size is refused", cleanNumber(1e12) === null);
check("positive: zero and negative are refused", positiveNumber(0) === null && positiveNumber("-1") === null && positiveNumber("0.5") === 0.5);
check("non negative: zero passes, negative is refused", nonNegativeNumber(0) === 0 && nonNegativeNumber("-0.1") === null && nonNegativeNumber("7") === 7);
check("positive refuses NaN, which a <= 0 test lets through", positiveNumber(NaN) === null && positiveNumber("x") === null);
if (failed) { console.log(failed + " failed"); process.exit(1); }
console.log("all passed");
