import { query } from "../lib/pg";

// The factory minute rate, worked out in one place. Everything that values a minute in rand (the costing calculator, after-costing, the loss tree, downtime and waste in rand, the order
// money card, the planning board) reads it from here, so a change to a cost category changes all of them together.
//
//   cost categories   the cost lines in Costing settings (wages, rent, utilities, insurance and so on). A line has an amount typed per month. It can also be set to take its amount from the
//                     bills that were allocated to it (the average of the last N whole months, before VAT), and it can be left out of the rate altogether.
//   planned rate      the total of the lines in the rate for a month, divided by the productive minutes planned for that month (operators x days x hours x planned efficiency).
//   measured rate     the same cost divided by the standard minutes the lines really earned (units made x SMV). The gap is overhead that was paid for and not earned back.
//   recommendation    never applied by itself. Where the bills say something different from the typed amount, or a cost that is paid is in no line, the page says so and a person decides.
export type Line = { id: string; name: string; group: string; amount: string; period: "monthly" | "annual"; source?: "typed" | "bills"; include?: boolean; custom?: boolean };
export const GROUPS = ["Salaries and wages", "Rental", "Utilities", "Overheads"];
const L = (id: string, name: string, group: string): Line => ({ id, name, amount: "", group, period: "monthly" });
export const DEFAULT_LINES: Line[] = [
  L("l1", "Direct labour wages", "Salaries and wages"), L("l2", "Indirect labour and supervision", "Salaries and wages"), L("l3", "Rent and rates", "Rental"), L("l4", "Utilities", "Utilities"),
  L("l5", "Maintenance and spares", "Overheads"), L("l6", "Admin and other overheads", "Overheads"), L("o1", "Accounting fees", "Overheads"), L("o2", "Bank charges", "Overheads"),
  L("o3", "Advertising and marketing", "Overheads"), L("o4", "Depreciation", "Overheads"), L("o5", "Courier services", "Overheads"), L("o6", "Insurance", "Overheads"),
  L("o7", "Entertainment", "Overheads"), L("o8", "Health and safety", "Overheads"), L("o9", "Motor vehicle expenses", "Overheads"), L("o10", "Printing and stationery", "Overheads"),
  L("o11", "Office expenses", "Overheads"), L("o12", "Security services", "Overheads"), L("o13", "Dues and subscriptions", "Overheads"), L("o14", "Telephone and IT", "Overheads"),
  L("o15", "Travel and subsistence", "Overheads"), L("w1", "Waste removal", "Overheads"),
];
// Allocation kinds that were used before the categories were the cost lines.
export const LEGACY: Record<string, string> = { rent_rates: "l3", insurance: "o6", repairs: "l5", transport: "o5", professional: "o1", other: "l6" };
// The two allocations that also write somewhere else: a utility bill becomes a meter reading (its cost belongs to the Utilities line), a waste bill a waste entry.
export const SPECIAL: Record<string, string> = { utility: "l4", waste: "w1" };
/** The cost line an allocation belongs to (a legacy or special kind is mapped to its line). */
export const lineOfKind = (k: string) => LEGACY[k] || SPECIAL[k] || k;

const n = (v: unknown) => { const x = parseFloat(String(v === undefined || v === null ? "" : v)); return isFinite(x) ? x : 0; };
const monthly = (l: Line) => (l.period === "annual" ? n(l.amount) / 12 : n(l.amount));
const r2 = (x: number) => Math.round(x * 100) / 100;

/** The stored lines with the defaults added where they are missing (matched by id, then by name), in group order. */
export function mergeLines(stored: any[]): Line[] {
  const have = new Map<string, Line>(); const names = new Set<string>();
  for (const l of Array.isArray(stored) ? stored : []) { if (!l || !l.id) continue; have.set(String(l.id), { id: String(l.id), name: String(l.name || ""), group: GROUPS.includes(l.group) ? l.group : "Overheads", amount: String(l.amount ?? ""), period: l.period === "annual" ? "annual" : "monthly", source: l.source === "bills" ? "bills" : "typed", include: l.include === false ? false : true, custom: !!l.custom }); names.add(String(l.name || "").trim().toLowerCase()); }
  for (const d of DEFAULT_LINES) if (!have.has(d.id) && !names.has(d.name.trim().toLowerCase())) have.set(d.id, { ...d, source: "typed", include: true });
  return Array.from(have.values()).sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group));
}

export type Policy = { months: number };
export async function policy(): Promise<Policy> {
  try { const r = await query("SELECT data FROM costing_settings WHERE key = 'rate_policy'"); const m = Number(r[0] && r[0].data && r[0].data.months); return { months: m >= 1 && m <= 12 ? Math.round(m) : 3 }; } catch { return { months: 3 }; }
}

/** Bills allocated to each cost line over the last N whole months: the total before VAT in rand, and in how many of those months there was at least one. */
export async function billsByLine(months: number): Promise<Record<string, { total: number; monthsWith: number }>> {
  const rows = await query(`SELECT l.alloc_kind AS kind, to_char(i.date,'YYYY-MM') AS m, SUM(l.amount * i.fx_rate)::float AS v
    FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id
    WHERE l.alloc_kind <> '' AND i.direction = 'in' AND i.status NOT IN ('void','draft','disputed') AND i.kind IN ('vendor','contractor')
      AND i.date >= (date_trunc('month', now()) - ($1::int * interval '1 month'))::date AND i.date < date_trunc('month', now())::date
    GROUP BY 1, 2`, [months]).catch(() => [] as any[]);
  const out: Record<string, { total: number; monthsWith: Set<string> }> = {};
  for (const r of rows) { const id = lineOfKind(String(r.kind)); const o = out[id] || (out[id] = { total: 0, monthsWith: new Set() }); o.total += Number(r.v); o.monthsWith.add(String(r.m)); }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, { total: r2(v.total), monthsWith: v.monthsWith.size }]));
}

export type RatedLine = Line & { typedMonthly: number; billsMonthly: number | null; billsMonths: number; effectiveMonthly: number; usingBills: boolean; differsPct: number | null };

/** The lines with what each really contributes to the rate. */
export async function ratedLines(stored: any[], pol?: Policy): Promise<RatedLine[]> {
  const p = pol || (await policy()); const lines = mergeLines(stored); const bills = await billsByLine(p.months);
  return lines.map((l) => {
    const typed = monthly(l); const b = bills[l.id]; const billsMonthly = b ? r2(b.total / p.months) : null;
    const usingBills = l.source === "bills" && billsMonthly !== null && billsMonthly > 0;
    const eff = l.include === false ? 0 : usingBills ? (billsMonthly as number) : typed;
    const differsPct = billsMonthly !== null && typed > 0 ? Math.round(((billsMonthly - typed) / typed) * 100) : null;
    return { ...l, typedMonthly: r2(typed), billsMonthly, billsMonths: b ? b.monthsWith : 0, effectiveMonthly: r2(eff), usingBills, differsPct };
  });
}

export type RateResult = {
  rate: number; monthlyCost: number; productiveMinutes: number; months: number; lines: RatedLine[]; capacity: Record<string, string>;
  measured: { rate: number | null; earnedMinutes: number; monthlyEarnedMinutes: number; presentMinutes: number; efficiencyActualPct: number | null; efficiencyPlannedPct: number; gapPct: number | null; unabsorbedPerMonth: number | null; monthsOfData: number };
  recommendations: { kind: string; line?: string; text: string }[];
};

let cache: { at: number; v: RateResult } | null = null;
export function clearRateCache() { cache = null; }

/** The one answer. Cached for 5 seconds and cleared by any change to a cost line or a bill. */
export async function factoryRate(): Promise<RateResult> {
  if (cache && Date.now() - cache.at < 5000) return cache.v;
  const { effectiveFactory } = await import("./index");
  const row = (await query("SELECT data FROM costing_settings WHERE key = 'factory'").catch(() => [] as any[]))[0];
  const eff = await effectiveFactory(row ? row.data : {}); // capacity figures and the lines with bills applied
  const stored = row && row.data ? row.data : {}; const pol = await policy();
  const lines = await ratedLines(stored.costLines, pol);
  const days = Math.max(0, n(eff.daysPerMonth) - n(eff.shortTimeDays)); const productive = n(eff.operators) * days * n(eff.hoursPerDay) * 60 * (n(eff.efficiency) / 100);
  const monthlyCost = r2(lines.reduce((a, l) => a + l.effectiveMonthly, 0)); const rate = productive > 0 ? monthlyCost / productive : 0;
  // measured: the same cost over the standard minutes really earned in the same whole months
  const e = (await query(`SELECT COALESCE(SUM(earned_minutes),0)::float AS earned, COALESCE(SUM(present_minutes),0)::float AS present, COUNT(DISTINCT substr(day,1,7))::int AS m
    FROM robot_dash_daily WHERE line_id <> '_factory' AND day >= to_char((date_trunc('month', now()) - ($1::int * interval '1 month')), 'YYYY-MM-DD') AND day < to_char(date_trunc('month', now()), 'YYYY-MM-DD')`, [pol.months]).catch(() => [{ earned: 0, present: 0, m: 0 }]))[0];
  // The factory's cost is the same either way; what differs is how many standard minutes each paid minute earned. The measured rate is the cost over the minutes at the efficiency really
  // achieved (earned / present, from the scored lines), so it does not depend on how many lines were scored.
  // Early in a month, or on a young system, there may be no whole month yet: the last 28 days are used instead.
  if (!(Number(e.present) > 0)) { const w = (await query("SELECT COALESCE(SUM(earned_minutes),0)::float AS earned, COALESCE(SUM(present_minutes),0)::float AS present FROM robot_dash_daily WHERE line_id <> '_factory' AND day >= to_char(current_date - 28, 'YYYY-MM-DD')").catch(() => [{ earned: 0, present: 0 }]))[0]; e.earned = w.earned; e.present = w.present; e.m = 1; }
  const mo = Math.max(1, Number(e.m)); const monthlyEarned = Number(e.earned) / mo;
  const effPlanned = n(eff.efficiency) / 100; const effActual = Number(e.present) > 0 ? Number(e.earned) / Number(e.present) : null;
  const plannedPresent = n(eff.operators) * days * n(eff.hoursPerDay) * 60;
  const measuredRate = effActual && effActual > 0 && plannedPresent > 0 ? monthlyCost / (plannedPresent * effActual) : null;
  const measured = { rate: measuredRate === null ? null : Math.round(measuredRate * 10000) / 10000, earnedMinutes: Math.round(Number(e.earned)), monthlyEarnedMinutes: Math.round(monthlyEarned), presentMinutes: Math.round(Number(e.present)), efficiencyActualPct: effActual === null ? null : Math.round(effActual * 1000) / 10, efficiencyPlannedPct: Math.round(effPlanned * 1000) / 10,
    gapPct: measuredRate !== null && rate > 0 ? Math.round(((measuredRate - rate) / rate) * 100) : null, unabsorbedPerMonth: effActual !== null && effPlanned > 0 ? Math.round(monthlyCost * (1 - effActual / effPlanned)) : null, monthsOfData: Number(e.m) };
  // recommendations: said, never applied
  const rec: RateResult["recommendations"] = [];
  for (const l of lines) {
    if (l.billsMonthly !== null && l.billsMonthly > 0 && !l.usingBills && l.include !== false) {
      if (l.typedMonthly === 0) rec.push({ kind: "bills_not_in_line", line: l.id, text: l.name + ": bills show about R " + Math.round(l.billsMonthly).toLocaleString("en-ZA") + " a month but nothing is typed for it. Tick Use bills, or type an amount." });
      else if (l.differsPct !== null && Math.abs(l.differsPct) >= 10) rec.push({ kind: "bills_differ", line: l.id, text: l.name + ": typed R " + Math.round(l.typedMonthly).toLocaleString("en-ZA") + " a month, bills say about R " + Math.round(l.billsMonthly).toLocaleString("en-ZA") + " (" + (l.differsPct > 0 ? "+" : "") + l.differsPct + "%). Tick Use bills to follow the bills." });
    }
    if (l.billsMonthly !== null && l.billsMonthly > 0 && l.include === false) rec.push({ kind: "excluded_but_paid", line: l.id, text: l.name + " is left out of the rate but bills of about R " + Math.round(l.billsMonthly).toLocaleString("en-ZA") + " a month are allocated to it." });
    if (l.usingBills && l.billsMonths < pol.months) rec.push({ kind: "thin_bills", line: l.id, text: l.name + " follows the bills, but only " + l.billsMonths + " of the last " + pol.months + " months have a bill. If it is paid quarterly or yearly the average is too low: spread it, or type it." });
  }
  const pen = (await query("SELECT COALESCE(SUM(amount),0)::float AS v FROM customer_penalties WHERE penalty_date >= (date_trunc('month', now()) - ($1::int * interval '1 month'))::date AND penalty_date < date_trunc('month', now())::date", [pol.months]).catch(() => [{ v: 0 }]))[0];
  if (Number(pen.v) > 0) rec.push({ kind: "penalties", text: "Customer penalties of about R " + Math.round(Number(pen.v) / pol.months).toLocaleString("en-ZA") + " a month are in no cost line. They are a cost of late delivery, not of making: add a line for them if you want the rate to carry them." });
  // spares really issued to breakdowns (Maintenance) against what the Maintenance and spares line carries
  const spares = (await query("SELECT COALESCE(SUM(value),0)::float AS v FROM breakdown_parts WHERE at >= (date_trunc('month', now()) - ($1::int * interval '1 month')) AND at < date_trunc('month', now())", [pol.months]).catch(() => [{ v: 0 }]))[0];
  const spMonthly = Number(spares.v) / pol.months; const mline = lines.find((l) => l.id === "l5");
  if (mline && spMonthly > 0 && mline.effectiveMonthly < spMonthly) rec.push({ kind: "spares", line: "l5", text: "Spares issued to breakdowns average about R " + Math.round(spMonthly).toLocaleString("en-ZA") + " a month (Maintenance records), more than the R " + Math.round(mline.effectiveMonthly).toLocaleString("en-ZA") + " Maintenance and spares carries in the rate." });
  const dep = lines.find((l) => l.id === "o4"); if (dep && dep.effectiveMonthly === 0) rec.push({ kind: "no_depreciation", line: "o4", text: "Depreciation is empty. Machines wear out; if the rate leaves it out, the factory is slowly giving the machines away." });
  const mnt = lines.find((l) => l.id === "l5"); if (mnt && mnt.effectiveMonthly === 0) rec.push({ kind: "no_maintenance", line: "l5", text: "Maintenance and spares is empty. Allocate repair bills to it (Invoicing, Bills in) and it will fill itself." });
  if (measured.gapPct !== null && measured.gapPct > 10 && measured.unabsorbedPerMonth !== null && measured.unabsorbedPerMonth > 0) rec.push({ kind: "gap", text: "Efficiency really achieved is " + measured.efficiencyActualPct + "% against the " + measured.efficiencyPlannedPct + "% the rate assumes, so a minute really costs " + measured.gapPct + "% more than the planned rate (about R " + (measured.unabsorbedPerMonth || 0).toLocaleString("en-ZA") + " a month not earned back). Fix the efficiency, or the rate is too low to cover the factory." });
  const v: RateResult = { rate: Math.round(rate * 10000) / 10000, monthlyCost, productiveMinutes: Math.round(productive), months: pol.months, lines, capacity: Object.fromEntries(["operators", "daysPerMonth", "hoursPerDay", "efficiency", "shortTimeDays"].map((k) => [k, String(eff[k] ?? "")])), measured, recommendations: rec };
  cache = { at: Date.now(), v };
  return v;
}

/** The lines the minute rate really uses: amounts replaced by the bills where a line follows the bills, and nothing for a line that is left out. Same shape as the stored lines. */
export async function effectiveCostLines(stored: any[]): Promise<Line[]> {
  const rl = await ratedLines(stored);
  return rl.map((l) => ({ id: l.id, name: l.name, group: l.group, amount: String(l.effectiveMonthly), period: "monthly" as const, source: l.source, include: l.include, custom: l.custom }));
}
