import { Router, type IRouter } from "express";
import type { Pool } from "pg";
import { applyDowntimeToLosses } from "./downtime";

// Line changes: the line stops one job and starts another. Each is recorded with the time lost, when the first bundle came off and when the line
// got back to 70% of its target, so the planner knows what a changeover really costs on each line (the prediction adds the median). The minutes
// lost are also written as a "Style changeover" stoppage, so they land in End of shift's lost time without being typed twice.

const isDay = (s: unknown): s is string => typeof s === "string" && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(s);
const saToday = () => new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 10);
const hhmm = (v: unknown): string | null => { const s = String(v === undefined || v === null ? "" : v).trim(); if (!s) return ""; return /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? s : null; };
const REASON = "Style changeover";

const out = (x: any) => ({
  id: Number(x.id), lineId: x.line_id, day: x.day, fromOrderId: x.from_order_id, toOrderId: x.to_order_id, fromOrderNo: x.from_order_no || "", toOrderNo: x.to_order_no || "",
  plannedStart: x.planned_start, actualStart: x.actual_start, firstBundleOff: x.first_bundle_off, reached70At: x.reached_70_at, minutesLost: Number(x.minutes_lost), note: x.note,
});

const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };

export function lineChangesRouter(pool: Pool, getConfig: () => Promise<any>): IRouter {
  const r: IRouter = Router();
  const SELECT = "SELECT c.*, f.order_no AS from_order_no, t.order_no AS to_order_no FROM line_changes c LEFT JOIN orders f ON f.id::text = c.from_order_id LEFT JOIN orders t ON t.id::text = c.to_order_id";
  const knownLine = async (lineId: string) => ((await getConfig()).lines || []).some((l: any) => l.id === lineId);
  const tag = (id: number) => "Line change #" + id;

  // Writes (or removes) the stoppage that carries this change's lost minutes into End of shift.
  async function syncDowntime(id: number, day: string, lineId: string, minutes: number, note: string) {
    // The note is the tag alone or the tag, a colon and a space, then the typed note. Matching the whole tag stops #1 from also catching #10 to #19 and #100 upwards.
    await pool.query("DELETE FROM robot_downtime WHERE note = $1 OR note LIKE $1 || ': %'", [tag(id)]);
    if (minutes > 0) {
      const op = await pool.query("SELECT operators FROM robot_run WHERE day = $1 AND line_id = $2", [day, lineId]).catch(() => ({ rows: [] as any[] }));
      const operators = op.rows[0] ? Math.max(1, Math.round(Number(op.rows[0].operators))) : 1;
      await pool.query(
        "INSERT INTO robot_downtime (day, line_id, station_id, reason, started_at, ended_at, minutes, operators_affected, note, by_user) VALUES ($1,$2,'',$3, now() - ($4::int * interval '1 minute'), now(), $4, $5, $6, '')",
        [day, lineId, REASON, minutes, operators, tag(id) + (note ? ": " + note.slice(0, 200) : "")],
      );
    }
    await applyDowntimeToLosses(pool, day, lineId, [REASON]);
  }

  r.get("/", async (req, res) => {
    const lineId = String(req.query.lineId || "");
    const from = isDay(req.query.from) ? String(req.query.from) : "0000-00-00";
    const q = await pool.query(SELECT + " WHERE ($1 = '' OR c.line_id = $1) AND c.day >= $2 ORDER BY c.day DESC, c.id DESC LIMIT 300", [lineId, from]);
    const all = await pool.query("SELECT line_id, minutes_lost FROM line_changes WHERE minutes_lost > 0");
    const by = new Map<string, number[]>();
    for (const x of all.rows) by.set(x.line_id, [...(by.get(x.line_id) || []), Number(x.minutes_lost)]);
    res.json({ rows: q.rows.map(out), perLine: Array.from(by.entries()).map(([id, m]) => ({ lineId: id, changes: m.length, medianMinutes: Math.round(median(m)) })) });
  });

  const read = (b: any, cur: any = {}) => {
    const first = b.firstBundleOff === undefined ? cur.first_bundle_off || "" : hhmm(b.firstBundleOff);
    const reached = b.reached70At === undefined ? cur.reached_70_at || "" : hhmm(b.reached70At);
    const start = b.actualStart === undefined ? cur.actual_start || "" : hhmm(b.actualStart);
    const planned = b.plannedStart === undefined ? cur.planned_start || "" : (isDay(b.plannedStart) || b.plannedStart === "" ? String(b.plannedStart) : null);
    const mins = b.minutesLost === undefined ? Number(cur.minutes_lost || 0) : Number(b.minutesLost);
    return { first, reached, start, planned, mins };
  };
  const bad = (v: ReturnType<typeof read>) => v.first === null || v.reached === null || v.start === null || v.planned === null || !Number.isInteger(v.mins) || v.mins < 0 || v.mins > 1440;
  const MSG = "Times must be HH:MM, the minutes lost a whole number up to 1440.";

  r.post("/", async (req, res) => {
    const b = req.body || {};
    const lineId = String(b.lineId || "").trim();
    const day = b.day === undefined ? saToday() : b.day;
    if (!lineId || !isDay(day) || !(await knownLine(lineId))) { res.status(400).json({ message: "A line and a date are required." }); return; }
    if (!String(b.toOrderId || "").trim()) { res.status(400).json({ message: "Say which job the line changed to." }); return; }
    const v = read(b);
    if (bad(v)) { res.status(400).json({ message: MSG }); return; }
    const q = await pool.query(
      "INSERT INTO line_changes (line_id, day, from_order_id, to_order_id, planned_start, actual_start, first_bundle_off, reached_70_at, minutes_lost, note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id",
      [lineId, day, String(b.fromOrderId || "").slice(0, 40), String(b.toOrderId).slice(0, 40), v.planned, v.start, v.first, v.reached, v.mins, String(b.note || "").slice(0, 300)],
    );
    const id = Number(q.rows[0].id);
    await syncDowntime(id, day, lineId, v.mins, String(b.note || ""));
    res.status(201).json((await pool.query(SELECT + " WHERE c.id = $1", [id])).rows.map(out)[0]);
  });

  r.put("/:id", async (req, res) => {
    const id = Number(req.params.id);
    const cur = Number.isInteger(id) ? (await pool.query("SELECT * FROM line_changes WHERE id = $1", [id])).rows[0] : null;
    if (!cur) { res.status(404).json({ message: "Line change not found" }); return; }
    const b = req.body || {};
    const v = read(b, cur);
    if (bad(v)) { res.status(400).json({ message: MSG }); return; }
    const note = b.note === undefined ? cur.note : String(b.note).slice(0, 300);
    await pool.query("UPDATE line_changes SET planned_start=$2, actual_start=$3, first_bundle_off=$4, reached_70_at=$5, minutes_lost=$6, note=$7 WHERE id=$1", [id, v.planned, v.start, v.first, v.reached, v.mins, note]);
    await syncDowntime(id, cur.day, cur.line_id, v.mins, note);
    res.json((await pool.query(SELECT + " WHERE c.id = $1", [id])).rows.map(out)[0]);
  });

  r.delete("/:id", async (req, res) => {
    const id = Number(req.params.id);
    const cur = Number.isInteger(id) ? (await pool.query("DELETE FROM line_changes WHERE id = $1 RETURNING day, line_id", [id])).rows[0] : null;
    if (!cur) { res.status(404).json({ message: "Line change not found" }); return; }
    await syncDowntime(id, cur.day, cur.line_id, 0, "");
    res.json({ ok: true });
  });

  return r;
}
