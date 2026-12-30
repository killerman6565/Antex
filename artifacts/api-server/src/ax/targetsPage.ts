// Settings, Targets. Mounted at /api/ax/targets: what applies today, what was really done week by week, and setting a new target from today.
import { Router, type IRouter } from "express";
import { query } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { addDays, pickTarget, rejectPct, saToday, TARGET_KINDS, type TargetKind, type TargetRow } from "@workspace/production-calc/antex";
import { fail, bad, text, num, bool, actor, event } from "./util";
import { loadCtx } from "./engine";
import { uptimeReport, rejectSums, wasteRows } from "./reports";
import { loadTargets, targetsFor } from "./targets";
import { mondayOf } from "./hr";

const router: IRouter = Router();
const view = requirePerm("ax.view");
const admin = requirePerm("ax.admin");
const r1 = (n: number) => Math.round(n * 10) / 10;
const at = (day: string) => new Date(day + "T00:00:00+02:00").getTime();
// waste as a percent of yarn issued; more waste than was issued is a week that cannot be read this way (yarn issued in an earlier week), not a week at 300%
const share = (waste: number, issued: number) => (waste > 0 && issued > 0 && waste <= issued ? r1((waste / issued) * 100) : null); // nothing weighed is not 0% waste

/** A kg target and a percent target that cannot both be met at what the machine really makes, said in words. */
async function disagreements(rows: TargetRow[], today: string) {
  const to = mondayOf(today), from = addDays(to, -28);
  const made = await query(`SELECT m.code, m.grp, m.dept, count(DISTINCT date_trunc('week', o.at AT TIME ZONE 'Africa/Johannesburg'))::int AS weeks,
      sum(o.metres * coalesce(nullif(j.piece_weight_gpm, 0), nullif(l.piece_weight_gpm, 0), nullif(p.piece_weight_gpm, 0)))::float / 1000 AS kg
    FROM ax_output o JOIN ax_machines m ON m.code = o.machine LEFT JOIN ax_jobs j ON j.id = o.job_id LEFT JOIN ax_order_lines l ON l.id = j.line_id LEFT JOIN ax_products p ON p.code = j.product_code
    WHERE o.kind = 'metres' AND o.at >= to_timestamp($1/1000.0) AND o.at < to_timestamp($2/1000.0) GROUP BY m.code, m.grp, m.dept`, [at(from), at(to)]);
  const out: { machine: string; gap: number; text: string }[] = [];
  for (const m of made as any[]) {
    const where = { machine: m.code, group: m.grp, dept: m.dept };
    const cap = pickTarget(rows, "reject_kg_week", where, today), pct = pickTarget(rows, "reject_pct", where, today);
    if (!cap || !pct || !m.kg || !m.weeks) continue;
    const week = m.kg / m.weeks, capPct = (cap.value / week) * 100, asKg = (week * pct.value) / 100;
    const gap = Math.max(capPct / pct.value, pct.value / capPct);
    if (gap < 2) continue;
    out.push({ machine: m.code, gap, text: `${r1(cap.value)} kg a week is ${r1(capPct)}% of what ${m.code} makes (about ${r1(week)} kg a week). The percent target is ${pct.value}%, which is ${asKg < 1 ? Math.round(asKg * 100) / 100 : r1(asKg)} kg. Keep one.` });
  }
  return out.sort((a, b) => b.gap - a.gap).slice(0, 5).map(({ machine, text }) => ({ machine, text }));
}

router.get("/", view, async (_req, res) => {
  try {
    const today = saToday();
    const [rows, depts] = await Promise.all([loadTargets(), query("SELECT key, name FROM ax_departments ORDER BY sort")]);
    res.json({ today, kinds: TARGET_KINDS, departments: depts, rows, now: targetsFor(rows, today, depts.map((d: any) => d.key)), checks: await disagreements(rows, today) });
  } catch (e) { fail(res, e); }
});

// What was really done in each of the last 12 full weeks, by department, so a target can be set from the record and not from memory.
router.get("/actuals", view, async (_req, res) => {
  try {
    const ctx = await loadCtx(), monday = mondayOf(saToday());
    const weeks = Array.from({ length: 12 }, (_, i) => addDays(monday, -7 * (12 - i)));
    const depts = [...ctx.depts.keys()];
    const uptime: Record<string, (number | null)[]> = {}, reject: Record<string, (number | null)[]> = {}, waste: Record<string, (number | null)[]> = {};
    for (const d of ["", ...depts]) { uptime[d] = []; reject[d] = []; waste[d] = []; }
    const wasted = await wasteRows(at(weeks[0]), at(monday), "");
    for (const w of weeks) {
      const span = { lo: at(w), hi: at(addDays(w, 7)), from: w, to: addDays(w, 6) };
      const [up, rej] = await Promise.all([uptimeReport(ctx, span), rejectSums(span.lo, span.hi, "")]);
      // a week with no run time and no stops recorded has nothing to say: it is not a week at 0%
      const ran = (p: { runMin: number; stopMin?: number; plannedMin: number } | undefined, stopped: number) => !!p && p.plannedMin > 0 && (p.runMin > 0 || stopped > 0);
      const stopped = (d: string) => up.machines.filter((m: any) => !d || m.dept === d).reduce((s: number, m: any) => s + m.stopMin, 0);
      uptime[""].push(ran(up.total, stopped("")) ? up.total.uptimePct : null);
      let allRun = 0, allKg = 0;
      for (const d of depts) {
        const u = up.depts.find((x: any) => x.dept === d); uptime[d].push(u && ran(u, stopped(d)) ? u.uptimePct : null);
        const m = rej.made.find((x: any) => x.dept === d) as any, s = rej.split.find((x: any) => x.dept === d) as any;
        const covered = !!m && m.metres > 0 && m.weighed / m.metres >= 0.6 && m.kg > 0;
        reject[d].push(covered ? rejectPct(s?.running || 0, m.kg) : null);
        if (covered) { allRun += s?.running || 0; allKg += m.kg; }
        const here = wasted.rows.filter((x: any) => x.week === w && x.dept === d).reduce((a: number, x: any) => a + x.kg, 0);
        const out = wasted.issued.filter((x: any) => x.week === w && x.dept === d).reduce((a: number, x: any) => a + x.kg, 0);
        waste[d].push(share(here, out));
      }
      reject[""].push(allKg > 0 ? rejectPct(allRun, allKg) : null);
      const here = wasted.rows.filter((x: any) => x.week === w).reduce((a: number, x: any) => a + x.kg, 0), out = wasted.issued.filter((x: any) => x.week === w).reduce((a: number, x: any) => a + x.kg, 0);
      waste[""].push(share(here, out));
    }
    res.json({ weeks, actual: { uptime_pct: uptime, reject_pct: reject, waste_pct: waste } });
  } catch (e) { fail(res, e); }
});

// A new target from today. The older rows stay, so a report on an earlier day keeps the target of that day. value null = take this scope's own target away.
router.put("/", admin, async (req, res) => {
  try {
    const b = req.body || {};
    const kind = text(b.kind, 30) as TargetKind; if (!(kind in TARGET_KINDS)) throw bad("There is no target of that kind.");
    const scope = text(b.scope, 10) || "factory", key = scope === "factory" ? "" : text(b.key, 40);
    if (!["factory", "dept", "group", "machine"].includes(scope)) throw bad("A target is for the factory, a department, a machine group or a machine.");
    if (scope === "dept" && !(await query("SELECT 1 FROM ax_departments WHERE key = $1", [key])).length) throw bad("That department does not exist.");
    if (scope === "group" && !(await query("SELECT 1 FROM ax_machines WHERE grp = $1", [key])).length) throw bad("That machine group does not exist.");
    if (scope === "machine" && !(await query("SELECT 1 FROM ax_machines WHERE code = $1", [key])).length) throw bad("That machine does not exist.");
    const value = b.value === null || b.value === "" ? null : num(b.value), warn = b.warn === null || b.warn === "" || b.warn === undefined ? null : num(b.warn);
    const unit = TARGET_KINDS[kind].unit, top = unit === "%" ? (kind === "load_pct" ? 200 : 100) : 100000;
    if (b.value !== null && b.value !== "" && (value === null || value < 0 || value > top)) throw bad("Give a number from 0 to " + top + ".");
    if (warn !== null && (warn < 0 || warn > top)) throw bad("The amber line must be a number from 0 to " + top + ".");
    if (value !== null && warn !== null && (TARGET_KINDS[kind].higher ? warn > value : warn < value)) throw bad(TARGET_KINDS[kind].higher ? "Amber starts below the target, so it cannot be higher than it." : "Amber is past the target, so it cannot be lower than it.");
    const who = actor(req);
    await query(`INSERT INTO ax_targets (kind, scope, scope_key, value, warn, basis, est, from_day, set_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
      ON CONFLICT (kind, scope, scope_key, from_day) DO UPDATE SET value = EXCLUDED.value, warn = EXCLUDED.warn, basis = EXCLUDED.basis, est = EXCLUDED.est, set_by = EXCLUDED.set_by`,
      [kind, scope, key, value, warn, text(b.basis, 200), b.est === undefined ? false : bool(b.est), saToday(), who]);
    await event("settings", who, "Target " + TARGET_KINDS[kind].label + (key ? " for " + key : "") + (value === null ? " taken away" : " set to " + value + " " + unit));
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

export default router;
