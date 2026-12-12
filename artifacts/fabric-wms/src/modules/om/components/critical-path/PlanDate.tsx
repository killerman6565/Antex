import { useEffect, useState } from "react";
import { Link } from "wouter";
import { differenceInCalendarDays, format, parseISO } from "date-fns";
import { nextWorking, planEnd } from "@/modules/robot/lib/planCalendar";

type PlanRow = { orderId: string; startDay: string; plannedDays: number; qty: number; dailyGoal: number; status: string; lineId: string };
type PlanData = { plans: PlanRow[]; holidays: string[]; at: number };

// One fetch shared by every step on the page, kept for 20 seconds.
let cache: PlanData | null = null;
let inflight: Promise<PlanData> | null = null;
async function loadPlans(): Promise<PlanData> {
  if (cache && Date.now() - cache.at < 20_000) return cache;
  if (!inflight) {
    inflight = (async () => {
      const [p, c] = await Promise.all([
        fetch("/api/robot/ext/plan").then((r) => (r.ok ? r.json() : { plans: [] })).catch(() => ({ plans: [] })),
        fetch("/api/robot/config").then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
      ]);
      cache = { plans: Array.isArray(p.plans) ? p.plans : [], holidays: Array.isArray((c as any).holidays) ? (c as any).holidays : [], at: Date.now() };
      return cache;
    })().finally(() => {
      inflight = null;
    });
  }
  return inflight;
}

const dmy = (s: string) => format(parseISO(s), "d MMM");

// Beside the Sewing start and Sewing end steps: where the Production plan puts this order (its Gantt bar), set against the step's target date.
// The bar is as long as the units divided by the daily output the line can do. When the plan puts the step after its target date the note
// flashes red, so a late order shows before anyone has entered an actual date.
export function PlanDate({ orderId, kind, target, actual }: { orderId: string; kind: "start" | "end"; target: string; actual: string | null }) {
  const [d, setD] = useState<PlanData | null>(null);

  useEffect(() => {
    let gone = false;
    loadPlans().then((x) => {
      if (!gone) setD(x);
    });
    return () => {
      gone = true;
    };
  }, [orderId]);

  if (!d) return null;
  const mine = d.plans.filter((p) => String(p.orderId) === orderId && p.status !== "cancelled" && p.startDay);
  if (mine.length === 0) return null;
  const starts = mine.map((p) => nextWorking(p.startDay, d.holidays)).sort();
  const ends = mine.map((p) => planEnd(p.startDay, p.plannedDays, d.holidays)).sort();
  const start = starts[0];
  const end = ends[ends.length - 1];
  const units = mine.reduce((a, p) => a + (Number(p.qty) || 0), 0);
  const days = mine.reduce((a, p) => a + (Number(p.plannedDays) || 0), 0);
  const day = kind === "start" ? start : end;
  const late = !actual && !!target && day > target;
  const by = late ? differenceInCalendarDays(parseISO(day), parseISO(target)) : 0;

  const text =
    kind === "start"
      ? "Plan: sewing starts " + dmy(start)
      : "Plan: sewing ends " + dmy(end) + " (" + units.toLocaleString("en-ZA") + " units, about " + Math.round(days * 10) / 10 + " days of output)";

  return (
    <div
      className={"flex flex-wrap items-center gap-2 rounded border px-2 py-1 text-xs " + (late ? "alert-pulse border-red-500 bg-red-50 font-semibold text-red-800" : "border-blue-300 bg-blue-50 text-blue-900")}
      data-testid={"plan-date-" + kind}
    >
      <span>{text}</span>
      {late && <span>{by} day{by === 1 ? "" : "s"} after the target of {dmy(target)}, so this order will be late unless the plan changes.</span>}
      <Link href="/production-plan" className="underline">Open the plan</Link>
    </div>
  );
}
