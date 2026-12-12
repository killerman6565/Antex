import { Router, type IRouter } from "express";
import type { Pool } from "pg";
import { requireAdmin } from "../lib/authorization";
import { audit } from "../lib/audit";
import { getRef } from "../ref/store";
import { addDays, isWorkingDay, shiftFor } from "@workspace/production-calc";

// Flow (round R11): where the work is. Units in each stage per line and per job (waiting for a line, on the line, sewn, examined, packed, shipped), how many days of work wait in front of each
// line at its current pace, the minimum and maximum of cut work a line should have waiting (a pull signal without cards), whether tomorrow's style change is ready, and how long work takes between departments.
// Bundle numbers never go through raw scans at scale: only the runs of open jobs are read.
const saToday = () => new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);
const text = (v: unknown, n = 200) => String(v === undefined || v === null ? "" : v).trim().slice(0, n);

export type Stage = "waiting" | "online" | "sewn" | "examined" | "packed";
export async function flowByLine(pool: Pool): Promise<{ lines: Record<string, Record<Stage, number> & { lost: number }>; jobs: Record<string, Record<Stage, number>> }> {
  const rows = (await pool.query(
    `SELECT r.line_id, r.order_no,
       COALESCE(sum(b.qty) FILTER (WHERE b.status <> 'lost' AND b.on_line = ''), 0)::int AS waiting,
       COALESCE(sum(b.qty) FILTER (WHERE b.status <> 'lost' AND b.on_line <> '' AND b.off_line = ''), 0)::int AS online,
       COALESCE(sum(b.qty) FILTER (WHERE b.status <> 'lost' AND b.off_line <> '' AND b.examiner = ''), 0)::int AS sewn,
       COALESCE(sum(b.qty) FILTER (WHERE b.status <> 'lost' AND b.off_line <> '' AND b.examiner <> '' AND b.packer = ''), 0)::int AS examined,
       COALESCE(sum(b.qty) FILTER (WHERE b.status <> 'lost' AND b.packer <> ''), 0)::int AS packed,
       COALESCE(sum(b.qty) FILTER (WHERE b.status = 'lost'), 0)::int AS lost
     FROM bundle_runs r JOIN bundles b ON b.run_id = r.id
     WHERE r.order_no IN (SELECT order_no FROM orders WHERE COALESCE(dispatched_date,'') = '' AND status !~* 'dispatch|cancel')
     GROUP BY r.line_id, r.order_no`)).rows;
  const lines: Record<string, any> = {}, jobs: Record<string, any> = {};
  for (const r of rows) {
    const l = lines[r.line_id || ""] || (lines[r.line_id || ""] = { waiting: 0, online: 0, sewn: 0, examined: 0, packed: 0, lost: 0 });
    const j = jobs[r.order_no] || (jobs[r.order_no] = { waiting: 0, online: 0, sewn: 0, examined: 0, packed: 0 });
    for (const k of ["waiting", "online", "sewn", "examined", "packed"]) { l[k] += r[k]; j[k] += r[k]; }
    l.lost += r.lost;
  }
  return { lines, jobs };
}

export function flowRouter(pool: Pool, getConfig: () => Promise<any>): IRouter {
  const r = Router();

  // The board: per line, units in each stage, days of cut work waiting at the line's recent pace, the limits and whether the line is under or over them.
  r.get("/", async (_req, res) => {
    try {
      const refLines = (await getRef<any[]>(pool, "lines", [])).filter((l) => l && l.active !== false && l.robotLineId);
      const { lines, jobs } = await flowByLine(pool);
      const pace = (await pool.query("SELECT line_id, round(avg(total))::int AS daily FROM (SELECT line_id, day, total FROM robot_dash_daily WHERE line_id <> '_factory' AND total > 0 AND day >= $1) x GROUP BY line_id", [addDays(saToday(), -10)])).rows;
      const paceBy = new Map(pace.map((p: any) => [p.line_id, Number(p.daily)]));
      const lim = new Map((await pool.query("SELECT * FROM flow_limits")).rows.map((x: any) => [x.line_id, x]));
      const out = refLines.map((l) => {
        const id = String(l.robotLineId || l.id); const s = lines[id] || { waiting: 0, online: 0, sewn: 0, examined: 0, packed: 0, lost: 0 };
        const daily = paceBy.get(id) || 0; const lm: any = lim.get(id);
        const min = lm ? Number(lm.min_units) : Math.round(daily), max = lm ? Number(lm.max_units) : Math.round(daily * 3);
        const daysWaiting = daily > 0 ? Math.round((s.waiting / daily) * 10) / 10 : null;
        const signal = daily > 0 && s.waiting < min ? "low" : max > 0 && s.waiting > max ? "high" : "ok";
        return { lineId: id, name: l.name, ...s, dailyUnits: daily, daysWaiting, min, max, limitsSet: !!lm, signal };
      });
      res.json({ lines: out, jobs: Object.entries(jobs).map(([orderNo, v]) => ({ orderNo, ...(v as object) })).sort((a: any, b: any) => (b.waiting + b.online) - (a.waiting + a.online)).slice(0, 60),
        signals: { low: out.filter((l) => l.signal === "low").map((l) => l.name), high: out.filter((l) => l.signal === "high").map((l) => l.name) } });
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });
  r.put("/limits/:lineId", requireAdmin, async (req, res) => {
    const min = Math.round(Number(req.body && req.body.min)), max = Math.round(Number(req.body && req.body.max));
    if (!(min >= 0) || !(max >= 0) || max < min) { res.status(400).json({ message: "The maximum cannot be less than the minimum, and both must be zero or more." }); return; }
    await pool.query("INSERT INTO flow_limits (line_id, min_units, max_units) VALUES ($1,$2,$3) ON CONFLICT (line_id) DO UPDATE SET min_units = EXCLUDED.min_units, max_units = EXCLUDED.max_units, updated_at = now()", [text(req.params.lineId, 60), min, max]);
    await audit(req, "update", "flow_limit", text(req.params.lineId, 60), null, { min, max }); res.json({ ok: true });
  });

  // Changeover readiness: for each line whose next job (by the plan) is a different style starting in the next three working days, is it ready?
  r.get("/changeover", async (req, res) => {
    try { res.json(await changeoverReadiness(pool, getConfig, Math.min(7, Math.max(1, Number(req.query.days) || 3)))); } catch (e: any) { res.status(500).json({ message: e.message }); }
  });
  return r;
}

type Check = { key: string; ok: boolean; level: "red" | "amber"; text: string };
export async function changeoverReadiness(pool: Pool, getConfig: () => Promise<any>, days = 3) {
  const cfg = await getConfig(); const today = saToday();
  const refLines = (await getRef<any[]>(pool, "lines", [])).filter((l) => l && l.active !== false && l.robotLineId);
  const plans = (await pool.query("SELECT p.*, o.style_id, o.order_no AS ono, o.status AS ostatus FROM robot_order_plan p LEFT JOIN orders o ON o.id::text = p.order_id WHERE p.status NOT IN ('cancelled','done') ORDER BY p.line_id, p.start_day")).rows;
  const operators = (await getRef<any[]>(pool, "operators", [])).filter((o) => o && o.active !== false);
  const skills = (await getRef<any>(pool, "skills", { levels: {} })).levels || {};
  const horizon = (() => { let d = today, n = 0; for (let i = 0; i < 20 && n < days; i++) { d = addDays(d, 1); if (cfg.shift && isWorkingDay(cfg.shift, d)) n++; } return d; })();
  const out: any[] = [];
  for (const l of refLines) {
    const lid = String(l.robotLineId || l.id);
    const mine = plans.filter((p: any) => p.line_id === lid || p.line_id === String(l.id));
    const next = mine.find((p: any) => /^\d{4}-\d{2}-\d{2}$/.test(p.start_day) && p.start_day > today && p.start_day <= horizon);
    if (!next) continue;
    const prev = [...mine].reverse().find((p: any) => p.start_day < next.start_day);
    if (prev && prev.style_id && next.style_id && prev.style_id === next.style_id) continue; // the same style: no change
    const checks: Check[] = [];
    const styleId = next.style_id || "";
    const ops = styleId ? (await pool.query("SELECT * FROM style_operations WHERE style_id = $1 ORDER BY position", [styleId])).rows : [];
    // machines
    if (ops.length) {
      const have = (await pool.query("SELECT machine_type_id, count(*) FILTER (WHERE status = 'in_service')::int AS n FROM machines WHERE line_id IN ($1,$2) GROUP BY 1", [lid, String(l.id)])).rows;
      const haveBy = new Map(have.map((h: any) => [h.machine_type_id, h.n]));
      const need = Array.from(new Set(ops.map((o: any) => o.machine_type_id).filter(Boolean))) as string[];
      const missing = need.filter((t) => !(haveBy.get(t) > 0));
      checks.push({ key: "machines", ok: missing.length === 0, level: "red", text: missing.length ? missing.length + " machine type" + (missing.length === 1 ? "" : "s") + " the next style needs " + (missing.length === 1 ? "is" : "are") + " not in service on this line" : "Machines for every operation are on the line" });
      const crew = operators.filter((o) => String(o.homeLineId) === lid || String(o.homeLineId) === String(l.id));
      const gaps = ops.filter((o: any) => o.operation_id && !crew.some((c) => Number((skills[c.id] || {})[o.operation_id] || 0) >= Number(o.skill_level)));
      checks.push({ key: "people", ok: gaps.length === 0, level: "amber", text: gaps.length ? gaps.length + " operation" + (gaps.length === 1 ? "" : "s") + " with nobody on the crew skilled enough (" + gaps.slice(0, 2).map((g: any) => g.name).join(", ") + ")" : "The crew covers every operation" });
      checks.push({ key: "standards", ok: ops.some((o: any) => o.instruction), level: "amber", text: ops.some((o: any) => o.instruction) ? "Work instructions are written" : "No work instructions yet for this style" });
    } else checks.push({ key: "bulletin", ok: false, level: "amber", text: "The style has no operation list, so machines and skills cannot be checked" });
    // materials
    // A manual plan has an empty order id: that is "no order", not order 0.
    const oid = next.order_id ? Number(next.order_id) : NaN;
    if (!Number.isFinite(oid)) checks.push({ key: "order", ok: false, level: "amber", text: "This plan is not linked to an order, so fabric, trims and cutting cannot be checked" });
    else {
      const fab = Number((await pool.query("SELECT count(*)::int AS n FROM stock_txns WHERE order_id = $1 AND kind = 'ISSUE'", [oid])).rows[0].n);
      checks.push({ key: "fabric", ok: fab > 0, level: "red", text: fab > 0 ? "Fabric has been issued" : "Fabric has not been issued to cutting" });
      const rq = (await pool.query("SELECT status FROM requisitions WHERE order_id = $1", [oid])).rows;
      const trimsOk = rq.length > 0 && rq.every((x: any) => /closed|issued|done/i.test(x.status));
      checks.push({ key: "trims", ok: trimsOk, level: "red", text: rq.length === 0 ? "No trims requisition for this job" : trimsOk ? "Trims issued" : "Trims requisition is still open" });
      const bw = Number((await pool.query("SELECT COALESCE(sum(b.qty),0)::int AS n FROM bundle_runs r JOIN bundles b ON b.run_id = r.id WHERE r.order_no = $1 AND b.on_line = ''", [next.ono || next.order_no])).rows[0].n);
      checks.push({ key: "cut", ok: bw > 0, level: "red", text: bw > 0 ? bw + " units cut and bundled, waiting" : "No cut work bundled for this job yet" });
      // approvals: sample sealed and the steps before sewing done
      const st = styleId ? (await pool.query("SELECT status FROM styles WHERE id = $1", [styleId])).rows[0] : null;
      checks.push({ key: "approval", ok: !st || /sealed|adopted|fit_approved/.test(st.status), level: "red", text: !st || /sealed|adopted|fit_approved/.test(st.status) ? "Sample approved" : "The style is not approved yet (" + String(st.status).replace(/_/g, " ") + ")" });
    }
    const red = checks.filter((c) => !c.ok && c.level === "red").length, amber = checks.filter((c) => !c.ok && c.level === "amber").length;
    out.push({ lineId: lid, lineName: l.name, orderId: next.order_id, orderNo: next.ono || next.order_no, style: next.style, startDay: next.start_day, light: red ? "red" : amber ? "amber" : "green", checks });
  }
  return { today, horizon, changes: out };
}
