import type { Pool } from "pg";

// What the hourly records say about each garment type: the efficiency it really ran at, the units a day it really made, and whether the
// standard minutes (SMV) look too low or too generous. It only reads robot_dash_daily (one row per line per day: output, people, minutes
// worked, SMV, garment) and robot_losses (lost minutes by reason). Nothing is written.
//
// The test: earned minutes (units x SMV) divided by the minutes the people were there is the efficiency. If a garment keeps running well
// under the planning efficiency on most of its days, on more than one line, the standard is probably too low (or the garment is harder
// than its time study said). The "implied SMV" is the SMV that would have made the average day come out at the planning efficiency.

export type StyleInsight = {
  garment: string;
  days: number;
  lines: number;
  units: number;
  unitsPerDay: number;
  avgPeople: number;
  smv: number; // the standard in use
  efficiency: number; // percent, earned minutes over minutes available
  impliedSmv: number; // the SMV that matches the planning efficiency, 0 when not worked out
  verdict: "few-days" | "ok" | "smv-low" | "smv-high";
  verdictText: string;
  topLosses: { reason: string; minutes: number }[];
};

const MIN_DAYS = 3;

export async function styleInsights(pool: Pool, days: number, planEff: number): Promise<StyleInsight[]> {
  const span = Math.max(7, Math.min(365, Math.round(days) || 60));
  const eff = Math.max(20, Math.min(100, Number(planEff) || 65));
  const since = new Date(Date.now() - span * 86400000).toISOString().slice(0, 10);

  const rows = await pool.query(
    "SELECT day, line_id, total, operators, minutes_worked, smv, garment FROM robot_dash_daily WHERE day >= $1 AND garment <> '' AND operators > 0 AND minutes_worked > 0 AND smv > 0 AND slots_filled > 0",
    [since],
  );

  type Acc = { name: string; lines: Set<string>; days: number; units: number; avail: number; earned: number; people: number; low: number; high: number; smvSum: number };
  const by: Record<string, Acc> = {};
  const garmentOf: Record<string, string> = {};
  for (const r of rows.rows) {
    const key = String(r.garment).trim().toLowerCase();
    if (!key) continue;
    const a = (by[key] ||= { name: String(r.garment).trim(), lines: new Set(), days: 0, units: 0, avail: 0, earned: 0, people: 0, low: 0, high: 0, smvSum: 0 });
    const total = Number(r.total) || 0;
    const people = Number(r.operators) || 0;
    const mins = Number(r.minutes_worked) || 0;
    const smv = Number(r.smv) || 0;
    const avail = people * mins;
    const earned = total * smv;
    a.lines.add(String(r.line_id));
    a.days++;
    a.units += total;
    a.avail += avail;
    a.earned += earned;
    a.people += people;
    a.smvSum += smv;
    const dayEff = avail > 0 ? (earned / avail) * 100 : 0;
    if (dayEff < eff * 0.8) a.low++;
    if (dayEff > eff * 1.2) a.high++;
    garmentOf[String(r.day) + "|" + String(r.line_id)] = key;
  }

  // Lost minutes by reason, put against the garment the line was making that day.
  const lossByGarment: Record<string, Record<string, number>> = {};
  try {
    const l = await pool.query("SELECT day, line_id, lost FROM robot_losses WHERE day >= $1", [since]);
    for (const r of l.rows) {
      const key = garmentOf[String(r.day) + "|" + String(r.line_id)];
      if (!key || !r.lost || typeof r.lost !== "object") continue;
      const m = (lossByGarment[key] ||= {});
      for (const [reason, v] of Object.entries(r.lost as Record<string, unknown>)) {
        const n = Number(v) || 0;
        if (n > 0) m[reason] = (m[reason] || 0) + n;
      }
    }
  } catch (e: any) {
    if (!(e && e.code === "42P01")) throw e;
  }

  const out: StyleInsight[] = Object.entries(by).map(([key, a]) => {
    const efficiency = a.avail > 0 ? (a.earned / a.avail) * 100 : 0;
    const smv = a.days > 0 ? a.smvSum / a.days : 0;
    const impliedSmv = a.units > 0 ? (a.avail * (eff / 100)) / a.units : 0;
    let verdict: StyleInsight["verdict"] = "ok";
    let text = "Running close to the planning efficiency of " + Math.round(eff) + "%.";
    if (a.days < MIN_DAYS) {
      verdict = "few-days";
      text = "Only " + a.days + " day" + (a.days === 1 ? "" : "s") + " of output so far. Not enough to judge the SMV.";
    } else if (efficiency < eff * 0.8 && a.low / a.days >= 0.6) {
      verdict = "smv-low";
      text = "Ran at " + Math.round(efficiency) + "% against " + Math.round(eff) + "% planned on " + a.low + " of " + a.days + " days. The SMV may be too low, or the style is harder than its time study. Re-check the time study before planning with it.";
    } else if (efficiency > eff * 1.2 && a.high / a.days >= 0.6) {
      verdict = "smv-high";
      text = "Ran at " + Math.round(efficiency) + "% against " + Math.round(eff) + "% planned on " + a.high + " of " + a.days + " days. The SMV may be too generous, so the plan is more cautious than it needs to be.";
    }
    const losses = Object.entries(lossByGarment[key] || {})
      .map(([reason, minutes]) => ({ reason, minutes: Math.round(minutes) }))
      .sort((x, y) => y.minutes - x.minutes)
      .slice(0, 3);
    return {
      garment: a.name,
      days: a.days,
      lines: a.lines.size,
      units: Math.round(a.units),
      unitsPerDay: a.days > 0 ? Math.round(a.units / a.days) : 0,
      avgPeople: a.days > 0 ? Math.round((a.people / a.days) * 10) / 10 : 0,
      smv: Math.round(smv * 100) / 100,
      efficiency: Math.round(efficiency * 10) / 10,
      impliedSmv: verdict === "smv-low" || verdict === "smv-high" ? Math.round(impliedSmv * 100) / 100 : 0,
      verdict,
      verdictText: text,
      topLosses: losses,
    };
  });
  return out.sort((x, y) => y.days - x.days);
}
