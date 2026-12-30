// Antex's own words: the shared screen parts change what is said, never what was typed, and print headings follow.
import { say, sayHtml, setWords } from "./words";
let failed = 0;
const check = (n: string, ok: boolean) => { if (!ok) failed++; console.log((ok ? "PASS " : "FAIL ") + n); };

check("with no words nothing changes", say("Reject or rework") === "Reject or rework");
setWords({ reject: ["Scrap", "Scraps", "Scrapped"], setup: ["Setting"] });
check("one, many and done to it all follow, in the same case", say("Reject, rejects and REJECTED") === "Scrap, scraps and SCRAPPED");
check("a word inside another is left alone", say("Rejection and pre-set-up") === "Rejection and pre-set-up");
check("headings on a print follow, typed names do not", sayHtml("<h1>Rejects</h1><th>Reject kg</th><td>Reject Tape</td>") === "<h1>Scraps</h1><th>Scrap kg</th><td>Reject Tape</td>");
check("things that are not text come back as they are", say(5) === 5);
setWords({ reject: ["Waste"], waste: ["Offcut"] });
check("one pass only: a changed word is not changed again", say("Reject and waste") === "Waste and offcut");
setWords({});
check("cleared words change nothing", say("Reject") === "Reject");
if (failed) { console.log(failed + " failed"); process.exit(1); }
console.log("all passed");
