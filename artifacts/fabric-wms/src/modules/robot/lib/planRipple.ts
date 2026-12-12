// The order plan as one line of work per sewing line: orders never overlap on a line. Moving an order pushes the ones behind it back, an
// order that is running or inside the frozen window stays where it is, and a delay on a running order pushes the rest of its line back.
// Pure TypeScript with no React in it, so it can be checked on its own (planRipple.check.ts).

import { addDays, nextWorking, planEnd, shiftWorking, type WorkCal } from "./planCalendar";

export type Blk = { id: string; lineId: string; startDay: string; plannedDays: number; status: string };
export type Move = { id: string; from: string; to: string };

const FROZEN_STATUS = ["running", "done"];
const dayAfter = (d: string, hol: WorkCal) => shiftWorking(d, 1, hol);
const calDiff = (a: string, b: string) => Math.round((Date.parse(a + "T00:00:00Z") - Date.parse(b + "T00:00:00Z")) / 86400000);

export type RippleOpts = {
  movedId?: string; // the order being dragged
  newStart?: string; // where it was dropped
  frozenUntil?: string; // orders that have not started but start on or before this day stay where they are
  endOverride?: Record<string, string>; // forecast end of a running order, when its output says it will finish later than planned
};

export type RippleResult = {
  moves: Move[]; // every order whose start changes, the dragged one included
  placed: Record<string, { start: string; end: string }>; // the new place of every order on the line
  movedStart: string; // where the dragged order ends up (it snaps after an order that is in the way)
  blocked: string; // set when the drop is not allowed
};

/** The new layout of one line. Nothing is written: the caller shows it first and applies it when the person agrees. */
export function ripple(blocks: Blk[], lineId: string, hol: WorkCal, o: RippleOpts = {}): RippleResult {
  const mine = blocks.filter((b) => b.lineId === lineId && b.status !== "cancelled");
  const startOf = (b: Blk) => nextWorking(b.id === o.movedId && o.newStart ? o.newStart : b.startDay, hol);
  const endOf = (b: Blk) => (o.endOverride && o.endOverride[b.id] ? o.endOverride[b.id] : planEnd(startOf(b), b.plannedDays, hol));
  const frozen = (b: Blk) => b.id !== o.movedId && (FROZEN_STATUS.indexOf(b.status) >= 0 || (!!o.frozenUntil && nextWorking(b.startDay, hol) <= o.frozenUntil));

  const result: RippleResult = { moves: [], placed: {}, movedStart: "", blocked: "" };
  const moved = o.movedId ? mine.find((b) => b.id === o.movedId) : undefined;
  if (o.movedId && !moved) {
    result.blocked = "That order is not on this line.";
    return result;
  }
  if (moved && o.newStart && o.frozenUntil && nextWorking(o.newStart, hol) <= o.frozenUntil && moved.status !== "running") {
    result.blocked = "The next working days are fixed. Drop the order after " + o.frozenUntil + ".";
    return result;
  }

  const order = [...mine].sort((a, b) => {
    const sa = startOf(a);
    const sb = startOf(b);
    if (sa !== sb) return sa < sb ? -1 : 1;
    if (a.id === o.movedId) return -1;
    if (b.id === o.movedId) return 1;
    if (frozen(a) !== frozen(b)) return frozen(a) ? -1 : 1;
    return a.id < b.id ? -1 : 1;
  });
  const fixed = order.filter(frozen).map((b) => ({ s: startOf(b), e: endOf(b) }));

  // A dropped order may not land on one that is already running.
  if (moved && o.newStart) {
    const s = startOf(moved);
    const e = planEnd(s, moved.plannedDays, hol);
    const hit = order.find((b) => frozen(b) && startOf(b) <= e && endOf(b) >= s);
    if (hit) {
      result.blocked = "That spot is taken by an order that is already running.";
      return result;
    }
  }

  let cursor = "";
  for (const b of order) {
    let s = startOf(b);
    let e = frozen(b) ? endOf(b) : planEnd(s, b.plannedDays, hol);
    if (!frozen(b)) {
      if (cursor && s < cursor) s = cursor;
      // Step over any fixed order that the block would run into.
      for (let guard = 0; guard < 50; guard++) {
        e = planEnd(s, b.plannedDays, hol);
        const hit = fixed.find((f) => f.s <= e && f.e >= s);
        if (!hit) break;
        s = dayAfter(hit.e, hol);
      }
    }
    result.placed[b.id] = { start: s, end: e };
    const next = dayAfter(e, hol);
    if (!cursor || next > cursor) cursor = next;
    const was = nextWorking(b.startDay, hol);
    if (s !== was) result.moves.push({ id: b.id, from: b.startDay, to: s });
    if (b.id === o.movedId) result.movedStart = s;
  }
  return result;
}

// ---- What is wrong with a planned order ----

export type PlanFlag = { kind: "late" | "tight" | "material"; text: string };

/** Flags for an order laid out between start and end: past its delivery date, close to it, or sewing before the fabric is due. */
export function flagsFor(startDay: string, endDay: string, info: { delivery?: string; material?: string; afterDays?: number }): PlanFlag[] {
  const out: PlanFlag[] = [];
  const after = info.afterDays === undefined ? 1 : info.afterDays;
  if (info.delivery) {
    const mustEnd = addDays(info.delivery, -after);
    const by = calDiff(endDay, mustEnd);
    if (by > 0) out.push({ kind: "late", text: "Ends " + by + " day" + (by === 1 ? "" : "s") + " after it must, for delivery on " + info.delivery });
    else if (by >= -2) out.push({ kind: "tight", text: "Only " + -by + " day" + (by === -1 ? "" : "s") + " to spare before the delivery date" });
  }
  if (info.material && startDay < info.material) {
    const by = calDiff(info.material, startDay);
    out.push({ kind: "material", text: "Starts " + by + " day" + (by === 1 ? "" : "s") + " before the fabric is due on " + info.material });
  }
  return out;
}

// ---- A first draft of the plan ----

export type DraftOrder = {
  orderId: string;
  orderNo: string;
  customer: string;
  style: string;
  garment: string;
  qty: number;
  delivery: string; // "" when there is none
  material: string; // the earliest the fabric can be sewn, "" when it is not known
};
export type DraftLine = { id: string; name: string; goalFor: (garment: string) => number; lastGarment: string; freeFrom: string };
export type DraftItem = {
  order: DraftOrder;
  lineId: string;
  lineName: string;
  start: string;
  end: string;
  days: number;
  dailyGoal: number;
  changeover: boolean;
  flags: PlanFlag[];
};
export type DraftResult = { items: DraftItem[]; unplaced: { order: DraftOrder; why: string }[] };

const CHANGEOVER_DAYS = 0.5; // a change of style costs about half a day of output

/**
 * Orders with the earliest delivery date go first. Each goes to the line that finishes it soonest, counting half a day for a change of
 * garment, and never before its fabric is due or before the line is free. The result is a proposal; nothing is saved here.
 */
export function draftSchedule(orders: DraftOrder[], lines: DraftLine[], today: string, hol: WorkCal, afterDays = 1): DraftResult {
  const res: DraftResult = { items: [], unplaced: [] };
  const free: Record<string, string> = {};
  const last: Record<string, string> = {};
  lines.forEach((l) => {
    free[l.id] = nextWorking(l.freeFrom && l.freeFrom > today ? l.freeFrom : today, hol);
    last[l.id] = l.lastGarment;
  });
  const sorted = [...orders].sort((a, b) => {
    const da = a.delivery || "9999-12-31";
    const db = b.delivery || "9999-12-31";
    if (da !== db) return da < db ? -1 : 1;
    return b.qty - a.qty;
  });
  for (const o of sorted) {
    let best: { line: DraftLine; start: string; end: string; days: number; goal: number; change: boolean; score: number } | null = null;
    for (const l of lines) {
      const goal = l.goalFor(o.garment);
      if (!(goal > 0) || !(o.qty > 0)) continue;
      const days = Math.round((o.qty / goal) * 100) / 100;
      let start = free[l.id];
      if (o.material && o.material > start) start = nextWorking(o.material, hol);
      const end = planEnd(start, days, hol);
      const change = !!last[l.id] && last[l.id].toLowerCase() !== o.garment.toLowerCase();
      // Finishing day as a number of days from today, plus the changeover.
      const score = calDiff(end, today) + (change ? CHANGEOVER_DAYS : 0);
      if (!best || score < best.score) best = { line: l, start, end, days, goal, change, score };
    }
    if (!best) {
      res.unplaced.push({ order: o, why: "No line has a time study for " + (o.garment || "this garment") + " yet." });
      continue;
    }
    free[best.line.id] = dayAfter(best.end, hol);
    last[best.line.id] = o.garment;
    res.items.push({
      order: o, lineId: best.line.id, lineName: best.line.name, start: best.start, end: best.end, days: best.days, dailyGoal: best.goal, changeover: best.change,
      flags: flagsFor(best.start, best.end, { delivery: o.delivery, material: o.material, afterDays }),
    });
  }
  res.items.sort((a, b) => (a.lineId === b.lineId ? (a.start < b.start ? -1 : 1) : a.lineName < b.lineName ? -1 : 1));
  return res;
}
