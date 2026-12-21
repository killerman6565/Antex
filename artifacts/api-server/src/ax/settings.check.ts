// Run with: cd artifacts/api-server && node_modules/.bin/tsx src/ax/settings.check.ts
// Checks the settings guard (a bad value must not reach the table) and the one reader of the minute rate. Needs no database.
import { checkSetting, minuteRateOf } from "./util";
import { SETTINGS } from "./defaults";
let failed = 0;
const check = (n: string, ok: boolean) => { if (!ok) failed++; console.log((ok ? "PASS " : "FAIL ") + n); };
const throws = (f: () => unknown) => { try { f(); return false; } catch (e: any) { return e && e.status === 400; } };
const cs = (k: string, v: unknown) => checkSetting(k, SETTINGS[k], v);

check("a number stays a number", cs("weightTolerancePct", 2) === 2);
check("a typed number with a comma is read", cs("weightTolerancePct", "1,5") === 1.5);
check("text in a number setting is refused", throws(() => cs("weightTolerancePct", "lots")));
check("a negative number is refused", throws(() => cs("slowDays", -1)));
check("an object in a number setting is refused", throws(() => cs("slowDays", { value: 5 })));
check("an estimate keeps its shape and can be confirmed", JSON.stringify(cs("beamYieldM", { value: 25000, est: false })) === '{"value":25000,"est":false}');
check("a bare number for an estimate is wrapped", JSON.stringify(cs("beamYieldM", 25000)) === '{"value":25000}');
check("an estimate with no value is refused", throws(() => cs("beamYieldM", { est: false })));
check("the minute rate keeps rand, basis and source", JSON.stringify(cs("minuteRate", { rand: 3.5, basis: "new basis", source: "measured", junk: 1 })) === '{"rand":3.5,"basis":"new basis","source":"measured"}');
check("the minute rate keeps the old basis when none is sent", (cs("minuteRate", { rand: 4 }) as any).basis === (SETTINGS.minuteRate as any).basis);
check("a minute rate of zero is refused", throws(() => cs("minuteRate", { rand: 0 })));
check("a minute rate that is not a number is refused", throws(() => cs("minuteRate", { rand: "abc" })));
check("the minute rate as a string is refused", throws(() => cs("minuteRate", "cheap")));
check("a list of names is kept and trimmed", JSON.stringify(cs("locations", [" A ", "B"])) === '["A","B"]');
check("an empty list is refused", throws(() => cs("locations", [])));
check("a list with a number in it is refused", throws(() => cs("locations", ["A", 3])));
check("text must not be empty", throws(() => cs("labelSize", "  ")));
check("a key with no default passes through", checkSetting("sampleLoaded", undefined, "x") === "x");

check("minute rate reads the object form", minuteRateOf({ minuteRate: { rand: 3.5 } }) === 3.5);
check("minute rate reads a bare number", minuteRateOf({ minuteRate: 4 }) === 4);
check("minute rate falls back to the default when missing or broken", minuteRateOf({}) === 3.342 && minuteRateOf({ minuteRate: { rand: "x" } }) === 3.342 && minuteRateOf({ minuteRate: { rand: 0 } }) === 3.342);
if (failed) { console.log(failed + " failed"); process.exit(1); }
console.log("all passed");
