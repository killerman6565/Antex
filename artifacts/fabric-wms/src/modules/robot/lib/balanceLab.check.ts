// Checks for balanceLab.ts. Run with: npx tsx artifacts/fabric-wms/src/modules/robot/lib/balanceLab.check.ts
import { autoBalance, evaluate, type BalOp, type BalOperator } from "./balance";
import { STANDARD_SPEEDS, allRoundScore, pickBest, scaleToSmv, seatBenches, simpleAuto, simpleCapacity, simpleStats } from "./balanceLab";
import { garmentSmv, type Station } from "./balance";

let failed = 0;
function check(name: string, ok: boolean, detail?: string) {
  if (!ok) failed++;
  console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " (" + detail + ")" : ""));
}
const SPEEDS = { 1: 50, 2: 70, 3: 85, 4: 100 };
const op = (id: string, smv: number, seq: number): BalOp => ({ operationId: id, name: id, machineTypeId: "m", smv, seq });
const person = (id: string, skills: Record<string, number>): BalOperator => ({ id, name: id, skills });

const ops = [op("collar", 1, 1), op("sleeve", 1, 2), op("hem", 1, 3), op("bartack", 0.2, 4)];
const people: BalOperator[] = [
  person("ace", { collar: 4, sleeve: 4, hem: 4 }),
  person("good", { collar: 3, sleeve: 3, hem: 3 }),
  person("ok", { collar: 2, sleeve: 2, hem: 2 }),
  person("weak", { collar: 1, sleeve: 1, hem: 1 }),
  person("bartacker", { bartack: 4 }),
];

check("all-round score is higher for the better person", allRoundScore(ops, people[0], SPEEDS) > allRoundScore(ops, people[1], SPEEDS));
check("a person with no matching skill scores 0 on everything they cannot do", allRoundScore([op("x", 1, 1)], people[0], SPEEDS) === 0);

let best = pickBest(ops, people, 2, SPEEDS);
check("two best: the ace and the good one cover collar, sleeve, hem but nobody can do the bartack, so the bartacker is swapped in", best.indexOf("bartacker") >= 0 && best.length === 2, best.join());
check("the swap takes out the weakest of the pair, not the ace", best.indexOf("ace") >= 0, best.join());

best = pickBest(ops, people, 3, SPEEDS);
check("three best: ace, good and the bartacker", best.slice().sort().join() === "ace,bartacker,good", best.join());

best = pickBest(ops.slice(0, 3), people, 3, SPEEDS);
check("without the bartack the three best are simply the top three", best.slice().sort().join() === "ace,good,ok", best.join());

best = pickBest(ops, people, 99, SPEEDS);
check("asking for more people than there are returns everyone", best.length === people.length);
check("asking for none returns none", pickBest(ops, people, 0, SPEEDS).length === 0);
check("no operations: first n people", pickBest([], people, 2, SPEEDS).length === 2);

// A team picked this way balances at least as well as the same number of the weakest people.
const input = (team: BalOperator[]) => ({ mode: "flow" as const, ops, operators: team, stations: [], speeds: SPEEDS, allowancePct: 10 });
const pick = (ids: string[]) => people.filter((p) => ids.indexOf(p.id) >= 0);
const bestTeam = pick(pickBest(ops, people, 4, SPEEDS));
const worstTeam = pick(["weak", "ok", "bartacker", "good"]);
const rb = evaluate({ ...input(bestTeam), stations: autoBalance(input(bestTeam)).stations });
const rw = evaluate({ ...input(worstTeam), stations: autoBalance(input(worstTeam)).stations });
check("the best four make the garment faster than a weaker four", rb.outputPerHour >= rw.outputPerHour, rb.outputPerHour.toFixed(1) + " vs " + rw.outputPerHour.toFixed(1));
check("the best four can do every operation", rb.complete === true);

// Manual SMV
const scaled = scaleToSmv(ops, 6);
check("scaling to a typed SMV makes the garment add up to it", Math.abs(scaled.reduce((a, o) => a + o.smv, 0) - 6) < 1e-9);
check("scaling keeps each operation's share", Math.abs(scaled[0].smv / scaled[1].smv - 1) < 1e-9);
check("a typed SMV of 0 changes nothing", scaleToSmv(ops, 0) === ops);
check("no operations: nothing to scale", scaleToSmv([], 5).length === 0);

// Skills speed the target: three level-2 people give a lower hourly output than three level-4 people on the same garment.
const lvl = (n: number) => ["a", "b", "c", "d"].slice(0, 3).map((id) => person(id + n, { collar: n, sleeve: n, hem: n }));
const run = (team: BalOperator[]) => evaluate({ ...input(team), ops: ops.slice(0, 3), operators: team, stations: autoBalance({ ...input(team), ops: ops.slice(0, 3), operators: team }).stations }).outputPerHour;
const o2 = run(lvl(2)), o4 = run(lvl(4));
check("level 2 people give a lower output than level 4 on the same garment", o2 < o4, o2.toFixed(1) + " vs " + o4.toFixed(1));
check("the ratio matches the speeds (70% against 100%)", Math.abs(o2 / o4 - 0.7) < 0.02, (o2 / o4).toFixed(3));


// ---- The Lauren girls top from the 2 December meeting, checked against the hand calculation ----
// Seconds per operation, as read out: join shoulder 31.2, fit neckband 56.8, fit binding 15.8, tack neck binding 28.4, fit label 26.6, fit sleeve 51.2,
// side seam 47.2, then 36.6 and 38.6 (the two hems). They add up to 332.4 seconds, 5.54 minutes. The line had 2, 2, 1, 2, 2, 2, 4, 2 and 2 people.
const lauren: [string, number, number][] = [["shoulder", 31.2, 2], ["neckband", 56.8, 2], ["binding", 15.8, 1], ["tack", 28.4, 2], ["label", 26.6, 2], ["sleeve", 51.2, 2], ["sideseam", 47.2, 4], ["hem1", 36.6, 2], ["hem2", 38.6, 2]];
const lops: BalOp[] = lauren.map(([id, secs], i) => ({ operationId: id, name: id, machineTypeId: "m", smv: secs / 60, seq: i + 1 }));
const crew: BalOperator[] = Array.from({ length: 19 }, (_v, i) => ({ id: "p" + i, name: "p" + i, skills: Object.fromEntries(lauren.map(([id]) => [id, 3])) }));
let next = 0;
const stationsL: Station[] = lauren.map(([id, , n]) => ({ id: "st-" + id, stage: 1, opIds: [id], operatorIds: Array.from({ length: n }, () => "p" + next++) }));
const lin = (speeds: Record<number, number>) => ({ mode: "flow" as const, ops: lops, operators: crew, stations: stationsL, speeds, allowancePct: 10 });
check("the garment adds up to 332.4 seconds, 5.54 minutes", Math.abs(garmentSmv(lin(SPEEDS)) * 60 - 332.4) < 1e-6, (garmentSmv(lin(SPEEDS)) * 60).toFixed(2));
const std = evaluate(lin(STANDARD_SPEEDS)), skl = evaluate(lin(SPEEDS));
check("at standard speed the line makes 126.8 an hour, held back by the neckband (the hand calculation: 2 people x 3600 / 56.8 = 126)", Math.abs(std.outputPerHour - 126.76) < 0.05 && std.bottleneckId === "st-neckband", std.outputPerHour.toFixed(2) + " " + std.bottleneckId);
check("with everyone at level 3 (85% of standard) the same line makes 107.7, the 108 on screen in the meeting", Math.abs(skl.outputPerHour - 107.75) < 0.05, skl.outputPerHour.toFixed(2));
check("the gap is exactly the skill speed: 85 percent", Math.abs(skl.outputPerHour / std.outputPerHour - 0.85) < 1e-6, (skl.outputPerHour / std.outputPerHour).toFixed(4));
check("skill levels off changes the line, not the people: the same stations are used in both views", std.stations.length === skl.stations.length && std.bottleneckId === skl.bottleneckId);
check("standard speed still does not let someone with no skill work an operation", (() => { const blank: BalOperator[] = [{ id: "z", name: "z", skills: {} }]; const e = evaluate({ mode: "flow", ops: lops.slice(0, 1), operators: blank, stations: [{ id: "st-shoulder", stage: 1, opIds: ["shoulder"], operatorIds: ["z"] }], speeds: STANDARD_SPEEDS, allowancePct: 10 }); return e.outputPerHour === 0 || e.complete === false; })());
// The best balance from the meeting: with 18 operators the app found 70% balance efficiency and about 167 an hour. Skill levels all 3 here, so the shape is checked, not the exact figure.
const auto = autoBalance({ mode: "flow", ops: lops, operators: crew.slice(0, 18), stations: [], speeds: STANDARD_SPEEDS, allowancePct: 10 });
const ea = evaluate({ mode: "flow", ops: lops, operators: crew.slice(0, 18), stations: auto.stations, speeds: STANDARD_SPEEDS, allowancePct: 10 });
check("balancing automatically with 18 people beats the hand set-up of 19", ea.outputPerHour > std.outputPerHour, ea.outputPerHour.toFixed(1) + " vs " + std.outputPerHour.toFixed(1));
check("and every operation has someone on it", ea.complete === true);

// ---- Simple mode and seating ----
check("simple capacity: 2 people on a 56.8 second operation make 126.8 an hour", Math.abs(simpleCapacity(56.8, 2) - 126.76) < 0.01);
check("simple capacity: nobody or no time gives 0", simpleCapacity(50, 0) === 0 && simpleCapacity(0, 2) === 0);
const sp = simpleAuto(lops, 19);
check("spreading 19 people puts at least one on every operation", lops.every((o) => sp[o.operationId] >= 1) && Object.values(sp).reduce((a, b) => a + b, 0) === 19);
check("spreading gives the longest operation (neckband) the most people", sp["neckband"] >= sp["binding"] && sp["neckband"] === Math.max(...Object.values(sp)));
const spOut = Math.min(...lops.map((o) => simpleCapacity(o.smv * 60, sp[o.operationId])));
check("the spread of 19 beats the hand set-up of 19 (126.8 an hour)", spOut > 126.76, spOut.toFixed(1));
const few = simpleAuto(lops, 3);
check("with fewer people than operations the longest operations get them", Object.values(few).reduce((a, b) => a + b, 0) === 3 && few["neckband"] === 1 && few["binding"] === 0);
const bn = seatBenches([{ name: "A", people: ["a1"] }, { name: "B", people: ["b1", "b2", "b3"] }, { name: "C", people: ["c1"] }]);
check("seating pairs people in operation order: A and B share a bench, B and B the next, C alone on the last", bn.length === 3 && bn[0].map((s) => s.op).join() === "A,B" && bn[1].map((s) => s.op).join() === "B,B" && bn[2].map((s) => s.op).join() === "C");
check("seating an odd number leaves a single seat on the last bench", seatBenches([{ name: "A", people: ["x", "y", "z"] }]).map((b) => b.length).join() === "2,1");
check("seating nobody gives no benches", seatBenches([]).length === 0);

const hand = simpleStats(lops, Object.fromEntries(lauren.map(([id, , n]) => [id, n])));
check("simple stats on the Lauren set-up: 19 people, 126.8 an hour, about 62 percent efficient", hand.placed === 19 && Math.abs(hand.output - 126.76) < 0.01 && Math.abs(hand.efficiency - 0.6166) < 0.002, hand.efficiency.toFixed(4));
check("simple stats: an operation with nobody means no output and no efficiency", (() => { const s = simpleStats(lops, { shoulder: 2 }); return !s.complete && s.output === 0 && s.efficiency === 0; })());
check("the even spread is at least as efficient as the hand set-up", simpleStats(lops, simpleAuto(lops, 19)).efficiency >= hand.efficiency);
const half = simpleAuto(lops, 18.5);
check("spreading 18.5 people gives exactly one half person, on the slowest operation", Object.values(half).reduce((a, b) => a + b, 0) === 18.5 && Object.values(half).filter((v) => v % 1 !== 0).length === 1, JSON.stringify(half));
check("half a person gives 2.5 people a capacity of 2.5 x 3600 / seconds", Math.abs(simpleCapacity(50, 2.5) - 180) < 1e-9);
check("Simple mode balance efficiency equals the Advanced figure for the same people at standard speed", Math.abs(hand.efficiency - std.balanceEfficiency) < 1e-9, hand.efficiency.toFixed(4) + " vs " + std.balanceEfficiency.toFixed(4));
console.log(failed ? failed + " FAILED" : "ALL PASSED");
process.exit(failed ? 1 : 0);
