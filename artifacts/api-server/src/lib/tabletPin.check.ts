// Run with: cd artifacts/api-server && node_modules/.bin/tsx src/lib/tabletPin.check.ts
import { hashPin, verifyPin, isValidPin, createPinLimiter } from "./tabletPin";
let failed = 0;
const check = (n: string, ok: boolean) => { if (!ok) failed++; console.log((ok ? "PASS " : "FAIL ") + n); };

check("four digits are valid", isValidPin("0123"));
check("three digits, five digits, letters and a number are not", !isValidPin("123") && !isValidPin("12345") && !isValidPin("12a4") && !isValidPin(1234));
const h = hashPin("4821");
check("the right PIN verifies", verifyPin("4821", h));
check("a wrong PIN does not", !verifyPin("4822", h));
check("the hash does not contain the PIN", !h.includes("4821") && h.startsWith("scrypt$"));
check("two hashes of one PIN differ (random salt)", hashPin("4821") !== h);
check("a malformed hash never verifies", !verifyPin("4821", "") && !verifyPin("4821", "scrypt$zz$zz") && !verifyPin("4821", "plain") && !verifyPin("4821", undefined));
check("a malformed PIN never verifies", !verifyPin("48", h) && !verifyPin("abcd", h));
check("hashPin refuses a bad PIN", (() => { try { hashPin("12"); return false; } catch { return true; } })());

let t = 1_000_000;
const lim = createPinLimiter(() => t, 5, 5 * 60_000);
check("a new person is not locked", lim.lockedMinutes("a") === 0);
for (let i = 0; i < 4; i++) lim.fail("a");
check("four wrong tries do not lock", lim.lockedMinutes("a") === 0);
check("the fifth wrong try locks for 5 minutes", lim.fail("a") === 5 && lim.lockedMinutes("a") === 5);
t += 60_000 + 1;
check("a minute later 4 minutes are left (rounded up)", lim.lockedMinutes("a") === 4);
check("another person is not affected", lim.lockedMinutes("b") === 0);
t += 4 * 60_000;
check("after 5 minutes the lock is over", lim.lockedMinutes("a") === 0);
check("the count starts again after a lock", (() => { for (let i = 0; i < 4; i++) lim.fail("a"); return lim.lockedMinutes("a") === 0 && lim.fail("a") === 5; })());
t += 5 * 60_000 + 1;
lim.fail("c"); lim.fail("c"); lim.ok("c");
for (let i = 0; i < 4; i++) lim.fail("c");
check("a right PIN clears earlier wrong tries", lim.lockedMinutes("c") === 0);
t += 10 * 60_000;
lim.fail("d"); t += 6 * 60_000; for (let i = 0; i < 4; i++) lim.fail("d");
check("old wrong tries are forgotten after the lock time", lim.lockedMinutes("d") === 0);

if (failed) { console.log(failed + " FAILED"); process.exit(1); }
console.log("all passed");
