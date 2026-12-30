// Run with: cd artifacts/api-server && node_modules/.bin/tsx src/ax/settings.check.ts
// Checks the settings guard (a bad value must not reach the table). Needs no database.
import { checkSetting } from "./util";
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
check("the yearly cost keeps its estimate mark", JSON.stringify(cs("yearlyRunningCost", { value: 16000000, est: false })) === '{"value":16000000,"est":false}');
check("a yearly cost that is not a number is refused", throws(() => cs("yearlyRunningCost", "lots")));
check("a list of names is kept and trimmed", JSON.stringify(cs("locations", [" A ", "B"])) === '["A","B"]');
check("an empty list is refused", throws(() => cs("locations", [])));
check("a list with a number in it is refused", throws(() => cs("locations", ["A", 3])));
check("text must not be empty", throws(() => cs("labelSize", "  ")));
check("Antex's own words are kept", JSON.stringify(cs("words", { reject: ["Scrap", "", ""] })) === '{"reject":["Scrap","",""]}');
check("a word with markup is refused", throws(() => cs("words", { reject: ["<b>x</b>"] })));
check("a key with no default passes through", checkSetting("sampleLoaded", undefined, "x") === "x");

if (failed) { console.log(failed + " failed"); process.exit(1); }
console.log("all passed");
