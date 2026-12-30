import { query } from "../lib/pg";
import { addDays, machineCapacityM, shareOfCapacity } from "@workspace/production-calc/antex";
import { loadCtx, rateFor } from "./engine";
import { outputReport, rejectReport, span, uptimeReport, wasteReport } from "./reports";
import { mondayOf } from "./hr";
import { r1, r2 } from "./util";

// The six reports Antex keeps by hand every week, for one week (Monday to Sunday), on one page. Every figure comes from the report it
// belongs to, so this page and the Reports tabs cannot disagree. Only "packed metres against capacity" is worked out here.

/** What the machines would have made running every planned minute, by department, and what was packed. */
async function capacity(ctx: Awaited<ReturnType<typeof loadCtx>>, w: { lo: number; hi: number }, machines: { machine: string; dept: string; plannedMin: number }[]) {
  const [ran, last, packed] = await Promise.all([
    query(`SELECT r.machine, j.product_code AS code, sum(extract(epoch FROM (least(coalesce(r.ended_at, now()), to_timestamp($2/1000.0)) - greatest(r.started_at, to_timestamp($1/1000.0))))) / 60.0 AS weight
      FROM ax_runs r JOIN ax_jobs j ON j.id = r.job_id WHERE j.kind = 'main' AND r.started_at < to_timestamp($2/1000.0) AND coalesce(r.ended_at, now()) > to_timestamp($1/1000.0) GROUP BY 1, 2`, [w.lo, w.hi]),
    // a machine that ran nothing this week is judged at what it ran last
    query(`SELECT DISTINCT ON (r.machine) r.machine, j.product_code AS code FROM ax_runs r JOIN ax_jobs j ON j.id = r.job_id WHERE j.kind = 'main' AND r.started_at < to_timestamp($1/1000.0) ORDER BY r.machine, r.started_at DESC`, [w.lo]),
    query(`SELECT p.dept, coalesce(sum(u.metres), 0)::float AS m FROM ax_units u JOIN ax_products p ON p.code = u.product_code WHERE u.kind = 'unit' AND u.status <> 'void' AND u.packed_at >= to_timestamp($1/1000.0) AND u.packed_at <= to_timestamp($2/1000.0) GROUP BY 1`, [w.lo, w.hi]),
  ]);
  const tapes = (code: string) => ctx.tapes.get(code) || 1;
  const rows = new Map<string, { dept: string; packedM: number; capacityM: number; coveredMin: number; plannedMin: number; noSpeed: number }>();
  const row = (dept: string) => rows.get(dept) || rows.set(dept, { dept, packedM: 0, capacityM: 0, coveredMin: 0, plannedMin: 0, noSpeed: 0 }).get(dept)!;
  for (const m of machines) {
    if (!(m.plannedMin > 0)) continue;
    const mine = ran.filter((x: any) => x.machine === m.machine), used = mine.length ? mine : last.filter((x: any) => x.machine === m.machine);
    const cap = machineCapacityM(m.plannedMin, Number((ctx.machines.get(m.machine) as any)?.heads) || 1, used.map((x: any) => ({ metresPerMin: rateFor(ctx, x.code, null, m.dept).rate * tapes(x.code), weight: Number(x.weight) || 0 })));
    const d = row(m.dept); d.plannedMin += m.plannedMin;
    if (cap === null) d.noSpeed++; else { d.capacityM += cap; d.coveredMin += m.plannedMin; }
  }
  for (const p of packed as any[]) if (rows.has(p.dept)) row(p.dept).packedM = r1(p.m);
  const list = [...rows.values()];
  const sum = (k: "packedM" | "capacityM" | "coveredMin" | "plannedMin" | "noSpeed") => list.reduce((s, x) => s + x[k], 0);
  const out = (x: { dept: string; packedM: number; capacityM: number; coveredMin: number; plannedMin: number; noSpeed: number }) => ({ dept: x.dept, packedM: r1(x.packedM), capacityM: Math.round(x.capacityM), pct: shareOfCapacity(x.packedM, x.capacityM, x.coveredMin, x.plannedMin), noSpeed: x.noSpeed });
  return { rows: list.map(out), total: out({ dept: "", packedM: sum("packedM"), capacityM: sum("capacityM"), coveredMin: sum("coveredMin"), plannedMin: sum("plannedMin"), noSpeed: sum("noSpeed") }) };
}

/** One week, Monday to Sunday. With no day given, the last whole week. */
export async function weeklyReport(day: string, today: string) {
  const monday = mondayOf(day || addDays(mondayOf(today), -7)), sunday = addDays(monday, 6);
  const w = span({ from: monday, to: sunday });
  const ctx = await loadCtx();
  const [up, rej, waste, out, ran] = await Promise.all([
    uptimeReport(ctx, w), rejectReport(w), wasteReport(w), outputReport(w),
    query("SELECT 1 FROM ax_runs WHERE started_at < to_timestamp($2/1000.0) AND coalesce(ended_at, now()) > to_timestamp($1/1000.0) LIMIT 1", [w.lo, w.hi]),
  ]);
  const cap = await capacity(ctx, w, up.machines);
  const days = [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(monday, i));
  const packers = [...new Set(out.packers.map((p: any) => p.packer || "Not recorded"))].sort().map((packer) => {
    const m = days.map((d) => r1(out.packers.filter((p: any) => (p.packer || "Not recorded") === packer && p.day === d).reduce((s: number, p: any) => s + Number(p.metres || 0), 0)));
    return { packer, m, total: r1(m.reduce((a, b) => a + b, 0)) };
  });
  const weighed = new Map<string, number>(); for (const x of waste.matrix as any[]) weighed.set(x.dept, (weighed.get(x.dept) || 0) + x.kg);
  const wasteDepts = [...new Set([...weighed.keys(), ...waste.byDept.map((d: any) => d.dept)])].map((dept) => {
    const b: any = waste.byDept.find((d: any) => d.dept === dept);
    return { dept, kg: r2(weighed.get(dept) || 0), pct: b ? b.pct : null, target: b ? b.target : null };
  });
  return {
    from: monday, to: sunday, recorded: ran.length > 0,
    uptime: { pct: up.total.uptimePct, target: up.total.target, depts: up.depts.map((d: any) => ({ dept: d.dept, pct: d.uptimePct, target: d.target ?? null })), machines: up.machines.filter((m: any) => m.plannedMin > 0).map((m: any) => ({ machine: m.machine, dept: m.dept, pct: m.uptimePct, target: m.target })) },
    rejects: { capKg: rej.weekly.capKg, byDept: rej.byDept.map((d: any) => ({ dept: d.dept, kg: d.kg, pct: d.pct, target: d.target, coveragePct: d.coveragePct })), byMachine: rej.weekly.byMachine },
    waste: { depts: wasteDepts, totalKg: waste.loggedKg },
    packers: { days, rows: packers, totalM: r1(packers.reduce((s, p) => s + p.total, 0)) },
    capacity: cap,
  };
}
