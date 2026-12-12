// Run with: cd artifacts/api-server && node_modules/.bin/tsx src/lib/saTime.check.ts
import { formatSaDateTime, formatSaDate, saNowOnDay, monthOfDateText, saNow } from "./saTime";
let failed = 0;
const check = (n: string, ok: boolean) => { if (!ok) failed++; console.log((ok ? "PASS " : "FAIL ") + n); };

// 22:30 UTC on 28 November is 00:30 on 29 November in South Africa (two hours ahead).
const at = new Date(Date.UTC(2026, 10, 28, 22, 30, 5));
check("UTC evening becomes the next SA morning, day first", formatSaDateTime(at) === "29/11/2026, 00:30:05");
check("date only", formatSaDate(at) === "29/11/2026");
check("midnight shows 00 not 24", formatSaDateTime(new Date(Date.UTC(2026, 0, 1, 22, 0, 0))) === "02/01/2026, 00:00:00");
check("a typed date keeps SA time of day", saNowOnDay("2026-10-02", at) === "02/10/2026, 00:30:05");
check("a bad typed date falls back to now", saNowOnDay("nonsense", at) === "29/11/2026, 00:30:05");
check("no typed date falls back to now", saNowOnDay(undefined, at) === "29/11/2026, 00:30:05");
check("saNow has the fixed shape", /^\d{2}\/\d{2}\/\d{4}, \d{2}:\d{2}:\d{2}$/.test(saNow()));
check("month from day-first text", JSON.stringify(monthOfDateText("29/11/2026, 00:30:00")) === '{"year":2026,"month":11}');
check("month from year-first text", JSON.stringify(monthOfDateText("2026/11/29, 00:30:00")) === '{"year":2026,"month":11}');
check("month from nonsense is null", monthOfDateText("hello") === null && monthOfDateText("") === null && monthOfDateText(undefined) === null);
if (failed) { console.log(failed + " failed"); process.exit(1); }
console.log("all passed");
