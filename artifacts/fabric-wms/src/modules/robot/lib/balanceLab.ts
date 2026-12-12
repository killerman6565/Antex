import { operatorSpeed, type BalOp, type BalOperator } from "./balance";

// Helpers for the Line balance practice tool. Pure functions, so they run with `npx tsx` and are checked in balanceLab.check.ts.

/**
 * Every skill level at full pace. Used to see a line at standard speed (the OEE base: the time study as it is, whoever is on the line), beside the
 * realistic view where each person works at the speed their skill level gives. A person who cannot do an operation (level 0) still cannot do it.
 */
export const STANDARD_SPEEDS: Record<number, number> = { 1: 100, 2: 100, 3: 100, 4: 100 };

/** How good a person is across the whole garment: their speed on each operation, weighted by how long the operation takes. 0 to 1. */
export function allRoundScore(ops: BalOp[], person: BalOperator, speeds: Record<number, number>): number {
  const total = ops.reduce((a, o) => a + o.smv, 0);
  if (total <= 0) return 0;
  return ops.reduce((s, o) => s + o.smv * operatorSpeed(o, person, speeds), 0) / total;
}

/**
 * The best n people for a garment. People are ranked by their weighted speed over the garment's operations, then the team is
 * checked so that every operation has someone who can do it: if one does not, the best specialist for it replaces the weakest
 * person who is not needed to cover another operation. Returns operator ids, best first.
 */
export function pickBest(ops: BalOp[], operators: BalOperator[], n: number, speeds: Record<number, number>): string[] {
  const count = Math.max(0, Math.min(Math.round(n) || 0, operators.length));
  if (count === 0 || ops.length === 0) return operators.slice(0, count).map((o) => o.id);
  const score = new Map(operators.map((p) => [p.id, allRoundScore(ops, p, speeds)]));
  const ranked = operators.slice().sort((a, b) => (score.get(b.id) || 0) - (score.get(a.id) || 0) || a.name.localeCompare(b.name));
  const chosen = ranked.slice(0, count);
  const can = (p: BalOperator, op: BalOp) => operatorSpeed(op, p, speeds) > 0;
  const coveredBy = (team: BalOperator[], op: BalOp) => team.filter((p) => can(p, op));

  for (const op of ops) {
    if (coveredBy(chosen, op).length > 0) continue;
    const specialist = ranked
      .filter((p) => chosen.indexOf(p) < 0 && can(p, op))
      .sort((a, b) => operatorSpeed(op, b, speeds) - operatorSpeed(op, a, speeds))[0];
    if (!specialist) continue; // nobody in the factory can do it: the balance will say so
    // The weakest person whose leaving does not leave another operation with nobody.
    const out = chosen
      .slice()
      .reverse()
      .find((p) => ops.every((o) => !can(p, o) || coveredBy(chosen, o).length > 1 || o === op));
    const victim = out || chosen[chosen.length - 1];
    chosen[chosen.indexOf(victim)] = specialist;
  }
  return chosen.map((p) => p.id);
}

/** Scales every operation so that the garment adds up to the SMV typed in (minutes). Returns the operations unchanged when there is nothing to scale. */
export function scaleToSmv(ops: BalOp[], smv: number): BalOp[] {
  const total = ops.reduce((a, o) => a + o.smv, 0);
  if (!(smv > 0) || !(total > 0)) return ops;
  const f = smv / total;
  return ops.map((o) => ({ ...o, smv: o.smv * f }));
}

// ---- Simple mode: people per operation, no names, no skills ----

/** Units an hour when `people` work an operation that takes `seconds` per garment. */
export const simpleCapacity = (seconds: number, people: number): number => (seconds > 0 && people > 0 ? (people * 3600) / seconds : 0);

/**
 * Spreads `total` people over the operations so the slowest one is as fast as it can be: everyone starts on one operation (the longest first when there
 * are too few people), then each extra person goes to whichever operation is slowest. Returns people per operation id.
 */
export function simpleAuto(ops: BalOp[], total: number): Record<string, number> {
  const out: Record<string, number> = {};
  ops.forEach((o) => (out[o.operationId] = 0));
  // Counted in halves: someone can work half a day on one operation and half on another. A half person is only handed out when the total has a .5 in it.
  let left = Math.max(0, Math.round(total * 2) || 0);
  for (const o of ops.slice().sort((a, b) => b.smv - a.smv)) { if (left < 2) break; out[o.operationId] = 1; left -= 2; }
  while (left >= 2 && ops.length > 0) {
    const slow = ops.slice().sort((a, b) => (simpleCapacity(a.smv * 60, out[a.operationId]) || 0) - (simpleCapacity(b.smv * 60, out[b.operationId]) || 0))[0];
    out[slow.operationId]++;
    left -= 2;
  }
  if (left === 1 && ops.length > 0) {
    const slow = ops.slice().sort((a, b) => (simpleCapacity(a.smv * 60, out[a.operationId]) || 0) - (simpleCapacity(b.smv * 60, out[b.operationId]) || 0))[0];
    out[slow.operationId] += 0.5;
  }
  return out;
}

// ---- Seating: people work in pairs on a bench, with a kanban table between benches ----

export type Seat = { op: string; who: string };
export type SeatStation = { name: string; people: string[] };

/**
 * Lays the line out in benches of two, in operation order. A station with one person shares a bench with the next station's first person; a station with
 * four people fills two benches. The last bench may have one seat. Returns the benches, left to right.
 */
export function seatBenches(stations: SeatStation[]): Seat[][] {
  const seats: Seat[] = [];
  stations.forEach((s) => s.people.forEach((who) => seats.push({ op: s.name, who })));
  const benches: Seat[][] = [];
  for (let i = 0; i < seats.length; i += 2) benches.push(seats.slice(i, i + 2));
  return benches;
}

/** Figures for a simple balance. Efficiency = the garment's seconds divided by (people placed x seconds per garment the line actually runs at): 1 means nobody waits. */
export function simpleStats(ops: BalOp[], people: Record<string, number>) {
  const n = (id: string) => people[id] || 0;
  const placed = ops.reduce((a, o) => a + n(o.operationId), 0);
  const complete = ops.length > 0 && ops.every((o) => n(o.operationId) > 0);
  const output = complete ? Math.min(...ops.map((o) => simpleCapacity(o.smv * 60, n(o.operationId)))) : 0;
  const garmentSecs = ops.reduce((a, o) => a + o.smv * 60, 0);
  const efficiency = output > 0 && placed > 0 ? (garmentSecs * output) / (placed * 3600) : 0;
  return { placed, complete, output, takt: output > 0 ? 3600 / output : 0, garmentSecs, efficiency };
}
