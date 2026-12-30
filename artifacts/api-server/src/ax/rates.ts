// The minute rate, worked out in one place from Settings, the ticks on the machines and their working time. Everything that prices time uses this.
import { minuteRates, weekMinutes } from "@workspace/production-calc/antex";
import { calOf } from "./calendar";
import { settingNum } from "./util";
import type { Ctx } from "./engine";

const seen = new WeakMap<Ctx, ReturnType<typeof minuteRates>>();
export function ratesOf(ctx: Ctx) {
  let r = seen.get(ctx); if (!r) { r = work(ctx); seen.set(ctx, r); }
  return r;
}
function work(ctx: Ctx) {
  const weeks = new Map<string, number>([...ctx.depts.values()].map((d: any) => [d.key, weekMinutes(calOf(d))]));
  const own = Object.fromEntries([...ctx.depts.values()].map((d: any) => [d.key, d.yearly_cost === null || d.yearly_cost === undefined ? null : Number(d.yearly_cost)]));
  return minuteRates({
    yearlyCost: settingNum(ctx.st, "yearlyRunningCost", 15957470), weeks: settingNum(ctx.st, "weeksPerYear", 48), effPct: settingNum(ctx.st, "rateEfficiencyPct", 85), ownCost: own,
    machines: [...ctx.machines.values()].map((m: any) => ({ code: m.code, dept: m.dept, counted: !!m.in_rate, weekMinutes: weeks.get(m.dept) || 0 })),
  });
}
export type Rates = ReturnType<typeof ratesOf>;

/** "47 knitting machines", or "92 machines in 4 departments": what a rand figure was worked out over. */
export function countedLabel(ctx: Ctx): string {
  const counted = [...ctx.machines.values()].filter((m: any) => m.in_rate);
  const depts = [...new Set(counted.map((m: any) => m.dept))];
  const name = (k: string) => String((ctx.depts.get(k) as any)?.name || k).toLowerCase();
  const n = counted.length, word = n === 1 ? "machine" : "machines";
  return depts.length === 1 ? n + " " + name(depts[0]) + " " + word : depts.length ? n + " " + word + " in " + depts.length + " departments" : "no machines";
}
