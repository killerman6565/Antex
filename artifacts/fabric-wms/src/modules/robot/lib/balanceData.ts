import type { BalOp, BalOperator, BalanceInput, BalanceResult, Station } from "./balance";
import type { Config } from "./calc";
import type { RefData, RefGarment, RefLine } from "@/lib/ref";

// Glue between the shared reference data, the time study, attendance and the balancing engine.

export type TaktOp = { id: string; name: string; seconds: string; cycles?: number[]; operator?: string; date?: string; operationId?: string; machineTypeId?: string };
export type TaktDoc = { garments: Record<string, TaktOp[]> };

export type AttendanceOperator = { id: string; name: string; homeLineId: string; status: string; workLineId: string; reason: string; note: string; minutesMissed?: number };
export type AttendanceLine = { lineId: string; name: string; rostered: number; present: number; absent: number; onLeave: number; absentPct: number | null };
// The roll call is for the whole factory: everybody on the roll, shared out to the lines each day.
export type AttendanceFactory = { rostered: number; present: number; assigned: number; absent: number; late: number; onLeave: number; training: number; absentPct: number | null };
export type AttendanceData = { date: string; operators: AttendanceOperator[]; lines: AttendanceLine[]; factory?: AttendanceFactory; reasons: { id: string; name: string }[] };

export type SavedBalance = {
  input: { mode: "flow" | "stages"; stations: Station[]; qty?: number; changeoverMin?: number; hoursPerDay?: number; stageCount?: number; targetPerHour?: number };
  result: BalanceResult;
  garment: { id: string; name: string };
  orderNo?: string;
  savedAt?: string;
};

export const lc = (s: unknown) => String(s === undefined || s === null ? "" : s).trim().toLowerCase();
export const WORKING = ["present", "late", "moved"];
export const STATUS_LABEL: Record<string, string> = { present: "Present", absent: "Absent", late: "Late", leave: "Leave", training: "Training", moved: "Moved" };

// The ref line that belongs to a Production Robot line: by link first, else by the same name.
export function refLineFor(ref: RefData, cfg: Config, robotLineId: string): RefLine | undefined {
  const name = (cfg.lines.find((l) => l.id === robotLineId) || { name: "" }).name;
  return ref.lines.find((l) => l.robotLineId === robotLineId) || ref.lines.find((l) => lc(l.name) === lc(name) && lc(name) !== "");
}

// The time study is kept per Production Robot garment. A reference garment finds it by the same name.
export function taktOpsFor(cfg: Config, takt: TaktDoc, garment: RefGarment | undefined): TaktOp[] {
  if (!garment) return [];
  const rg = cfg.garments.find((g) => lc(g.name) === lc(garment.name));
  return rg ? (takt.garments && takt.garments[rg.id]) || [] : [];
}

export function buildOps(ops: TaktOp[], ref: RefData): { ops: BalOp[]; skipped: string[] } {
  const out: BalOp[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  ops.forEach((t) => {
    const secs = parseFloat(t.seconds);
    if (!t.name || !t.name.trim()) return;
    if (!t.operationId || !isFinite(secs) || secs <= 0) {
      skipped.push(t.name);
      return;
    }
    if (seen.has(t.operationId)) return;
    seen.add(t.operationId);
    const lib = ref.operations.find((o) => o.id === t.operationId);
    out.push({ operationId: t.operationId, name: lib ? lib.name : t.name, machineTypeId: (lib && lib.machineTypeId) || t.machineTypeId || "", smv: secs / 60, seq: out.length + 1 });
  });
  return { ops: out, skipped };
}

export function speedsFrom(ref: RefData): Record<number, number> {
  const s: Record<number, number> = {};
  [1, 2, 3, 4].forEach((k) => (s[k] = Number(ref.skillSpeeds[String(k)]) || 0));
  return s;
}

export function operatorsFrom(ref: RefData, present: AttendanceOperator[]): BalOperator[] {
  return present.map((p) => {
    const refOp = ref.operators.find((o) => o.id === p.id);
    return { id: p.id, name: p.name, skills: ref.skills.levels[p.id] || {}, homeLineId: refOp ? refOp.homeLineId : undefined };
  });
}

export function machinesFrom(line: RefLine | undefined): Record<string, number> | undefined {
  if (!line || !line.machines) return undefined;
  const out: Record<string, number> = {};
  Object.keys(line.machines).forEach((k) => {
    const v = parseInt(line.machines![k], 10);
    if (isFinite(v) && v > 0) out[k] = v;
  });
  return Object.keys(out).length ? out : undefined;
}

export function presentFor(att: AttendanceData | null, lineId: string): AttendanceOperator[] {
  if (!att) return [];
  return att.operators.filter((o) => o.workLineId === lineId && WORKING.indexOf(o.status) >= 0);
}

// Keeps a saved or earlier balance usable when people or operations have changed since.
export function reuseStations(stations: Station[], input: BalanceInput): { stations: Station[]; dropped: string[] } {
  const opIds = new Set(input.ops.map((o) => o.operationId));
  const opIdsSeen = new Set<string>();
  const present = new Set(input.operators.map((o) => o.id));
  const dropped: string[] = [];
  const out: Station[] = [];
  stations.forEach((s) => {
    const keepOps = s.opIds.filter((id) => opIds.has(id) && !opIdsSeen.has(id));
    if (!keepOps.length) return;
    keepOps.forEach((id) => opIdsSeen.add(id));
    const ids = s.operatorIds.filter((id) => {
      const ok = present.has(id);
      if (!ok) dropped.push(id);
      return ok;
    });
    out.push({ ...s, opIds: keepOps, operatorIds: ids, lockedOperatorIds: s.lockedOperatorIds ? s.lockedOperatorIds.filter((id) => present.has(id)) : undefined });
  });
  // New operations in the time study that the saved balance did not have get their own empty station.
  input.ops.forEach((o) => {
    if (!opIdsSeen.has(o.operationId)) out.push({ id: "st-" + o.operationId, stage: 1, opIds: [o.operationId], operatorIds: [] });
  });
  return { stations: out, dropped };
}
