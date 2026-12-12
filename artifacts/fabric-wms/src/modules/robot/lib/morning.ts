import { autoBalance, evaluate, type BalanceInput, type BalanceResult } from "./balance";
import { STANDARD_SPEEDS } from "./balanceLab";
import { buildOps, machinesFrom, operatorsFrom, presentFor, refLineFor, speedsFrom, taktOpsFor, WORKING, type AttendanceData, type SavedBalance, type TaktDoc } from "./balanceData";
import { num, type Config } from "./calc";
import type { FactoryInput, FactoryLine } from "./factoryBalance";
import type { RefData } from "@/lib/ref";

// Shared by the guided Morning plan and the Factory balance page.

export type RunRow = {
  orderId?: string;
  orderNo?: string;
  customer?: string;
  style?: string;
  garmentId?: string;
  garment?: string;
  smv?: number | string;
  operators?: number | string;
  minutes?: number | string;
  efficiency?: number | string;
};

export type Skipped = { lineId: string; name: string; why: string };

export type Change = { operatorId: string; status: string; lineId?: string };

/**
 * Lines with no operation breakdown cannot use skills to choose their people, so the factory search leaves them out and everybody can end up on the
 * lines that have one. This gives each such line its share of the people who are in, by its seats (Settings, Lines). People not on any line go first;
 * after that people are taken from the lines that have a breakdown, the least skilled first, so those lines (whose target uses skills) keep their best people.
 * A line with a breakdown is never left with nobody. Returns the changes with the shares added.
 */
export function shareWithNoOps(att: AttendanceData, changes: Change[], lines: { lineId: string; seats: number; hasOps: boolean }[], skillSum: Record<string, number>): Change[] {
  const noOps = lines.filter((l) => !l.hasOps);
  if (!noOps.length) return changes;
  const out: Change[] = changes.map((c) => ({ ...c }));
  const present = att.operators.filter((o) => WORKING.indexOf(o.status) >= 0);
  const at = new Map<string, string>();
  present.forEach((o) => at.set(o.id, o.workLineId || ""));
  out.forEach((c) => { if (c.status === "moved" && c.lineId) at.set(c.operatorId, c.lineId); else if (c.status === "present") at.set(c.operatorId, ""); });
  const put = (id: string, lineId: string) => {
    const i = out.findIndex((c) => c.operatorId === id);
    const c: Change = { operatorId: id, status: "moved", lineId };
    if (i >= 0) out[i] = c; else out.push(c);
    at.set(id, lineId);
  };
  const seatsOf = (l: { seats: number }) => Math.max(1, l.seats || 0);
  const totalSeats = lines.reduce((a, l) => a + seatsOf(l), 0);
  const noOpsIds = new Set(noOps.map((l) => l.lineId));
  const onLine = (lineId: string) => present.filter((o) => at.get(o.id) === lineId).length;
  const loose = present.filter((o) => !at.get(o.id));
  const donors = present
    .filter((o) => { const l = at.get(o.id); return !!l && !noOpsIds.has(l); })
    .sort((a, b) => (skillSum[a.id] || 0) - (skillSum[b.id] || 0) || a.name.localeCompare(b.name));
  for (const l of noOps) {
    const want = Math.max(1, Math.round((present.length * seatsOf(l)) / totalSeats));
    while (onLine(l.lineId) < want) {
      let p = loose.shift();
      if (!p) {
        const i = donors.findIndex((d) => onLine(at.get(d.id) || "") > 1);
        if (i >= 0) p = donors.splice(i, 1)[0];
      }
      if (!p) break;
      put(p.id, l.lineId);
    }
  }
  // Anyone still not on a line (nobody else needed them) goes to the no-breakdown lines, one each in turn.
  let n = 0;
  present.filter((o) => !at.get(o.id)).forEach((o) => { put(o.id, noOps[n % noOps.length].lineId); n++; });
  return out;
}

// What goes into the search for who works where: the lines running today with a time study, and the people free to move.
export function buildFactoryInput(cfg: Config, ref: RefData, takt: TaktDoc, att: AttendanceData, runs: Record<string, RunRow>, locked: string[]): { input: FactoryInput; skipped: Skipped[]; fixedCount: number } {
  const lines: FactoryLine[] = [];
  const skipped: Skipped[] = [];
  const fixed = new Set<string>(); // lines left out: their people stay where they are
  cfg.lines.forEach((l) => {
    const run = runs[l.id];
    if (!run || !run.garmentId) {
      skipped.push({ lineId: l.id, name: l.name, why: "Nothing set up to run today, so its people are free to move." });
      return;
    }
    const garment = ref.garments.find((g) => g.id === run.garmentId);
    const ops = buildOps(taktOpsFor(cfg, takt, garment), ref).ops;
    if (!garment || ops.length === 0) {
      fixed.add(l.id);
      skipped.push({ lineId: l.id, name: l.name, why: "No time study for " + (run.garment || "its garment") + ", so it is left as it is." });
      return;
    }
    const rl = refLineFor(ref, cfg, l.id);
    const seats = rl ? parseInt(rl.operators, 10) : 0;
    lines.push({ lineId: l.id, name: l.name, garment: garment.name, ops, machinesAvailable: machinesFrom(rl), homeKey: rl ? rl.id : undefined, locked: locked.indexOf(l.id) >= 0, maxPeople: seats > 0 ? seats : undefined });
  });
  const present = att.operators.filter((o) => WORKING.indexOf(o.status) >= 0 && !fixed.has(o.workLineId));
  const lineIds = new Set(lines.map((l) => l.lineId));
  const assignment: Record<string, string> = {};
  present.forEach((o) => {
    assignment[o.id] = lineIds.has(o.workLineId) ? o.workLineId : "";
  });
  const input: FactoryInput = { lines, operators: operatorsFrom(ref, present), assignment, speeds: speedsFrom(ref) };
  return { input, skipped, fixedCount: att.operators.filter((o) => WORKING.indexOf(o.status) >= 0 && fixed.has(o.workLineId)).length };
}

export type LineBalance = { ok: true; doc: SavedBalance; result: BalanceResult; people: number; smv: number } | { ok: false; why: string };

// Balances one line for the people on it today, the same way the Balance step of Line setup does when it opens.
// standard: work out the balance at standard speed (every skill level at full pace) instead of at each person's skill speed.
export function balanceLine(cfg: Config, ref: RefData, takt: TaktDoc, att: AttendanceData, lineId: string, run: RunRow, opts?: { standard?: boolean }): LineBalance {
  const garment = ref.garments.find((g) => g.id === run.garmentId);
  if (!garment) return { ok: false, why: "No garment chosen" };
  const built = buildOps(taktOpsFor(cfg, takt, garment), ref);
  if (!built.ops.length) return { ok: false, why: "No time study for " + garment.name };
  const present = presentFor(att, lineId);
  if (!present.length) return { ok: false, why: "Nobody is on this line" };
  const operators = operatorsFrom(ref, present);
  const line = refLineFor(ref, cfg, lineId);
  const allowance = line && num(line.allowance) > 0 ? num(line.allowance) : line && line.allowance === "0" ? 0 : 10;
  const eff = line && num(line.efficiency) > 0 ? num(line.efficiency) : 65;
  const smv = built.ops.reduce((a, o) => a + o.smv, 0);
  const simple = smv > 0 ? Math.round((operators.length * 60 * (eff / 100)) / smv) : 0;
  const hours = line && num(line.minutesPerDay) > 0 ? num(line.minutesPerDay) / 60 : 8;
  const input: BalanceInput = {
    mode: "flow",
    ops: built.ops,
    operators,
    stations: [],
    speeds: opts && opts.standard ? STANDARD_SPEEDS : speedsFrom(ref),
    allowancePct: allowance,
    targetPerHour: simple > 0 ? simple : undefined,
    changeoverMin: 20,
    hoursPerDay: hours,
    machinesAvailable: machinesFrom(line),
    lineId: line ? line.id : undefined,
  };
  const out = autoBalance(input, input.targetPerHour);
  const result = evaluate({ ...input, stations: out.stations });
  const doc: SavedBalance = {
    input: { mode: "flow", stations: out.stations, changeoverMin: 20, hoursPerDay: hours },
    result,
    garment: { id: garment.id, name: garment.name },
    orderNo: run.orderNo || undefined,
    savedAt: new Date().toISOString(),
  };
  return { ok: true, doc, result, people: operators.length, smv };
}
