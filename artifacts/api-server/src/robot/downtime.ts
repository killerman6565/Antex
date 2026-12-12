import { Router, type IRouter } from "express";
import type { Pool } from "pg";
import { initLosses, refreshLine } from "./losses";
import { withTx } from "../lib/pg";
import { shiftFor } from "@workspace/production-calc";
import { stoppageEnd } from "./downtimeCap";

// Downtime captured at the line: "waiting for work", "machine down", "no trims", "quality hold" with a start and a stop (or typed in after the
// fact). Each stoppage belongs to one of the lost-time reasons from Settings. When one is saved the minutes are added up per reason for the
// line and the day and written into End of shift's lost time (robot_losses), so End of shift arrives filled in instead of typed:
//   lost[reason]   = operator minutes  (minutes x operators affected)
//   detail[reason] = { minutes, operators }
// A reason that has stoppages is kept in step with them; the reasons typed in End of shift by hand, and the quality check, are never touched.

let ready: Promise<void> | null = null;
function init(pool: Pool): Promise<void> {
  if (!ready) {
    // The table is made by migration 0006_shift_efficiency; this only waits for it to be possible to query.
    ready = pool.query("SELECT 1 FROM robot_downtime LIMIT 1").then(() => undefined);
    ready.catch(() => { ready = null; });
  }
  return ready as Promise<void>;
}

const isDay = (s: unknown): s is string => typeof s === "string" && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(s);
const saToday = () => new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 10);
const whole = (v: unknown, max: number): number | null => { const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= max && Math.floor(n) === n ? n : null; };

const rowOut = (x: any) => ({
  id: Number(x.id), day: x.day, lineId: x.line_id, stationId: x.station_id, reason: x.reason,
  startedAt: x.started_at, endedAt: x.ended_at, minutes: Number(x.minutes), operators: Number(x.operators_affected),
  open: !x.ended_at, breakdownId: x.breakdown_id === null ? null : Number(x.breakdown_id), note: x.note, byUser: x.by_user,
});

/** Adds the closed stoppages up per reason and writes them into the day's lost time for the line. The row is locked while it is read and written, so two stoppages stopped at the same moment, or End of shift being saved, cannot overwrite each other. */
export async function applyDowntimeToLosses(pool: Pool, day: string, lineId: string, touched: string[]): Promise<void> {
  await initLosses(pool);
  await withTx(async (q) => {
    await q("INSERT INTO robot_losses (day, line_id, lost, detail, updated, reviewed) VALUES ($1,$2,'{}'::jsonb,'{}'::jsonb,$3,false) ON CONFLICT (day, line_id) DO NOTHING", [day, lineId, new Date().toISOString()]);
    const cur = await q("SELECT lost, detail FROM robot_losses WHERE day = $1 AND line_id = $2 FOR UPDATE", [day, lineId]);
    const lost: Record<string, number> = { ...(cur[0] ? cur[0].lost : {}) };
    const detail: Record<string, { minutes: number; operators: number }> = { ...(cur[0] ? cur[0].detail : {}) };
    for (const reason of Array.from(new Set(touched))) {
      const rows = await q("SELECT minutes, operators_affected FROM robot_downtime WHERE day = $1 AND line_id = $2 AND reason = $3 AND ended_at IS NOT NULL", [day, lineId, reason]);
      const minutes = rows.reduce((a: number, x: any) => a + Number(x.minutes), 0);
      const operatorMinutes = rows.reduce((a: number, x: any) => a + Number(x.minutes) * Number(x.operators_affected), 0);
      if (!rows.length || minutes <= 0 || operatorMinutes <= 0) { delete lost[reason]; delete detail[reason]; continue; }
      const operators = Math.max(1, Math.round(operatorMinutes / minutes));
      detail[reason] = { minutes: Math.round(minutes), operators };
      lost[reason] = Math.round(minutes) * operators;
    }
    await q("UPDATE robot_losses SET lost = $3::jsonb, detail = $4::jsonb, updated = $5 WHERE day = $1 AND line_id = $2", [day, lineId, JSON.stringify(lost), JSON.stringify(detail), new Date().toISOString()]);
  });
  await refreshLine(pool, day, lineId);
}

export function downtimeRouter(pool: Pool, getConfig: () => Promise<any>): IRouter {
  const r: IRouter = Router();

  const knownLine = async (lineId: string) => ((await getConfig()).lines || []).some((l: any) => l.id === lineId);
  const headcount = async (day: string, lineId: string): Promise<number> => {
    const x = await pool.query("SELECT operators FROM robot_run WHERE day = $1 AND line_id = $2", [day, lineId]).catch(() => ({ rows: [] as any[] }));
    return x.rows[0] ? Math.max(1, Math.round(Number(x.rows[0].operators))) : 1;
  };

  // A day's stoppages (and every open one, whatever day it started), newest first.
  r.get("/", async (req, res) => {
    await init(pool);
    const day = req.query.date ? String(req.query.date) : saToday();
    if (!isDay(day)) { res.status(400).json({ message: "date must be YYYY-MM-DD" }); return; }
    const lineId = String(req.query.lineId || "");
    const q = await pool.query(
      "SELECT * FROM robot_downtime WHERE (day = $1 OR ended_at IS NULL) AND ($2 = '' OR line_id = $2) ORDER BY started_at DESC, id DESC",
      [day, lineId],
    );
    res.json({ rows: q.rows.map(rowOut) });
  });

  // Start a stoppage. One line can have one open stoppage per reason.
  r.post("/start", async (req, res) => {
    await init(pool);
    const b = req.body || {};
    const lineId = String(b.lineId || "").trim();
    const reason = String(b.reason || "").trim().slice(0, 60);
    if (!lineId || !reason || !(await knownLine(lineId))) { res.status(400).json({ message: "A line and a reason are required." }); return; }
    const day = b.date && isDay(b.date) ? b.date : saToday();
    const operators = b.operators === undefined || b.operators === "" ? await headcount(day, lineId) : whole(b.operators, 10000);
    if (operators === null) { res.status(400).json({ message: "Operators affected must be a whole number." }); return; }
    // The check for an open stoppage and the insert run under one lock per line and reason, so a double tap cannot make two open stoppages.
    const made = await withTx(async (q) => {
      await q("SELECT pg_advisory_xact_lock(hashtext($1))", ["robot_downtime_start|" + lineId + "|" + reason]);
      const open = await q("SELECT 1 FROM robot_downtime WHERE line_id = $1 AND reason = $2 AND ended_at IS NULL", [lineId, reason]);
      if (open.length) return null;
      const ins = await q(
        "INSERT INTO robot_downtime (day, line_id, station_id, reason, operators_affected, note, by_user) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *",
        [day, lineId, String(b.stationId || "").slice(0, 60), reason, operators, String(b.note || "").slice(0, 300), String(b.byUser || "").slice(0, 80)],
      );
      return ins[0];
    });
    if (!made) { res.status(409).json({ message: "That stoppage is already running on this line. Stop it first." }); return; }
    res.status(201).json(rowOut(made));
  });

  // Stop it. The minutes are the time it ran (at least one), and flow into the day's lost time. A stoppage left running past the end of its day's shift
  // (forgotten overnight) is booked only up to the shift end, and never more than 1440 minutes.
  r.post("/:id/stop", async (req, res) => {
    await init(pool);
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) { res.status(404).json({ message: "Stoppage not found" }); return; }
    const open = (await pool.query("SELECT day, line_id, started_at FROM robot_downtime WHERE id = $1 AND ended_at IS NULL", [id])).rows[0];
    if (!open) { res.status(404).json({ message: "That stoppage is not running." }); return; }
    const nowMs = Date.now();
    const startMs = new Date(open.started_at).getTime();
    let shiftEndMs: number | null = null;
    try {
      const sh = shiftFor((await getConfig()).shift, open.day, open.line_id);
      // The shift end as a real moment: midnight of the day in South Africa (two hours ahead of UTC) plus the end minute.
      if (sh.working) shiftEndMs = new Date(open.day + "T00:00:00Z").getTime() - 2 * 3600 * 1000 + sh.endMinute * 60000;
    } catch { /* no shift to read: the 1440 minute cap still applies */ }
    const { endMs, minutes } = stoppageEnd(startMs, nowMs, shiftEndMs);
    const q = await pool.query(
      "UPDATE robot_downtime SET ended_at = $2::timestamptz, minutes = $3 WHERE id = $1 AND ended_at IS NULL RETURNING *",
      [id, new Date(endMs).toISOString(), minutes],
    );
    if (!q.rows.length) { res.status(404).json({ message: "That stoppage is not running." }); return; }
    await applyDowntimeToLosses(pool, q.rows[0].day, q.rows[0].line_id, [q.rows[0].reason]);
    res.json(rowOut(q.rows[0]));
  });

  // A stoppage typed in afterwards (the paper path): minutes and operators.
  r.post("/", async (req, res) => {
    await init(pool);
    const b = req.body || {};
    const lineId = String(b.lineId || "").trim();
    const reason = String(b.reason || "").trim().slice(0, 60);
    const minutes = whole(b.minutes, 1440);
    if (!isDay(b.date) || !lineId || !reason || !minutes || !(await knownLine(lineId))) { res.status(400).json({ message: "A date, a line, a reason and the minutes lost are required." }); return; }
    const operators = b.operators === undefined || b.operators === "" ? await headcount(b.date, lineId) : whole(b.operators, 10000);
    if (!operators) { res.status(400).json({ message: "Operators affected must be a whole number above 0." }); return; }
    const q = await pool.query(
      "INSERT INTO robot_downtime (day, line_id, station_id, reason, started_at, ended_at, minutes, operators_affected, note, by_user) VALUES ($1,$2,$3,$4, now() - ($5::int * interval '1 minute'), now(), $5, $6, $7, $8) RETURNING *",
      [b.date, lineId, String(b.stationId || "").slice(0, 60), reason, minutes, operators, String(b.note || "").slice(0, 300), String(b.byUser || "").slice(0, 80)],
    );
    await applyDowntimeToLosses(pool, b.date, lineId, [reason]);
    res.status(201).json(rowOut(q.rows[0]));
  });

  r.delete("/:id", async (req, res) => {
    await init(pool);
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) { res.status(404).json({ message: "Stoppage not found" }); return; }
    const q = await pool.query("DELETE FROM robot_downtime WHERE id = $1 RETURNING day, line_id, reason", [id]);
    if (!q.rows.length) { res.status(404).json({ message: "Stoppage not found" }); return; }
    await applyDowntimeToLosses(pool, q.rows[0].day, q.rows[0].line_id, [q.rows[0].reason]);
    res.json({ ok: true });
  });

  return r;
}
