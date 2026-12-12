// Engine checks for balance.ts. Run with: npx tsx artifacts/fabric-wms/src/modules/robot/lib/balance.check.ts
// Rebuilds the two worked examples from the Round 5 plan (appendix B9 and B10) and prints PASS or FAIL lines.
import { applyMove, autoBalance, evaluate, freeOperators, operatorSpeed, suggestMoves, type BalOp, type BalOperator, type BalanceInput, type Station } from "./balance";

let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (!ok) failed++;
  console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " (" + detail + ")" : ""));
}
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;
function checkNum(name: string, got: number, want: number, tol: number) {
  check(name, near(got, want, tol), "got " + got.toFixed(4) + ", want " + want + " +/- " + tol);
}

const SPEEDS = { 1: 50, 2: 70, 3: 85, 4: 100 };

// ---- Example A: flow line "Nelli", Ladies Winnie tops (B10) ----
const A: [string, string, number, number][] = [
  ["Box garage / zip stand + make garage zip stand", "plain", 0.65, 2],
  ["Make collar", "plain", 0.8, 3],
  ["B/st collar", "plain", 0.6, 2],
  ["U/press collar", "iron", 0.6, 2],
  ["Bind collar", "plain", 0.6, 2],
  ["O/L sleeve slits", "ol", 1.0, 3],
  ["Join sleeve panels", "mock", 1.0, 3],
  ["Stitch sleeves", "plain", 1.2, 4],
  ["Top/st sleeve slits", "plain", 1.2, 4],
  ["Att back yokes to back", "mock", 0.9, 3],
  ["Join side panels to front", "mock", 1.0, 3],
  ["Set sleeves", "mock", 1.2, 4],
  ["Join side seams", "mock", 1.5, 5],
  ["Top/st sleeves hem", "plain", 1.2, 4],
  ["Top/st bottom hem", "plain", 1.0, 3],
  ["Att collar", "plain", 0.9, 3],
  ["Att label", "plain", 0.3, 1],
  ["Close collar", "plain", 1.2, 4],
  ["Set zip", "plain", 1.0, 3],
  ["Att garage / zip stand", "plain", 0.8, 3],
  ["Top/st zip", "plain", 1.2, 4],
  ["Bartack sleeve slits", "bt", 1.0, 3],
];

function buildA(slitLevel2: boolean): BalanceInput {
  const ops: BalOp[] = A.map((r, i) => ({ operationId: "a" + (i + 1), name: r[0], machineTypeId: r[1], smv: r[2], seq: i + 1 }));
  const operators: BalOperator[] = [];
  const stations: Station[] = [];
  let n = 0;
  A.forEach((r, i) => {
    const ids: string[] = [];
    for (let k = 0; k < r[3]; k++) {
      n++;
      const id = "o" + n;
      ids.push(id);
      operators.push({ id, name: "Operator " + n, skills: { ["a" + (i + 1)]: 4 } });
    }
    stations.push({ id: "st" + (i + 1), stage: 1, opIds: ["a" + (i + 1)], operatorIds: ids });
  });
  // Four spare operators who can do the sleeve slit operations at level 3.
  for (let k = 0; k < 4; k++) {
    n++;
    operators.push({ id: "o" + n, name: "Spare " + (k + 1), skills: { a6: 3, a7: 3, a22: 3 } });
  }
  if (slitLevel2) operators.find((o) => o.id === stations[5].operatorIds[0])!.skills.a6 = 2;
  return { mode: "flow", ops, operators, stations, speeds: SPEEDS, allowancePct: 10, machinesAvailable: { plain: 42, mock: 18, ol: 3, bt: 3, iron: 2 }, hoursPerDay: 8 };
}

const a = evaluate(buildA(false));
checkNum("A garment SMV", a.garmentSmv, 20.85, 0.0001);
checkNum("A operators available", a.operatorsAvailable, 72, 0);
checkNum("A operators placed", a.operatorsPlaced, 68, 0);
checkNum("A theoretical target (72 operators, 100%)", a.theoreticalTarget, 207.19, 0.01);
checkNum("A output per hour", a.outputPerHour, 180, 0.0001);
checkNum("A balance efficiency", a.balanceEfficiency, 0.92, 0.005);
checkNum("A operators spare", a.operatorsSpare, 4, 0);
checkNum("A garments per operator per hour", a.outputPerHour / a.operatorsPlaced, 2.65, 0.005);
checkNum("A balanced target (10% allowance)", a.balancedTarget, 162, 0);
const need = (t: string) => (a.machines.find((m) => m.machineTypeId === t) || { needed: -1 }).needed;
check("A machines needed", need("plain") === 42 && need("mock") === 18 && need("ol") === 3 && need("bt") === 3 && need("iron") === 2, JSON.stringify(a.machines.map((m) => m.machineTypeId + ":" + m.needed)));
check("A machines short is zero when counts match", a.machines.every((m) => m.short === 0));
const boxGarage = a.stations[0];
checkNum("A Box garage with two operators", boxGarage.capacity, 184.6, 0.05);
checkNum("A Box garage operators needed at 207.19 an hour", (207.19 * 0.65) / 60, 2.24, 0.005);
check("A bottleneck is a 1.00 SMV station with 3 operators", a.stations.find((s) => s.id === a.bottleneckId)!.capacity === 180);

const a2 = evaluate(buildA(true));
checkNum("A with one level-2 slit operator", a2.outputPerHour, 162, 0.0001);
check("A level 2 bottleneck is the slit station", a2.bottleneckId === "st6", a2.bottleneckId);
{
  const inp2 = buildA(true);
  const slitOp = inp2.stations[5].operatorIds[0];
  checkNum("A level 2 speed", operatorSpeed(inp2.ops[5], inp2.operators.find((o) => o.id === slitOp)!, SPEEDS), 0.7, 0);
}

const mv = suggestMoves(buildA(true));
check("A suggests adding a free operator to the slit station", mv.length > 0 && mv[0].kind === "add" && mv[0].toStationId === "st6" && near(mv[0].after, 180, 0.01), mv.map((m) => m.text).join(" | "));
if (mv[0]) {
  const applied = evaluate(applyMove(buildA(true), mv[0]));
  checkNum("A applying the suggestion lifts output", applied.outputPerHour, 180, 0.0001);
}

// A level 0 operator never counts
{
  const inp = buildA(false);
  inp.operators.find((o) => o.id === inp.stations[5].operatorIds[0])!.skills.a6 = 0;
  const e = evaluate(inp);
  checkNum("A level 0 operator adds nothing", e.outputPerHour, 120, 0.0001);
  check("A level 0 operator raises a warning", e.warnings.some((w) => w.kind === "cannot"));
}

// ---- Example B: stages, men's denim jacket (B9) ----
const B: [string, number, number, string][] = [
  ["Fit side pockets", 1, 60, "Deli"],
  ["Stitch cuffs", 1, 60, "Thandi"],
  ["Join shoulders", 2, 30, "Thandi"],
  ["Fit sleeves", 2, 60, "Deli"],
  ["Close side seam", 1, 80, "Ningi"],
  ["Fit cuffs", 1, 45, "Thandi"],
  ["Stitch collars", 1, 40, "Mfundo"],
  ["Fit collars", 2, 50, "Thanda"],
  ["Counterseam collar", 1, 60, "Nokuthula"],
  ["Overlock collars", 2, 30, "Rose"],
  ["Fit belt", 2, 60, "Ally"],
  ["Zip fitting", 2, 60, "Ally"],
  ["Close collar", 2, 60, "Thanda"],
  ["Top stitch pocket", 1, 30, "Rose"],
  ["Prepare pockets", 1, 30, "Ningi"],
];

function buildB(): BalanceInput {
  const names = Array.from(new Set(B.map((r) => r[3])));
  const ops: BalOp[] = B.map((r, i) => ({ operationId: "b" + (i + 1), name: r[0], machineTypeId: "plain", smv: r[2] / 60, seq: i + 1 }));
  const operators: BalOperator[] = names.map((n) => ({ id: n.toLowerCase(), name: n, skills: {} }));
  const stations: Station[] = B.map((r, i) => {
    operators.find((o) => o.id === r[3].toLowerCase())!.skills["b" + (i + 1)] = 4;
    return { id: "sb" + (i + 1), stage: r[1], opIds: ["b" + (i + 1)], operatorIds: [r[3].toLowerCase()] };
  });
  return { mode: "stages", ops, operators, stations, speeds: SPEEDS, allowancePct: 10, qty: 160, changeoverMin: 20, hoursPerDay: 6 };
}

const b = evaluate(buildB());
const s1 = b.stages[0];
const s2 = b.stages[1];
checkNum("B garment SMV", b.garmentSmv, 12.5833, 0.0001);
checkNum("B stage 1 work content", s1.workContent, 6.75, 0.0001);
checkNum("B stage 2 work content", s2.workContent, 5.833, 0.001);
checkNum("B stage 1 busiest load", s1.busiestLoad, 1.833, 0.001);
checkNum("B stage 2 busiest load", s2.busiestLoad, 2.0, 0.001);
check("B stage 1 busiest is Ningi", s1.busiestOperatorId === "ningi", s1.busiestOperatorId);
check("B stage 2 busiest is Ally", s2.busiestOperatorId === "ally", s2.busiestOperatorId);
checkNum("B stage 1 pace", s1.pace, 32.73, 0.05);
checkNum("B stage 2 pace", s2.pace, 30.0, 0.05);
checkNum("B operators active stage 1 (Rose counted)", s1.operatorsActive, 6, 0);
checkNum("B operators active stage 2 (Rose counted)", s2.operatorsActive, 5, 0);
checkNum("B stage 1 balance efficiency", s1.balanceEfficiency, 0.614, 0.005);
checkNum("B stage 2 balance efficiency", s2.balanceEfficiency, 0.583, 0.005);
checkNum("B stage 1 sewing hours", s1.sewingHours, 4.89, 0.005);
checkNum("B stage 1 changeover hours", s1.changeoverHours, 0, 0);
checkNum("B stage 2 sewing hours", s2.sewingHours, 5.33, 0.005);
checkNum("B stage 2 changeover hours", s2.changeoverHours, 0.333, 0.001);
checkNum("B stage 2 total hours", s2.totalHours, 5.67, 0.005);
checkNum("B total hours", b.totalHours, 10.56, 0.01);
checkNum("B days", b.days === null ? -1 : b.days, 1.76, 0.01);
checkNum("B effective output per hour", b.outputPerHour, 15.2, 0.05);
checkNum("B earned hours", b.earnedHours, 33.56, 0.01);
checkNum("B paid hours", b.paidHours, 57.67, 0.05);
checkNum("B overall efficiency", b.balanceEfficiency, 0.582, 0.005);
checkNum("B operators placed", b.operatorsPlaced, 8, 0);

// ---- Auto balance: deterministic and never breaks the rules ----
{
  const inp = buildA(false);
  // Everyone present can do everything at level 3 or 4, so the auto balance has freedom.
  inp.operators = Array.from({ length: 72 }, (_, i) => ({ id: "p" + (i + 1), name: "Person " + String(i + 1).padStart(2, "0"), skills: Object.fromEntries(inp.ops.map((o, j) => [o.operationId, (i + j) % 4 === 0 ? 3 : 4])) }));
  inp.stations = [];
  const r1 = autoBalance(inp, 150);
  const r2 = autoBalance(inp, 150);
  check("Auto flow is deterministic", JSON.stringify(r1.stations) === JSON.stringify(r2.stations));
  const ev = evaluate({ ...inp, stations: r1.stations });
  check("Auto flow covers every station", ev.complete && r1.stations.length === 22, "stations " + r1.stations.length);
  check("Auto flow places nobody twice", new Set(r1.stations.flatMap((s) => s.operatorIds)).size === r1.stations.flatMap((s) => s.operatorIds).length);
  check("Auto flow reaches the target when people allow it", ev.outputPerHour >= 150 - 1e-6, "output " + ev.outputPerHour.toFixed(1));
  check("Auto flow keeps operators spare once the target is met", ev.operatorsSpare > 0 && ev.operatorsPlaced < 72, "spare " + ev.operatorsSpare);
}
{
  // Locked stations and locked operators stay put.
  const inp = buildA(false);
  inp.stations[5].locked = true;
  inp.stations[6].lockedOperatorIds = [inp.stations[6].operatorIds[0]];
  const before5 = JSON.stringify(inp.stations[5]);
  const r = autoBalance({ ...inp }, 200);
  const st5 = r.stations.find((s) => s.id === "st6")!;
  const st6 = r.stations.find((s) => s.id === "st7")!;
  check("Auto keeps a locked station exactly as it was", JSON.stringify(st5) === before5);
  check("Auto keeps a locked operator on their station", st6.operatorIds.indexOf(inp.stations[6].operatorIds[0]) >= 0);
}
{
  // Fewer operators than stations: neighbours on one machine are combined, or stages are suggested.
  const inp = buildA(false);
  inp.operators = inp.operators.slice(0, 12);
  inp.stations = [];
  const r = autoBalance(inp, 40);
  check("Auto flow suggests stages when it cannot fit", r.suggestStages === true && r.warnings.length > 0, r.warnings[0]);
}
{
  const inp = buildB();
  inp.stations = [];
  const r = autoBalance(inp);
  const r2 = autoBalance(inp);
  check("Auto stages is deterministic", JSON.stringify(r.stations) === JSON.stringify(r2.stations));
  const ev = evaluate({ ...inp, stations: r.stations });
  check("Auto stages gives every operation an operator", ev.complete && r.stations.every((s) => s.operatorIds.length === 1));
  check("Auto stages splits the 15 operations into 2 stages", new Set(r.stations.map((s) => s.stage)).size === 2, "stages " + Array.from(new Set(r.stations.map((s) => s.stage))).join(","));
  check("Auto stages finishes the order", ev.totalHours > 0 && isFinite(ev.totalHours), "hours " + ev.totalHours.toFixed(2));
  const by = autoBalance({ ...inp, stageCount: 3 });
  check("Auto stages honours a stage count", new Set(by.stations.map((s) => s.stage)).size === 3);
}

// Free operators helper
check("freeOperators lists the 4 spare operators", freeOperators(buildA(false)).length === 4);

console.log(failed === 0 ? "\nALL CHECKS PASSED" : "\n" + failed + " CHECK(S) FAILED");
process.exit(failed === 0 ? 0 : 1);
