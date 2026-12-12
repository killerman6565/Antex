import { addDays, blockDays, nextWorking, planEnd, shiftWorking, workingOffset } from "./planCalendar";
import type { WorkCal } from "./planCalendar";

export type PlanActual = { sewn: number; firstDay: string; lastDay: string; days: number; efficiency: number | null };
export type PlanRow = {
  id: string;
  orderId: string;
  orderNo: string;
  customer: string;
  style: string;
  garment: string;
  lineId: string;
  startDay: string;
  qty: number;
  smv: number;
  dailyGoal: number;
  plannedDays: number;
  status: "planned" | "running" | "done" | "cancelled";
  actualStart: string;
  actualEnd: string;
  note: string;
  actual: PlanActual;
};

export type PlanStats = {
  plannedStart: string;
  plannedEnd: string;
  actualStart: string;
  actualEnd: string;
  plannedDays: number;
  actualDays: number; // days with output so far
  projectedDays: number | null; // total days at the current pace (actual days for a finished order)
  variance: number | null; // days late (+) or early (-) against the plan
  projectedEnd: string;
  pct: number; // output to date / quantity, 0..100+
  flag: "none" | "ok" | "amber" | "red";
  flagText: string;
};

const r1 = (v: number) => Math.round(v * 10) / 10;

// Planned against actual for one order. Amber is up to 2 working days late at the current pace, red is more or already late.
export function planStats(p: PlanRow, holidays: WorkCal, today: string): PlanStats {
  const plannedStart = nextWorking(p.startDay, holidays);
  const plannedEnd = planEnd(p.startDay, p.plannedDays, holidays);
  const a = p.actual;
  const actualStart = p.actualStart || a.firstDay;
  const done = p.status === "done";
  const actualEnd = done ? p.actualEnd || a.lastDay : "";
  const avg = a.days > 0 ? a.sewn / a.days : 0;
  const remaining = Math.max(0, p.qty - a.sewn);
  let projectedDays: number | null = null;
  let projectedEnd = "";
  if (done) {
    projectedDays = a.days;
    projectedEnd = actualEnd;
  } else if (avg > 0) {
    const left = remaining / avg;
    projectedDays = a.days + left;
    const base = a.lastDay || today;
    projectedEnd = shiftWorking(base, blockDays(left), holidays);
    if (projectedEnd < today) projectedEnd = nextWorking(today, holidays);
  }
  const variance = projectedDays === null ? null : r1(projectedDays - p.plannedDays);
  const pct = p.qty > 0 ? (a.sewn / p.qty) * 100 : 0;

  let flag: PlanStats["flag"] = "none";
  let flagText = "";
  if (p.status === "cancelled") {
    flagText = "Cancelled";
  } else if (done) {
    const late = actualEnd ? workingOffset(plannedEnd, actualEnd, holidays) : 0;
    flag = late > 0 ? "red" : "ok";
    flagText = late > 0 ? "Finished " + late + " working day" + (late === 1 ? "" : "s") + " late" : "Finished on time";
  } else if (p.status === "running" && projectedEnd) {
    const late = workingOffset(plannedEnd, projectedEnd, holidays);
    flag = late <= 0 ? "ok" : late <= 2 ? "amber" : "red";
    flagText = late <= 0 ? "On track" : "Projected " + late + " working day" + (late === 1 ? "" : "s") + " late";
  } else if (p.status === "planned" && plannedStart < today) {
    flag = "red";
    flagText = "Planned to start " + workingOffset(plannedStart, nextWorking(today, holidays), holidays) + " working day(s) ago, no output yet";
  }
  return { plannedStart, plannedEnd, actualStart, actualEnd, plannedDays: p.plannedDays, actualDays: a.days, projectedDays, variance, projectedEnd, pct, flag, flagText };
}

// Working days still to go on the line from today, from the plan (or the projection when the order is running).
export function daysToGo(p: PlanRow, st: PlanStats, holidays: WorkCal, today: string): number | null {
  if (p.status === "cancelled" || p.status === "done") return null;
  const end = st.projectedEnd || st.plannedEnd;
  const from = nextWorking(today, holidays);
  return end >= from ? workingOffset(from, end, holidays) + 1 : 0;
}

export { addDays };
