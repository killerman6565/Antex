import { Router, type IRouter } from "express";
import type { Pool } from "pg";
import { withTx } from "../lib/pg";

// End of shift: lost time by reason and the end-of-line quality check, one record per line per day, plus the reason given for an hour
// that came in under target (robot_hour_reasons). Output, operators, minutes worked and SMV are not entered again here: they come
// from Line setup and the hourly scores (robot_dash_daily). The dashboard joins them to give lost-time drivers, quality and OEE.
//
// lost    = { reason: operator minutes }                  (minutes lost x operators affected)
// detail  = { reason: { minutes, operators } }            (what was typed, so the record can be edited again)
// quality = { checked, rejected, reworked, defects: { defect type: units } } or null when no check was done
//
// robot_loss_events keeps each stop entered on a line tablet (day, line, reason, minutes, operators, when, who). Adding one also adds its operator
// minutes to the line-day record above, in one transaction, so End of shift fills in by itself and two tablets cannot overwrite each other.
// GET /log lists every stop in a period: the tablet entries, and End of shift entries typed by hand where no tablet entry exists.
//
// Saving a quality check also writes the rejects and reworks to robot_quality, which the QMS reads for its daily reject and rework
// rates, so quality is typed once.

let ready: Promise<void> | null = null;
export function initLosses(pool: Pool): Promise<void> {
  if (!ready) {
    ready = (async () => {
      await pool.query(
        "CREATE TABLE IF NOT EXISTS robot_losses (day TEXT NOT NULL, line_id TEXT NOT NULL, lost JSONB NOT NULL DEFAULT '{}'::jsonb, quality JSONB, notes TEXT NOT NULL DEFAULT '', updated TEXT NOT NULL DEFAULT '', PRIMARY KEY (day, line_id))",
      );
      await pool.query("ALTER TABLE robot_losses ADD COLUMN IF NOT EXISTS detail JSONB NOT NULL DEFAULT '{}'::jsonb");
      await pool.query(
        "CREATE TABLE IF NOT EXISTS robot_hour_reasons (day TEXT NOT NULL, line_id TEXT NOT NULL, slot_id TEXT NOT NULL, reason TEXT NOT NULL, PRIMARY KEY (day, line_id, slot_id))",
      );
      await pool.query(
        "CREATE TABLE IF NOT EXISTS robot_loss_events (id SERIAL PRIMARY KEY, day TEXT NOT NULL, line_id TEXT NOT NULL, reason TEXT NOT NULL, minutes INTEGER NOT NULL, operators INTEGER NOT NULL, at TIMESTAMPTZ NOT NULL DEFAULT now(), by TEXT NOT NULL DEFAULT '')",
      );
      await pool.query("CREATE INDEX IF NOT EXISTS robot_loss_events_day ON robot_loss_events (day, line_id)");
    })();
    ready.catch(() => {
      ready = null;
    });
  }
  return ready;
}

const isDay = (s: unknown): s is string => typeof s === "string" && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(s);
const wholeNumber = (v: unknown, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= max && Math.floor(n) === n ? n : null;
};

/** Cleans a { name: count } map: names up to 60 characters, whole numbers, zeros dropped, at most 30 entries. */
function cleanCounts(v: unknown, max: number): Record<string, number> | string {
  if (v === undefined || v === null) return {};
  if (typeof v !== "object" || Array.isArray(v)) return "must be an object of name: number";
  const out: Record<string, number> = {};
  const entries = Object.entries(v as Record<string, unknown>);
  if (entries.length > 30) return "too many entries";
  for (const [k, raw] of entries) {
    const key = String(k).trim().slice(0, 60);
    if (!key) continue;
    const n = wholeNumber(raw, max);
    if (n === null) return `"${key}" must be a whole number from 0 to ${max}`;
    if (n > 0) out[key] = n;
  }
  return out;
}

/** Cleans { reason: { minutes, operators } }: whole numbers, entries with no minutes dropped. */
function cleanDetail(v: unknown): Record<string, { minutes: number; operators: number }> {
  const out: Record<string, { minutes: number; operators: number }> = {};
  if (!v || typeof v !== "object" || Array.isArray(v)) return out;
  for (const [k, raw] of Object.entries(v as Record<string, any>).slice(0, 30)) {
    const key = String(k).trim().slice(0, 60);
    const minutes = wholeNumber(raw && raw.minutes, 100000);
    const operators = wholeNumber(raw && raw.operators, 10000);
    if (key && minutes && operators) out[key] = { minutes, operators };
  }
  return out;
}

const rowOut = (x: any) => ({
  day: x.day,
  lineId: x.line_id,
  lost: x.lost || {},
  detail: x.detail || {},
  quality: x.quality || null,
  notes: x.notes || "",
  updated: x.updated || "",
  // false for a row made only by stoppages captured at the line, until a supervisor saves End of shift
  reviewed: x.reviewed !== false,
});

// Works the line's daily record out again. Loaded when needed: this file is imported by index.ts, which owns the config.
export async function refreshLine(pool: Pool, day: string, lineId: string): Promise<void> {
  try {
    const { getConfig } = await import("./index");
    const { snapshotLine } = await import("./ext");
    await snapshotLine(pool, await getConfig(), day, lineId);
  } catch (e: any) {
    console.error("[robot] could not refresh the daily record after the lost time changed:", e && e.message ? e.message : e);
  }
}

export function lossesRouter(pool: Pool): IRouter {
  const r: IRouter = Router();

  r.get("/", async (req, res) => {
    const from = req.query.from;
    const to = req.query.to;
    if (!isDay(from) || !isDay(to)) {
      res.status(400).json({ message: "from and to must be YYYY-MM-DD" });
      return;
    }
    await initLosses(pool);
    const q = await pool.query("SELECT * FROM robot_losses WHERE day >= $1 AND day <= $2 ORDER BY day, line_id", [from, to]);
    res.json({ rows: q.rows.map(rowOut) });
  });

  // Create or replace the record for a line on a day.
  r.put("/", async (req, res) => {
    const b = req.body || {};
    if (!isDay(b.day)) {
      res.status(400).json({ message: "day must be YYYY-MM-DD" });
      return;
    }
    const lineId = String(b.lineId || "").trim();
    if (!lineId || lineId.length > 60) {
      res.status(400).json({ message: "lineId is required" });
      return;
    }
    const lost = cleanCounts(b.lost, 1000000);
    if (typeof lost === "string") {
      res.status(400).json({ message: "Lost time: " + lost });
      return;
    }
    const detail = cleanDetail(b.detail);
    let quality: any = null;
    if (b.quality) {
      const checked = wholeNumber(b.quality.checked, 1000000);
      const rejected = wholeNumber(b.quality.rejected ?? 0, 1000000);
      const reworked = wholeNumber(b.quality.reworked ?? 0, 1000000);
      if (checked === null || rejected === null || reworked === null) {
        res.status(400).json({ message: "Quality: checked, rejected and reworked must be whole numbers" });
        return;
      }
      if (rejected + reworked > checked) {
        res.status(400).json({ message: "Rejected plus reworked can't be more than units checked" });
        return;
      }
      const defects = cleanCounts(b.quality.defects, 1000000);
      if (typeof defects === "string") {
        res.status(400).json({ message: "Defects: " + defects });
        return;
      }
      if (checked > 0) quality = { checked, rejected, reworked, defects };
    }
    const notes = String(b.notes || "").slice(0, 500);
    await initLosses(pool);
    // The row is locked while it is read and written. A stoppage stopped at the line while the page was open is in the stored copy but not in the page's copy:
    // a reason that has closed stoppages for the day and is missing from what the page sent is kept from the stored copy instead of being wiped.
    const saved = await withTx(async (tq) => {
      await tq("INSERT INTO robot_losses (day, line_id, lost, detail, updated, reviewed) VALUES ($1,$2,'{}'::jsonb,'{}'::jsonb,'',true) ON CONFLICT (day, line_id) DO NOTHING", [b.day, lineId]);
      const cur = (await tq("SELECT lost, detail FROM robot_losses WHERE day = $1 AND line_id = $2 FOR UPDATE", [b.day, lineId]))[0];
      const stops = await tq("SELECT DISTINCT reason FROM robot_downtime WHERE day = $1 AND line_id = $2 AND ended_at IS NOT NULL", [b.day, lineId]);
      for (const s of stops) {
        const reason = String(s.reason);
        if (!(reason in lost) && !(reason in detail) && cur && cur.lost && reason in cur.lost) {
          lost[reason] = cur.lost[reason];
          if (cur.detail && cur.detail[reason]) detail[reason] = cur.detail[reason];
        }
      }
      const rows = await tq(
        "UPDATE robot_losses SET lost = $3::jsonb, detail = $4::jsonb, quality = $5::jsonb, notes = $6, updated = $7, reviewed = true WHERE day = $1 AND line_id = $2 RETURNING *",
        [b.day, lineId, JSON.stringify(lost), JSON.stringify(detail), quality ? JSON.stringify(quality) : null, notes, new Date().toISOString()],
      );
      return rows[0];
    });
    // Lost time for reasons outside the line's control comes off the minutes the line is judged on, so the day's record is worked out again.
    await refreshLine(pool, b.day, lineId);
    // The same rejects and reworks feed the QMS reject and rework rates (shortage is left as it was). Clearing the check sets them back to zero where a row exists.
    if (quality) {
      await pool.query(
        "INSERT INTO robot_quality (day, line_id, rejects, reworks, shortage) VALUES ($1,$2,$3,$4,0) ON CONFLICT (day, line_id) DO UPDATE SET rejects = EXCLUDED.rejects, reworks = EXCLUDED.reworks",
        [b.day, lineId, quality.rejected, quality.reworked],
      ).catch((e: any) => console.error("[robot] could not write rejects and reworks to robot_quality:", e.message));
    } else {
      await pool.query("UPDATE robot_quality SET rejects = 0, reworks = 0 WHERE day = $1 AND line_id = $2", [b.day, lineId])
        .catch((e: any) => console.error("[robot] could not clear rejects and reworks in robot_quality:", e.message));
    }
    res.json(rowOut(saved));
  });

  r.delete("/", async (req, res) => {
    const day = req.query.day;
    const lineId = String(req.query.lineId || "");
    if (!isDay(day) || !lineId) {
      res.status(400).json({ message: "day and lineId are required" });
      return;
    }
    await initLosses(pool);
    await pool.query("DELETE FROM robot_losses WHERE day = $1 AND line_id = $2", [day, lineId]);
    await refreshLine(pool, day, lineId);
    res.json({ ok: true });
  });

  // One stop entered on a line tablet. It is kept as its own line in the log and its operator minutes are added to the day's record, atomically.
  r.post("/events", async (req, res) => {
    const b = req.body || {};
    const day = b.day || b.date;
    const lineId = String(b.lineId || "").trim();
    const reason = String(b.reason || "").trim().slice(0, 60);
    const minutes = wholeNumber(b.minutes, 100000);
    const operators = wholeNumber(b.operators, 10000);
    if (!isDay(day) || !lineId || lineId.length > 60 || !reason) {
      res.status(400).json({ message: "day, lineId and reason are required" });
      return;
    }
    if (!minutes || !operators) {
      res.status(400).json({ message: "minutes and operators must be whole numbers above zero" });
      return;
    }
    let by = "";
    try { by = decodeURIComponent(String(req.headers["x-kiosk"] || "")).slice(0, 120); } catch { by = ""; }
    await initLosses(pool);
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("INSERT INTO robot_losses (day, line_id, lost, detail, quality, notes, updated) VALUES ($1,$2,'{}'::jsonb,'{}'::jsonb,NULL,'',$3) ON CONFLICT (day, line_id) DO NOTHING", [day, lineId, new Date().toISOString()]);
      const cur = (await c.query("SELECT lost, detail FROM robot_losses WHERE day = $1 AND line_id = $2 FOR UPDATE", [day, lineId])).rows[0];
      const lost: Record<string, number> = { ...(cur.lost || {}) };
      const detail: Record<string, { minutes: number; operators: number }> = { ...(cur.detail || {}) };
      const before = detail[reason] || (lost[reason] ? { minutes: lost[reason], operators: 1 } : null);
      const totalMinutes = (before ? before.minutes : 0) + minutes;
      lost[reason] = (before ? before.minutes * before.operators : 0) + minutes * operators;
      detail[reason] = { minutes: totalMinutes, operators: Math.max(1, Math.round(lost[reason] / totalMinutes)) };
      await c.query("UPDATE robot_losses SET lost = $3, detail = $4, updated = $5 WHERE day = $1 AND line_id = $2", [day, lineId, JSON.stringify(lost), JSON.stringify(detail), new Date().toISOString()]);
      await c.query("INSERT INTO robot_loss_events (day, line_id, reason, minutes, operators, by) VALUES ($1,$2,$3,$4,$5,$6)", [day, lineId, reason, minutes, operators, by]);
      const row = (await c.query("SELECT * FROM robot_losses WHERE day = $1 AND line_id = $2", [day, lineId])).rows[0];
      await c.query("COMMIT");
      res.status(201).json(rowOut(row));
    } catch (e: any) {
      try { await c.query("ROLLBACK"); } catch { /* the original error matters more */ }
      res.status(500).json({ message: e.message });
    } finally {
      c.release();
    }
  });

  // Every stop in a period, for the dashboard list and the cost of lost time. Tablet entries are listed one by one. A reason that was typed on End of
  // shift for a line and day with no tablet entry of that reason is listed once, from the day's record.
  r.get("/log", async (req, res) => {
    const from = req.query.from;
    const to = req.query.to;
    if (!isDay(from) || !isDay(to)) {
      res.status(400).json({ message: "from and to must be YYYY-MM-DD" });
      return;
    }
    await initLosses(pool);
    const ev = (await pool.query("SELECT id, day, line_id, reason, minutes, operators, at, by FROM robot_loss_events WHERE day >= $1 AND day <= $2 ORDER BY day DESC, at DESC", [from, to])).rows;
    const recs = (await pool.query("SELECT day, line_id, lost, detail, updated FROM robot_losses WHERE day >= $1 AND day <= $2", [from, to])).rows;
    const seen = new Set(ev.map((e: any) => e.day + "|" + e.line_id + "|" + e.reason));
    const rows: any[] = ev.map((e: any) => ({ id: "e" + e.id, day: e.day, lineId: e.line_id, reason: e.reason, minutes: e.minutes, operators: e.operators, operatorMinutes: e.minutes * e.operators, source: "tablet", at: e.at, by: e.by || "" }));
    for (const rec of recs) {
      for (const [reason, om] of Object.entries((rec.lost || {}) as Record<string, number>)) {
        if (seen.has(rec.day + "|" + rec.line_id + "|" + reason)) continue;
        const d = rec.detail && rec.detail[reason];
        rows.push({ id: "r" + rec.day + rec.line_id + reason, day: rec.day, lineId: rec.line_id, reason, minutes: d ? d.minutes : Number(om), operators: d ? d.operators : 1, operatorMinutes: Number(om), source: "end of shift", at: rec.updated || "", by: "" });
      }
    }
    rows.sort((a, b) => (a.day === b.day ? String(b.at).localeCompare(String(a.at)) : b.day.localeCompare(a.day)));
    res.json({ rows });
  });

  // The reason given for an hour that came in under target, on the Enter scores page. One reason per hour per line.
  r.get("/hours", async (req, res) => {
    const from = req.query.from || req.query.date;
    const to = req.query.to || req.query.date;
    if (!isDay(from) || !isDay(to)) {
      res.status(400).json({ message: "date (or from and to) must be YYYY-MM-DD" });
      return;
    }
    await initLosses(pool);
    const q = await pool.query("SELECT day, line_id, slot_id, reason FROM robot_hour_reasons WHERE day >= $1 AND day <= $2", [from, to]);
    res.json({ rows: q.rows.map((x: any) => ({ day: x.day, lineId: x.line_id, slotId: x.slot_id, reason: x.reason })) });
  });

  r.put("/hours", async (req, res) => {
    const b = req.body || {};
    const lineId = String(b.lineId || "").trim();
    const slotId = String(b.slotId || "").trim();
    if (!isDay(b.date) || !lineId || !slotId || lineId.length > 60 || slotId.length > 60) {
      res.status(400).json({ message: "date, lineId and slotId are required" });
      return;
    }
    const reason = String(b.reason || "").trim().slice(0, 60);
    await initLosses(pool);
    if (!reason) await pool.query("DELETE FROM robot_hour_reasons WHERE day = $1 AND line_id = $2 AND slot_id = $3", [b.date, lineId, slotId]);
    else await pool.query("INSERT INTO robot_hour_reasons (day, line_id, slot_id, reason) VALUES ($1,$2,$3,$4) ON CONFLICT (day, line_id, slot_id) DO UPDATE SET reason = EXCLUDED.reason", [b.date, lineId, slotId, reason]);
    res.json({ ok: true });
  });

  return r;
}
