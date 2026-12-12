// Factory balancing across lines. Pure TypeScript like balance.ts: no React, so it runs with `npx tsx`.
//
// The question: given everybody who is in today, with their skills, where should each person work so that the factory
// as a whole earns the most minutes? Efficiency is earned minutes (units an hour x garment SMV) divided by the minutes
// the people are paid for. Everybody present is paid, so the people are a fixed number and the best mix is the one that
// earns the most minutes. A garment with a bigger SMV earns more per unit, so complexity is already in the numbers.
//
// Each line is valued with the one-line engine (autoBalance, flow mode, no target, so it uses everybody it can).
// A line is made of the people assigned to it. The search moves one person at a time to wherever it adds the most to the
// factory, keeps a move only when it gains enough, and never moves the same person twice. It suggests; it never applies.

import { autoBalance, evaluate, type BalOp, type BalOperator, type BalanceInput } from "./balance";

export type FactoryLine = {
  lineId: string;
  name: string;
  garment: string;
  ops: BalOp[];
  machinesAvailable?: Record<string, number>;
  homeKey?: string; // the line id operators use as their home line, to prefer home people when a tie is broken
  locked?: boolean; // left as it is: nobody moves in or out
  maxPeople?: number; // most people the line can seat (its headcount in Line details); no limit when empty
};

export type FactoryInput = {
  lines: FactoryLine[];
  operators: BalOperator[]; // everybody in scope today (present, and not on a line that is left out)
  assignment: Record<string, string>; // operator id -> line id, or "" when they are not on a running line
  speeds: Record<number, number>;
};

export type LineOutcome = {
  lineId: string;
  name: string;
  garment: string;
  smv: number;
  people: number;
  complete: boolean; // every operation has someone who can do it
  output: number; // units an hour (0 when not complete)
  earned: number; // earned minutes an hour (0 when not complete)
  efficiency: number; // earned / (people x 60)
  bottleneck: string; // the operation that limits the line
  machineShort: boolean;
  spare: number; // people on the line the balance could not use
  value: number; // what the search maximises: earned, or a tiny number that rewards covering operations
};

export type FactorySummary = { people: number; earned: number; efficiency: number; lines: LineOutcome[]; idle: number };

export type FactoryMove = {
  operatorId: string;
  name: string;
  fromLineId: string;
  toLineId: string;
  gainEarned: number; // factory earned minutes an hour added by this move
  text: string;
};

export type FactoryResult = { before: FactorySummary; after: FactorySummary; moves: FactoryMove[]; assignment: Record<string, string>; evaluations: number };

const EPS = 1e-9;
const MIN_GAIN = 3; // earned minutes an hour: about a twentieth of one person's hour, below that a move is noise
const r1 = (n: number) => Math.round(n * 10) / 10;

class Evaluator {
  private cache = new Map<string, LineOutcome>();
  public misses = 0;
  constructor(private input: FactoryInput) {}

  line(lineId: string): FactoryLine | undefined {
    return this.input.lines.find((l) => l.lineId === lineId);
  }

  outcome(line: FactoryLine, ids: string[]): LineOutcome {
    const sorted = ids.slice().sort();
    const key = line.lineId + "|" + sorted.join(",");
    const hit = this.cache.get(key);
    if (hit) return hit;
    this.misses++;
    const out = this.compute(line, sorted);
    this.cache.set(key, out);
    return out;
  }

  private compute(line: FactoryLine, ids: string[]): LineOutcome {
    const smv = line.ops.reduce((a, o) => a + o.smv, 0);
    const operators = ids.map((id) => this.input.operators.find((o) => o.id === id)).filter((o): o is BalOperator => !!o);
    const base: LineOutcome = { lineId: line.lineId, name: line.name, garment: line.garment, smv, people: operators.length, complete: false, output: 0, earned: 0, efficiency: 0, bottleneck: "", machineShort: false, spare: operators.length, value: 0 };
    if (!operators.length || !line.ops.length || smv <= 0) return base;
    const input: BalanceInput = {
      mode: "flow",
      ops: line.ops,
      operators,
      stations: [],
      speeds: this.input.speeds,
      allowancePct: 0,
      machinesAvailable: line.machinesAvailable,
      lineId: line.homeKey,
    };
    const auto = autoBalance(input);
    const ev = evaluate({ ...input, stations: auto.stations });
    const covered = ev.stations.length ? ev.stations.filter((s) => s.capacity > 0).length / ev.stations.length : 0;
    const machineShort = ev.machines.some((m) => m.short > 0);
    const bn = ev.stations.find((s) => s.id === ev.bottleneckId);
    if (!ev.complete) {
      // A line nobody can finish makes nothing, but covering more of its operations is worth a little, so people can be
      // brought in one at a time until it can run.
      return { ...base, bottleneck: bn ? bn.name : "", machineShort, value: 0.01 * smv * covered };
    }
    const earned = ev.outputPerHour * ev.garmentSmv;
    return {
      ...base,
      complete: true,
      output: ev.outputPerHour,
      earned,
      efficiency: operators.length > 0 ? earned / (operators.length * 60) : 0,
      bottleneck: bn ? bn.name : "",
      machineShort,
      spare: ev.operatorsSpare,
      value: earned,
    };
  }
}

function members(assign: Record<string, string>, lineId: string): string[] {
  return Object.keys(assign).filter((id) => assign[id] === lineId);
}

function summariseWith(input: FactoryInput, assign: Record<string, string>, e: Evaluator): FactorySummary {
  const lines = input.lines.map((l) => e.outcome(l, members(assign, l.lineId)));
  const people = input.operators.length;
  const earned = lines.reduce((a, l) => a + l.earned, 0);
  const idle = input.operators.filter((o) => !assign[o.id]).length;
  return { people, earned, efficiency: people > 0 ? earned / (people * 60) : 0, lines, idle };
}

export function summarise(input: FactoryInput, assign: Record<string, string>): FactorySummary {
  return summariseWith(input, assign, new Evaluator(input));
}

function canWork(operator: BalOperator, line: FactoryLine): boolean {
  return line.ops.some((o) => (operator.skills[o.operationId] || 0) > 0);
}

const ALLOC_MIN_GAIN = 0.5; // earned minutes an hour: below this a person adds nothing worth a seat

/**
 * Shares everybody who is in across the running lines from scratch. This is the daily morning job: there is a pool of
 * people and a list of lines, nobody needs a home line.
 *
 *   1. Staff each line so every one of its operations has somebody who can do it. Lines with the scarcest skills are
 *      done first, and each pick covers the most operations still uncovered (then the stronger person).
 *   2. Give each remaining person to the line where they add the most earned minutes, one at a time, until nobody adds
 *      anything worth a seat. A line never takes more than its headcount, and never more people than it has machines for.
 *
 * Locked lines keep the people they have. People who cannot add anything are left unassigned.
 */
export async function allocate(input: FactoryInput, opts?: { tick?: () => Promise<void> }): Promise<FactoryResult> {
  const ev = new Evaluator(input);
  const before = summariseWith(input, input.assignment, ev);
  const lineById = new Map(input.lines.map((l) => [l.lineId, l] as [string, FactoryLine]));
  const assign: Record<string, string> = {};
  input.operators.forEach((o) => {
    const f = input.assignment[o.id] || "";
    const l = f ? lineById.get(f) : undefined;
    assign[o.id] = l && l.locked ? f : "";
  });
  const free = () => input.operators.filter((o) => !assign[o.id]);
  let lastMiss = 0;
  const breathe = async () => {
    if (opts && opts.tick && ev.misses - lastMiss >= 20) {
      lastMiss = ev.misses;
      await opts.tick();
    }
  };
  const skill = (o: BalOperator, opId: string) => o.skills[opId] || 0;
  const open = input.lines.filter((l) => !l.locked && l.ops.length > 0 && l.ops.every((op) => input.operators.some((p) => skill(p, op.operationId) > 0)));

  // 1. Give every operation of each line its own person (a flow line has one station per operation), scarcest first.
  const scarcity = (l: FactoryLine) => Math.min(...l.ops.map((op) => input.operators.filter((p) => skill(p, op.operationId) > 0).length));
  const order = open.slice().sort((a, b) => scarcity(a) - scarcity(b) || b.ops.reduce((s, o) => s + o.smv, 0) - a.ops.reduce((s, o) => s + o.smv, 0) || a.lineId.localeCompare(b.lineId));
  for (const l of order) {
    const team: string[] = [];
    let ok = true;
    const todo = l.ops.slice();
    while (todo.length > 0 && ok) {
      // The operation with the fewest free people able to do it goes first, so rare skills are not used up elsewhere.
      let opIdx = 0;
      let opCount = Infinity;
      todo.forEach((op, i) => {
        const n = free().filter((p) => skill(p, op.operationId) > 0).length;
        if (n < opCount) {
          opCount = n;
          opIdx = i;
        }
      });
      const op = todo.splice(opIdx, 1)[0];
      const able = free().filter((p) => skill(p, op.operationId) > 0);
      if (!able.length) {
        ok = false;
        break;
      }
      // Highest level first (level 1 only when nobody is at 2 or more), then the person with the fewest other jobs on
      // this line, so all-rounders stay free for the operations only they can do.
      const strong = able.filter((p) => skill(p, op.operationId) >= 2);
      const pool = strong.length ? strong : able;
      const others = (p: BalOperator) => todo.filter((t) => skill(p, t.operationId) > 0).length;
      pool.sort((a, b) => skill(b, op.operationId) - skill(a, op.operationId) || others(a) - others(b) || a.id.localeCompare(b.id));
      team.push(pool[0].id);
      assign[pool[0].id] = l.lineId;
    }
    if (!ok || !ev.outcome(l, team).complete) team.forEach((id) => (assign[id] = "")); // somebody else took the people it needed
    await breathe();
  }

  // 2. Everybody else goes where they add the most.
  const running = open.filter((l) => members(assign, l.lineId).length > 0);
  const room = (l: FactoryLine) => (l.maxPeople && l.maxPeople > 0 ? l.maxPeople - members(assign, l.lineId).length : 1000);
  const gains = new Map<string, Map<string, number>>();
  const refresh = async (l: FactoryLine) => {
    const m = new Map<string, number>();
    gains.set(l.lineId, m);
    if (room(l) <= 0) return;
    const have = members(assign, l.lineId);
    const now = ev.outcome(l, have);
    for (const o of free()) {
      if (!canWork(o, l)) continue;
      const next = ev.outcome(l, have.concat(o.id));
      if (next.machineShort && !now.machineShort) continue;
      const g = next.value - now.value;
      if (g >= ALLOC_MIN_GAIN) m.set(o.id, g);
      await breathe();
    }
  };
  for (const l of running) await refresh(l);
  for (let guard = 0; guard < input.operators.length + 5; guard++) {
    let bestLine = "";
    let bestPerson = "";
    let bestGain = 0;
    gains.forEach((m, lineId) => {
      m.forEach((g, id) => {
        if (g > bestGain + EPS || (Math.abs(g - bestGain) <= EPS && bestGain > 0 && (id + lineId).localeCompare(bestPerson + bestLine) < 0)) {
          bestGain = g;
          bestLine = lineId;
          bestPerson = id;
        }
      });
    });
    if (!bestPerson) break;
    assign[bestPerson] = bestLine;
    gains.forEach((m) => m.delete(bestPerson));
    await refresh(lineById.get(bestLine)!);
  }

  const after = summariseWith(input, assign, ev);
  return { before, after, moves: placements(input, assign, after), assignment: assign, evaluations: ev.misses };
}

// Who ends up on a different line than they started on, for the list of suggested placements.
function placements(input: FactoryInput, assign: Record<string, string>, after: FactorySummary): FactoryMove[] {
  const lineById = new Map(input.lines.map((l) => [l.lineId, l] as [string, FactoryLine]));
  const moves: FactoryMove[] = [];
  input.operators.forEach((o) => {
    const from = input.assignment[o.id] || "";
    const to = assign[o.id] || "";
    if (from === to) return;
    const fromLine = from ? lineById.get(from) : undefined;
    if (!to) {
      // Somebody who was on a line and is not needed on any line now: released, so the result is what is applied.
      if (fromLine) moves.push({ operatorId: o.id, name: o.name, fromLineId: from, toLineId: "", gainEarned: 0, text: "Take " + o.name + " off " + fromLine.name + " (not needed on any line)." });
      return;
    }
    const toLine = lineById.get(to)!;
    const out = after.lines.find((x) => x.lineId === to);
    moves.push({
      operatorId: o.id,
      name: o.name,
      fromLineId: from,
      toLineId: to,
      gainEarned: out && out.people > 0 ? out.earned / out.people : 0,
      text: (fromLine ? "Move " + o.name + " from " + fromLine.name + " to " + toLine.name : "Put " + o.name + " on " + toLine.name) + ".",
    });
  });
  return moves.sort((a, b) => a.toLineId.localeCompare(b.toLineId) || a.name.localeCompare(b.name));
}

/** Shares everybody out from scratch, then spends a few swaps-of-line improving on that first answer. */
export async function allocateAndImprove(input: FactoryInput, opts?: { tick?: () => Promise<void>; improveMoves?: number }): Promise<FactoryResult> {
  const first = await allocate(input, opts);
  const second = await optimise({ ...input, assignment: first.assignment }, { maxMoves: opts && opts.improveMoves ? opts.improveMoves : 15, tick: opts && opts.tick });
  return {
    before: first.before,
    after: second.after,
    moves: placements(input, second.assignment, second.after),
    assignment: second.assignment,
    evaluations: first.evaluations + second.evaluations,
  };
}

/**
 * Finds the moves that raise the factory's earned minutes. `tick` is awaited now and then so a screen can stay
 * responsive while a big factory is worked out. Locked lines take no part.
 *
 * Each round it picks the best of two kinds of move:
 *   - one person to the line where they add the most, less what their own line loses (kept only above MIN_GAIN);
 *   - a batch of people who are idle or on a line that cannot run, brought to a line that cannot run yet until it can.
 * A line is only a target when everyone of its operations has somebody present who can do it.
 */
export async function optimise(input: FactoryInput, opts?: { maxMoves?: number; tick?: () => Promise<void> }): Promise<FactoryResult> {
  const maxMoves = opts && opts.maxMoves ? opts.maxMoves : 12;
  const ev = new Evaluator(input);
  const assign: Record<string, string> = { ...input.assignment };
  const before = summariseWith(input, assign, ev);
  const lineById = new Map(input.lines.map((l) => [l.lineId, l] as [string, FactoryLine]));
  const opById = new Map(input.operators.map((o) => [o.id, o] as [string, BalOperator]));
  const moved = new Set<string>();
  const moves: FactoryMove[] = [];
  let lastMiss = 0;
  const breathe = async () => {
    if (opts && opts.tick && ev.misses - lastMiss >= 20) {
      lastMiss = ev.misses;
      await opts.tick();
    }
  };

  // A line can only be finished if somebody present can do each of its operations.
  const coverable = new Map<string, boolean>();
  input.lines.forEach((l) => coverable.set(l.lineId, l.ops.length > 0 && l.ops.every((o) => input.operators.some((p) => (p.skills[o.operationId] || 0) > 0))));
  const target = (l: FactoryLine) => !l.locked && coverable.get(l.lineId) === true;

  type Choice = { ids: string[]; to: string; gain: number; kind: "single" | "batch" };
  const better = (a: Choice | null, b: Choice): boolean => !a || b.gain > a.gain + EPS || (Math.abs(b.gain - a.gain) <= EPS && (b.ids.join() + b.to).localeCompare(a.ids.join() + a.to) < 0);

  const record = (pick: Choice) => {
    const toLine = lineById.get(pick.to)!;
    const toBefore = ev.outcome(toLine, members(assign, pick.to));
    const fromIds = pick.ids.map((id) => assign[id] || "");
    pick.ids.forEach((id) => {
      assign[id] = pick.to;
      moved.add(id);
    });
    const toAfter = ev.outcome(toLine, members(assign, pick.to));
    pick.ids.forEach((id, i) => {
      const operator = opById.get(id)!;
      const fromLine = fromIds[i] ? lineById.get(fromIds[i]) : undefined;
      const parts: string[] = [];
      parts.push((fromLine ? "Move " + operator.name + " from " + fromLine.name + " to " + toLine.name : "Put " + operator.name + " (not on a line) on " + toLine.name) + ".");
      if (pick.kind === "batch") {
        if (i === pick.ids.length - 1) parts.push(toLine.name + " could not run before. With " + pick.ids.length + " more " + (pick.ids.length === 1 ? "person" : "people") + " it runs at " + r1(toAfter.output) + " an hour.");
        else parts.push("One of " + pick.ids.length + " people needed to get " + toLine.name + " running.");
      } else if (toAfter.complete && toBefore.complete) {
        parts.push(toLine.name + " goes from " + r1(toBefore.output) + " to " + r1(toAfter.output) + " an hour" + (toBefore.bottleneck ? ", easing " + toBefore.bottleneck : "") + ".");
      } else if (toAfter.complete) {
        parts.push(toLine.name + " can now run (" + r1(toAfter.output) + " an hour).");
      }
      if (fromLine && pick.kind === "single") {
        const nowIds = members(assign, fromLine.lineId);
        const fromAfter = ev.outcome(fromLine, nowIds);
        const fromWas = ev.outcome(fromLine, nowIds.concat(id));
        if (fromWas.complete && fromAfter.complete) parts.push(fromLine.name + " goes from " + r1(fromWas.output) + " to " + r1(fromAfter.output) + " an hour.");
        else if (fromWas.complete && !fromAfter.complete) parts.push(fromLine.name + " could no longer run.");
      }
      moves.push({ operatorId: id, name: operator.name, fromLineId: fromIds[i], toLineId: pick.to, gainEarned: pick.gain / pick.ids.length, text: parts.join(" ") });
    });
  };

  for (let step = 0; step < maxMoves && moved.size < maxMoves; step++) {
    let best: Choice | null = null;

    // One person at a time
    for (const operator of input.operators) {
      if (moved.has(operator.id)) continue;
      const from = assign[operator.id] || "";
      const fromLine = from ? lineById.get(from) : undefined;
      if (fromLine && fromLine.locked) continue;
      let loss = 0;
      if (fromLine) {
        const have = members(assign, from);
        loss = ev.outcome(fromLine, have.filter((x) => x !== operator.id)).value - ev.outcome(fromLine, have).value;
      }
      for (const to of input.lines) {
        if (to.lineId === from || !target(to) || !canWork(operator, to)) continue;
        const have = members(assign, to.lineId);
        const now = ev.outcome(to, have);
        const next = ev.outcome(to, have.concat(operator.id));
        if (next.machineShort && !now.machineShort) continue; // the line has no machine left for them
        const gain = next.value - now.value + loss;
        if (gain >= MIN_GAIN) {
          const pick: Choice = { ids: [operator.id], to: to.lineId, gain, kind: "single" };
          if (better(best, pick)) best = pick;
        }
        await breathe();
      }
    }

    // A batch of spare people that gets a stopped line running
    for (const to of input.lines) {
      if (!target(to)) continue;
      const have = members(assign, to.lineId);
      const base = ev.outcome(to, have);
      if (base.complete) continue;
      const spare = input.operators.filter((o) => {
        if (moved.has(o.id) || !canWork(o, to) || have.indexOf(o.id) >= 0) return false;
        const f = assign[o.id] || "";
        if (!f) return true;
        const fl = lineById.get(f);
        return !!fl && !fl.locked && !ev.outcome(fl, members(assign, f)).complete;
      });
      const cur = have.slice();
      const picked: string[] = [];
      let now = base;
      for (let k = 0; k < 8 && !now.complete; k++) {
        let pickId = "";
        let pickOut: LineOutcome | null = null;
        for (const o of spare) {
          if (cur.indexOf(o.id) >= 0) continue;
          const out = ev.outcome(to, cur.concat(o.id));
          if (out.value > now.value + EPS && (!pickOut || out.value > pickOut.value + EPS || (Math.abs(out.value - pickOut.value) <= EPS && o.id < pickId))) {
            pickId = o.id;
            pickOut = out;
          }
          await breathe();
        }
        if (!pickOut) break;
        cur.push(pickId);
        picked.push(pickId);
        now = pickOut;
      }
      if (now.complete && !now.machineShort && picked.length > 0 && picked.length + moved.size <= maxMoves) {
        const gain = now.value - base.value;
        if (gain >= MIN_GAIN) {
          const pick: Choice = { ids: picked, to: to.lineId, gain, kind: "batch" };
          if (better(best, pick)) best = pick;
        }
      }
    }

    if (!best) break;
    record(best);
    await breathe();
  }

  return { before, after: summariseWith(input, assign, ev), moves, assignment: assign, evaluations: ev.misses };
}