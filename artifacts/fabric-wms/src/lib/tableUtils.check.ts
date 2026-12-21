import { isNumericText, columnAlign, sortRows, nextSort, sortWords } from "./tableUtils";

let bad = 0;
const t = (name: string, ok: boolean) => { console.log((ok ? "PASS " : "FAIL ") + name); if (!ok) bad++; };
const cell = (text: string, cls = "", control = false) => ({ text, cls, control });

// What counts as a number
for (const s of ["12", "0", "-4", "1 234,56", "1\u00a0234,56", "1,234.56", "R 12 000", "R 1,234.56", "12.5%", "3 days", "48 min", "+7"]) t("number: " + s, isNumericText(s));
for (const s of ["", "abc", "12/03/2026", "2026-12-21", "10:30", "007", "R 007", "082 123 4567", "1.2.3", "12 / 20", "Job 12", "A12", "1,2,3"]) t("not a number: " + JSON.stringify(s), !isNumericText(s));

// Which columns move
t("quantities move", columnAlign("Qty", [cell("12"), cell("0"), cell("1 500")]) === "both");
t("blanks and dashes are ignored", columnAlign("Total", [cell("R 10,00"), cell("-"), cell(""), cell("R 5,00")]) === "both");
t("an all blank column is left alone", columnAlign("Qty", [cell(""), cell("-")]) === null);
t("one word in the column keeps it left", columnAlign("Qty", [cell("12"), cell("TBC")]) === null);
t("identifiers stay left by name", columnAlign("Order no", [cell("10234"), cell("10235")]) === null);
t("codes with leading zeros stay left", columnAlign("Item", [cell("001"), cell("002")]) === null);
t("a column of links stays left", columnAlign("Qty", [cell("12", "", true)]) === null);
t("a column of inputs stays left", columnAlign("Qty", [cell("12", "", true), cell("13", "", true)]) === null);
t("a page that aligned the cells itself keeps them", columnAlign("Qty", [cell("12", "p-2 text-right"), cell("x", "p-2 text-right")]) === "head");
t("a page that centred them keeps them", columnAlign("Qty", [cell("12", "text-center"), cell("13", "text-center")]) === null);
t("half aligned is left alone", columnAlign("Qty", [cell("12", "text-right"), cell("13", "")]) === null);
t("dates stay left", columnAlign("Due", [cell("21/12/2026"), cell("22/12/2026")]) === null);

// Sorting
const rows = [{ n: "Job 10", q: 5 }, { n: "Job 9", q: null as number | null }, { n: "Job 2", q: 12 }, { n: "Job 3", q: 5 }];
t("numbers ascending, blanks last", sortRows(rows, (r) => r.q, "asc").map((r) => r.n).join() === "Job 10,Job 3,Job 2,Job 9");
t("numbers descending, blanks still last", sortRows(rows, (r) => r.q, "desc").map((r) => r.n).join() === "Job 2,Job 10,Job 3,Job 9");
t("text with digits reads them as numbers", sortRows(rows, (r) => r.n, "asc").map((r) => r.n).join() === "Job 2,Job 3,Job 9,Job 10");
t("ties keep their order", sortRows(rows, (r) => r.q, "asc").slice(0, 2).map((r) => r.n).join() === "Job 10,Job 3");
t("the input is not changed", rows[0].n === "Job 10" && rows.length === 4);

// Three states on a heading
let s = nextSort(null, 2);
t("first click: low to high", s?.col === 2 && s.dir === "asc");
s = nextSort(s, 2);
t("second click: high to low", s?.col === 2 && s.dir === "desc");
t("third click: not sorted", nextSort(s, 2) === null);
t("another heading starts again", nextSort(s, 0)?.dir === "asc" && nextSort(s, 0)?.col === 0);

t("words for numbers", sortWords("Total", "num", "desc") === "Sorted by Total, highest first");
t("words for text", sortWords("Name", "text", "asc") === "Sorted by Name, A to Z");

process.exit(bad ? 1 : 0);
