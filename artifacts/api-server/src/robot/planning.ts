import { Router, type IRouter } from "express";
import type { Pool } from "pg";
import { requireAdmin } from "../lib/authorization";
import { audit } from "../lib/audit";
import { getRef, updateRef } from "../ref/store";
import { addDays, workingDaysBetween, workingMinutesBetween, shiftFor, isWorkingDay, type ShiftConfig } from "@workspace/production-calc";

// One planning efficiency per line (decided in round 3): the number the costing minute rate, the order plan, the prediction and the line targets all read. It is suggested from the last four
// weeks of actual efficiency on standard minutes, and changed by an administrator with a reason and a review date, so nobody has to wonder who set 65 and why. The line's working minutes per
// day are not typed anywhere: they come from the shift timetable (typicalMinutes).
const saToday = () => new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);

/** Average working minutes per working day for a line over the next 28 days, from the shift timetable. null when the timetable has no working days. */
export function typicalMinutes(shift: ShiftConfig | undefined, lineId: string): number | null {
  if (!shift) return null;
  const from = saToday(), to = addDays(from, 27);
  const days = workingDaysBetween(shift, from, to, lineId);
  return days > 0 ? Math.round(workingMinutesBetween(shift, from, to, lineId) / days) : null;
}


/** Load against capacity by week for every robot line (see the route below). Exported so the sales and operations page can use the same capacity. */
export async function planLoad(pool: Pool, getConfig: () => Promise<any>, weeks: number) {
  const cfg = await getConfig();
      
      const monday = (d: string) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x.toISOString().slice(0, 10); };
      const start = monday(saToday());
      const weekKeys = Array.from({ length: weeks }, (_, i) => addDays(start, i * 7));
      const lines = (await getRef<any[]>(pool, "lines", [])).filter((l) => l && l.active !== false && String(l.robotLineId || "").length);
      const plans = (await pool.query("SELECT order_id, order_no, line_id, start_day, qty, smv, planned_days, status FROM robot_order_plan WHERE status NOT IN ('cancelled','done')")).rows;
      const out = lines.map((l) => {
        const lid = String(l.robotLineId || l.id);
        const crew = Number(l.operators) || 1, eff = (Number(l.efficiency) || 65) / 100;
        const cap = weekKeys.map((w) => { let m = 0; for (let i = 0; i < 7; i++) m += shiftFor(cfg.shift, addDays(w, i), lid).shiftMinutes; return Math.round(m * crew * eff); });
        const load = weekKeys.map(() => 0);
        for (const p of plans.filter((x: any) => String(x.line_id) === lid || String(x.line_id) === String(l.id))) {
          const minutes = Number(p.qty) * Number(p.smv); const days = Math.max(1, Math.round(Number(p.planned_days) || 1));
          if (!(minutes > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(String(p.start_day))) continue;
          let d = String(p.start_day), done = 0;
          for (let guard = 0; done < days && guard < 400; guard++, d = addDays(d, 1)) {
            if (!isWorkingDay(cfg.shift, d, lid)) continue;
            done++; const wi = weekKeys.indexOf(monday(d)); if (wi >= 0) load[wi] += minutes / days;
          }
        }
        return { id: String(l.id), name: l.name, weeks: weekKeys.map((w, i) => ({ week: w, capacity: cap[i], load: Math.round(load[i]), pct: cap[i] > 0 ? Math.round((load[i] / cap[i]) * 100) : null })) };
      });
      const unplanned = (await pool.query("SELECT o.id, o.order_no, o.delivery_date, COALESCE(NULLIF(o.ordered_quantity,0),0) AS qty, COALESCE(st.smv, 0) AS smv FROM orders o LEFT JOIN styles st ON st.id = o.style_id WHERE COALESCE(o.dispatched_date,'') = '' AND o.status !~* 'dispatch|cancel' AND NOT EXISTS (SELECT 1 FROM robot_order_plan p WHERE p.order_id = o.id::text AND p.status NOT IN ('cancelled'))")).rows;
      const demand = unplanned.map((u: any) => ({ id: Number(u.id), orderNo: u.order_no, delivery: u.delivery_date, qty: Number(u.qty), minutes: Math.round(Number(u.qty) * Number(u.smv)) }));
      const total = weekKeys.map((w, i) => { const c = out.reduce((a, l) => a + l.weeks[i].capacity, 0), ld = out.reduce((a, l) => a + l.weeks[i].load, 0); return { week: w, capacity: c, load: ld, pct: c > 0 ? Math.round((ld / c) * 100) : null }; });
      
  return ({ today: saToday(), weeks: weekKeys, lines: out, total, unplanned: { jobs: demand.length, minutes: demand.reduce((a, x) => a + x.minutes, 0), rows: demand.sort((a, b) => String(a.delivery).localeCompare(String(b.delivery))).slice(0, 60) } });
}

type Hist = { at: string; by: string; from: number | null; to: number; reason: string; review: string };

export function planningRouter(pool: Pool, getConfig: () => Promise<any>): IRouter {
  const r = Router();

  r.get("/", async (_req, res) => {
    const cfg = await getConfig();
    const lines = (await getRef<any[]>(pool, "lines", [])).filter((l) => l && l.active !== false && String(l.robotLineId || "").length);
    const from = addDays(saToday(), -28);
    const rows = await pool.query("SELECT line_id, day, earned_minutes, present_minutes, off_standard_minutes, operators FROM robot_dash_daily WHERE day >= $1 AND line_id <> '_factory' AND present_minutes > 0", [from]);
    const by = new Map<string, any[]>();
    for (const x of rows.rows) { const a = by.get(x.line_id) || []; a.push(x); by.set(x.line_id, a); }
    const out = lines.map((l) => {
      const ds = by.get(String(l.robotLineId)) || by.get(String(l.id)) || [];
      const earned = ds.reduce((a, x) => a + Number(x.earned_minutes), 0), avail = ds.reduce((a, x) => a + Math.max(0, Number(x.present_minutes) - Number(x.off_standard_minutes)), 0);
      const actual = avail > 0 ? Math.round((earned / avail) * 1000) / 10 : null;
      // weeks (Monday based) with actual below the plan, most recent four
      const wk = new Map<string, [number, number]>();
      for (const x of ds) { const d = new Date(x.day + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); const k = d.toISOString().slice(0, 10); const c = wk.get(k) || [0, 0]; c[0] += Number(x.earned_minutes); c[1] += Math.max(0, Number(x.present_minutes) - Number(x.off_standard_minutes)); wk.set(k, c); }
      const planned = Number(l.efficiency) || null;
      const weeks = Array.from(wk.values()).filter((c) => c[1] > 0).map((c) => (c[0] / c[1]) * 100);
      const below = planned ? weeks.filter((w) => w < planned - 3).length : 0;
      const crew = ds.length ? Math.round(ds.reduce((a, x) => a + Number(x.operators), 0) / ds.length) : null;
      return { id: String(l.id), name: l.name, planned, actual, weeksChecked: weeks.length, weeksBelow: below, suggested: actual === null ? null : Math.max(30, Math.min(100, Math.round(actual / 5) * 5)),
        minutesPerDay: typicalMinutes(cfg.shift, String(l.robotLineId || l.id)), crew: Number(l.operators) || null, usualCrew: crew, setBy: l.efficiencySetBy || "", setAt: l.efficiencySetAt || "", reason: l.efficiencyReason || "", review: l.efficiencyReview || "",
        overdue: !!l.efficiencyReview && String(l.efficiencyReview) < saToday(), history: Array.isArray(l.efficiencyHistory) ? l.efficiencyHistory : [] };
    });
    res.json({ today: saToday(), lines: out });
  });

  // Load against capacity by week, in minutes. Capacity: the line's working minutes each day x its crew x its planning efficiency. Load: what the plan asks of the line, quantity x SMV, spread over the days
  // each planned job runs. A week over 100% is more work than the line can do at its planning efficiency. Jobs that are not on the board yet are shown as demand still to place.
  r.get("/load", async (req, res) => {
    try { res.json(await planLoad(pool, getConfig, Math.min(26, Math.max(2, Number(req.query.weeks) || 8)))); } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  r.put("/:lineId", requireAdmin, async (req, res) => {
    const eff = Number(req.body && req.body.efficiency);
    const reason = String((req.body && req.body.reason) || "").trim().slice(0, 300);
    const review = String((req.body && req.body.review) || "").slice(0, 10);
    if (!isFinite(eff) || eff < 20 || eff > 120) { res.status(400).json({ message: "Efficiency must be a number between 20 and 120." }); return; }
    if (!reason) { res.status(400).json({ message: "Say why the planning efficiency is changing." }); return; }
    if (review && !/^\d{4}-\d{2}-\d{2}$/.test(review)) { res.status(400).json({ message: "The review date must be a date." }); return; }
    const who = String(((req as any).user && ((req as any).user.name || (req as any).user.email)) || "Administrator");
    // The lines list is read, the one line changed and the list saved under a row lock, so a change to another line at the same moment is not lost.
    let before: any = null;
    await updateRef<any[]>(pool, "lines", [], (lines) => {
      const i = lines.findIndex((l) => String(l.id) === req.params.lineId || String(l.robotLineId) === req.params.lineId);
      if (i < 0) return undefined;
      before = lines[i];
      const hist: Hist[] = [{ at: new Date().toISOString(), by: who, from: Number(before.efficiency) || null, to: eff, reason, review }, ...(Array.isArray(before.efficiencyHistory) ? before.efficiencyHistory : [])].slice(0, 12);
      lines[i] = { ...before, efficiency: String(eff), efficiencySetBy: who, efficiencySetAt: new Date().toISOString(), efficiencyReason: reason, efficiencyReview: review, efficiencyHistory: hist };
      return lines;
    });
    if (!before) { res.status(404).json({ message: "That line does not exist." }); return; }
    await audit(req, "line.efficiency", "line", String(before.id), { efficiency: before.efficiency }, { efficiency: eff, reason, review });
    res.json({ ok: true });
  });
  return r;
}
