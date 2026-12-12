import type { Slot } from "./shift";

// Targets. An hour's target is the line's units per 60 minutes; a slot's target is that, scaled by how long the slot really is, so a half-hour
// slot expects half. The day's target is the sum over the slots the day has.

/** Units per 60 minutes: people x 60 x planned efficiency / SMV. */
export function ratePerHour(operators: number, plannedEfficiencyPct: number, smv: number): number {
  if (!(operators > 0) || !(plannedEfficiencyPct > 0) || !(smv > 0)) return 0;
  return (operators * 60 * (plannedEfficiencyPct / 100)) / smv;
}

export const slotTarget = (hourlyTarget: number, slotMinutes: number): number => (hourlyTarget > 0 && slotMinutes > 0 ? (hourlyTarget * slotMinutes) / 60 : 0);

export const dailyTarget = (hourlyTarget: number, slots: Slot[]): number => slots.reduce((a, s) => a + slotTarget(hourlyTarget, s.minutes), 0);

/** Target for only the slots that have a score (what the day's running efficiency is judged against). */
export const scoredTarget = (hourlyTarget: number, slots: Slot[], scoredIds: string[]): number =>
  slots.filter((s) => scoredIds.includes(s.id)).reduce((a, s) => a + slotTarget(hourlyTarget, s.minutes), 0);

/** Minutes of the slots that have a score. */
export const scoredMinutes = (slots: Slot[], scoredIds: string[]): number => slots.filter((s) => scoredIds.includes(s.id)).reduce((a, s) => a + s.minutes, 0);

/** Units made against units expected for one slot, as a fraction (1 = on target), or null when there is no target. */
export function slotRatio(units: number, hourlyTarget: number, slotMinutes: number): number | null {
  const t = slotTarget(hourlyTarget, slotMinutes);
  return t > 0 ? units / t : null;
}
