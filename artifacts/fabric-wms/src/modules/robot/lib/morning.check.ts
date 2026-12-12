// Checks for shareWithNoOps in morning.ts. Run with: npx tsx artifacts/fabric-wms/src/modules/robot/lib/morning.check.ts
import { shareWithNoOps, type Change } from "./morning";
import type { AttendanceData } from "./balanceData";

let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (!ok) failed++;
  console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " (" + detail + ")" : ""));
}

const op = (id: string, line = "", status = "present") => ({ id, name: id, homeLineId: "", status, workLineId: line, reason: "", note: "" });
const att = (ops: ReturnType<typeof op>[]): AttendanceData => ({ date: "2026-12-02", operators: ops, lines: [], reasons: [] });
const moved = (id: string, lineId: string): Change => ({ operatorId: id, status: "moved", lineId });
const onLine = (changes: Change[], id: string) => { const c = changes.find((x) => x.operatorId === id); return c ? (c.status === "moved" ? c.lineId : "") : undefined; };
const count = (a: AttendanceData, changes: Change[], line: string) => a.operators.filter((o) => (onLine(changes, o.id) ?? o.workLineId) === line).length;

// 8 people, the factory search put all of them on L1 (it has a breakdown); L2 has none. Seats 10 and 10.
const a1 = att(["a", "b", "c", "d", "e", "f", "g", "h"].map((x) => op(x)));
const all: Change[] = a1.operators.map((o) => moved(o.id, "L1"));
const lines = [{ lineId: "L1", seats: 10, hasOps: true }, { lineId: "L2", seats: 10, hasOps: false }];
const skill: Record<string, number> = { a: 20, b: 18, c: 16, d: 14, e: 12, f: 10, g: 8, h: 6 };
let out = shareWithNoOps(a1, all, lines, skill);
check("equal seats: the line with no breakdown gets half (4 of 8)", count(a1, out, "L2") === 4, String(count(a1, out, "L2")));
check("the line with a breakdown keeps the other 4", count(a1, out, "L1") === 4, String(count(a1, out, "L1")));
check("the least skilled people are the ones taken, the best stay on the skills-based line", ["e", "f", "g", "h"].every((id) => onLine(out, id) === "L2") && ["a", "b", "c", "d"].every((id) => onLine(out, id) === "L1"), JSON.stringify(out.map((c) => c.operatorId + ">" + c.lineId)));
check("everyone is on a line afterwards", a1.operators.every((o) => !!(onLine(out, o.id) ?? o.workLineId)));

// seats decide the share: 30 / 10 seats gives L2 a quarter (2 of 8)
out = shareWithNoOps(a1, all, [{ lineId: "L1", seats: 30, hasOps: true }, { lineId: "L2", seats: 10, hasOps: false }], skill);
check("a line with fewer seats gets a smaller share (2 of 8)", count(a1, out, "L2") === 2, String(count(a1, out, "L2")));

// people not on any line go first, and nobody is taken from L1 for them
const a2 = att([op("a"), op("b"), op("c"), op("d", "L1"), op("e", "L1")]);
out = shareWithNoOps(a2, [], lines, { a: 1, b: 1, c: 1, d: 9, e: 9 });
check("people with no line go to the line with no breakdown before anyone is taken off another line", count(a2, out, "L2") >= 2 && onLine(out, "d") === undefined && onLine(out, "e") === undefined, JSON.stringify(out));
check("everyone present ends up on a line", a2.operators.every((o) => !!(onLine(out, o.id) ?? o.workLineId)));

// a line with a breakdown is never left empty
const a3 = att([op("a", "L1"), op("b")]);
out = shareWithNoOps(a3, [], [{ lineId: "L1", seats: 1, hasOps: true }, { lineId: "L2", seats: 99, hasOps: false }], { a: 1, b: 1 });
check("the only person on the skills-based line is not taken from it", (onLine(out, "a") ?? "L1") === "L1", JSON.stringify(out));

// absent people are not placed
const a4 = att([op("a"), op("b"), op("c", "", "absent")]);
out = shareWithNoOps(a4, [moved("a", "L1"), moved("b", "L1")], lines, { a: 2, b: 1 });
check("an absent person is left alone", onLine(out, "c") === undefined);
check("the two present people are shared one each", count(a4, out, "L1") === 1 && count(a4, out, "L2") === 1, JSON.stringify(out));

// every line has a breakdown: nothing changes
const same = shareWithNoOps(a1, all, [{ lineId: "L1", seats: 10, hasOps: true }, { lineId: "L2", seats: 10, hasOps: true }], skill);
check("when every line has a breakdown the suggestion is untouched", same === all);
// every line has none: everyone is spread over them
out = shareWithNoOps(a1, [], [{ lineId: "L1", seats: 10, hasOps: false }, { lineId: "L2", seats: 10, hasOps: false }], skill);
check("when no line has a breakdown the people are spread across the lines by seats", count(a1, out, "L1") === 4 && count(a1, out, "L2") === 4, count(a1, out, "L1") + "/" + count(a1, out, "L2"));

console.log(failed ? failed + " FAILED" : "ALL PASSED");
process.exit(failed ? 1 : 0);
