// Checks for factoryBalance.ts. Run with: npx tsx artifacts/fabric-wms/src/modules/robot/lib/factoryBalance.check.ts
import { allocate, optimise, summarise, type FactoryInput, type FactoryLine } from "./factoryBalance";
import type { BalOp, BalOperator } from "./balance";

let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (!ok) failed++;
  console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " (" + detail + ")" : ""));
}

const SPEEDS = { 1: 50, 2: 70, 3: 85, 4: 100 };
const op = (id: string, smv: number, machine: string, seq: number): BalOp => ({ operationId: id, name: id, machineTypeId: machine, smv, seq });
const person = (id: string, ops: string[]): BalOperator => ({ id, name: id, skills: Object.fromEntries(ops.map((o) => [o, 3])) });

// Two lines that each need a bartack. Line A has two people who can do it, line B has none.
const lineA: FactoryLine = { lineId: "A", name: "Line A", garment: "Shirt", ops: [op("a1", 1, "plain", 1), op("a2", 1, "plain", 2), op("a3", 1, "bt", 3)] };
const lineB: FactoryLine = { lineId: "B", name: "Line B", garment: "Shorts", ops: [op("b1", 1, "plain", 1), op("b2", 1, "plain", 2), op("b3", 1, "bt", 3)] };
const people: BalOperator[] = [
  person("p1", ["a1", "a2", "b1", "b2"]),
  person("p2", ["a1", "a2", "b1", "b2"]),
  person("p3", ["a3", "b3"]),
  person("p4", ["a3", "b3"]),
  person("q1", ["a1", "a2", "b1", "b2"]),
  person("q2", ["a1", "a2", "b1", "b2"]),
];
const input: FactoryInput = {
  lines: [lineA, lineB],
  operators: people,
  assignment: { p1: "A", p2: "A", p3: "A", p4: "A", q1: "B", q2: "B" },
  speeds: SPEEDS,
};

(async () => {
  const start = summarise(input, input.assignment);
  const a = start.lines.find((l) => l.lineId === "A")!;
  const b = start.lines.find((l) => l.lineId === "B")!;
  check("line A can run", a.complete);
  check("line B cannot run without a bartack", !b.complete);

  const out = await optimise(input);
  check("a move is suggested", out.moves.length >= 1, out.moves.map((m) => m.text).join(" | "));
  check("factory earns more after the moves", out.after.earned > out.before.earned + 1, out.before.earned.toFixed(2) + " -> " + out.after.earned.toFixed(2));
  check("line B can run afterwards", out.after.lines.find((l) => l.lineId === "B")!.complete);
  check("line A still runs afterwards", out.after.lines.find((l) => l.lineId === "A")!.complete);
  check("a bartack operator was the one moved", out.moves.some((m) => m.operatorId === "p3" || m.operatorId === "p4"));
  check("nobody is moved twice", new Set(out.moves.map((m) => m.operatorId)).size === out.moves.length);

  // A locked line takes no part
  const locked = await optimise({ ...input, lines: [lineA, { ...lineB, locked: true }] });
  check("a locked line receives nobody", locked.moves.length === 0);

  // An idle person is put to work
  const idle: FactoryInput = { ...input, assignment: { ...input.assignment, p4: "" } };
  const idleOut = await optimise(idle);
  check("an idle person is placed", idleOut.after.idle < idleOut.before.idle || idleOut.moves.length > 0);

  // The whole pool, nobody on a line: everybody is shared out
  const pool: FactoryInput = { ...input, assignment: { p1: "", p2: "", p3: "", p4: "", q1: "", q2: "" } };
  const shared = await allocate(pool);
  check("pool: both lines can run", shared.after.lines.every((l) => l.complete), shared.after.lines.map((l) => l.name + " " + l.people).join(", "));
  check("pool: bartack people split across the two lines", new Set([shared.assignment.p3, shared.assignment.p4]).size === 2);
  check("pool: everybody is placed", shared.after.idle === 0, "idle " + shared.after.idle);
  check("pool: earns more than the badly mixed start", shared.after.earned >= out.after.earned - 0.001, shared.after.earned.toFixed(2) + " vs " + out.after.earned.toFixed(2));

  // A headcount limit is respected
  const capped = await allocate({ ...pool, lines: [{ ...lineA, maxPeople: 3 }, lineB] });
  check("pool: a line never takes more than its headcount", capped.after.lines.find((l) => l.lineId === "A")!.people <= 3);

  // A locked line keeps its people and takes nobody else
  const lockedPool = await allocate({ ...pool, assignment: { ...pool.assignment, p1: "A" }, lines: [{ ...lineA, locked: true }, lineB] });
  check("pool: a locked line keeps only its own people", lockedPool.after.lines.find((l) => l.lineId === "A")!.people === 1);

  console.log(failed === 0 ? "ALL PASS" : failed + " FAILED");
  process.exit(failed === 0 ? 0 : 1);
})();
