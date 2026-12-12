import { lostReasonList, defectTypeList, replaceReasons } from "../lib/reasons";
import { Router, type IRouter } from "express";
import { getPool, withTx } from "../lib/pg";
import type { Pool } from "pg";
import { requireAdmin } from "../lib/authorization";
import { extRouter, snapshotLine, daySlots } from "./ext";
import { defaultShift, migrateLegacySlots, legacySlots, normalisePattern, shiftFor, validateShift, dailyTarget, type ShiftConfig } from "@workspace/production-calc";
import { applyBenchmark, markBenchmarkSource } from "./benchmark";
import { getRef, linkTaktOps, syncRobotGarments } from "../ref/store";
import { idsUnified, robotGarmentsFromRef, robotLinesFromRef } from "../ref/readthrough";
import { recordGarmentTimes, timesFromStudy, withTaktLock } from "./timeStudy";
import { mergeTakt, taktRev } from "./taktMerge";
import { buildDemo, demoStatus, removeDemo } from "./demo";
import { buildDemoOrders, demoOrdersStatus, removeDemoOrders } from "./demoOrders";
import { DEMO_DATA } from "../lib/features";
import { styleInsights } from "./insights";
import { lossesRouter } from "./losses";
import { planningRouter } from "./planning";
import { flowRouter } from "./flow";
import { downtimeRouter } from "./downtime";
import { lineChangesRouter } from "./lineChanges";
import { seedDemoLosses } from "./demoLosses";
import { bundlesRouter } from "./bundles";
import { DEMO_MODE } from "../lib/demo";
import { saToday } from "../purchasing/util";

const router: IRouter = Router();
export const pool = getPool();

const DEFAULT_CONFIG = {
  slots: [
    { id: "s1", label: "08:00" },
    { id: "s2", label: "09:00" },
    { id: "s3", label: "10:00" },
    { id: "s4", label: "11:15" },
    { id: "s5", label: "12:15" },
    { id: "s6", label: "13:30" },
    { id: "s7", label: "14:30" },
    { id: "s8", label: "15:30" },
    { id: "s9", label: "16:30" },
  ],
  garments: [
    { id: "g1", name: "Golfers", target: "80" },
    { id: "g2", name: "Contipants", target: "50" },
    { id: "g3", name: "Contijackets", target: "40" },
    { id: "g4", name: "Skirts", target: "40" },
  ],
  lines: [
    { id: "l1", name: "Line 1", garmentId: "", target: "120" },
    { id: "l2", name: "Line 2", garmentId: "", target: "120" },
    { id: "l3", name: "Line 3", garmentId: "g2", target: "" },
  ],
  redBelow: "50",
  greenFrom: "75",
};

let ready: Promise<void> | null = null;
export function init(): Promise<void> {
  if (!ready) {
    const stmts = [
      "CREATE TABLE IF NOT EXISTS robot_config (key TEXT PRIMARY KEY, data JSONB NOT NULL)",
      "CREATE TABLE IF NOT EXISTS robot_takt (key TEXT PRIMARY KEY, data JSONB NOT NULL)",
      "CREATE TABLE IF NOT EXISTS robot_scores (day TEXT NOT NULL, line_id TEXT NOT NULL, slot_id TEXT NOT NULL, value NUMERIC NOT NULL, PRIMARY KEY (day, line_id, slot_id))",
      "CREATE TABLE IF NOT EXISTS robot_targets (day TEXT NOT NULL, line_id TEXT NOT NULL, target NUMERIC NOT NULL, garment TEXT NOT NULL DEFAULT '', PRIMARY KEY (day, line_id))",
      "CREATE TABLE IF NOT EXISTS robot_daily (day TEXT NOT NULL, line_id TEXT NOT NULL, total NUMERIC NOT NULL, hourly NUMERIC NOT NULL, target NUMERIC NOT NULL, slots_filled INTEGER NOT NULL, PRIMARY KEY (day, line_id))",
      // What each line scrapped, reworked and was short of each day: the daily reject rate, rework rate and shortage report of the QMS.
      "CREATE TABLE IF NOT EXISTS robot_quality (day TEXT NOT NULL, line_id TEXT NOT NULL, rejects INTEGER NOT NULL DEFAULT 0, reworks INTEGER NOT NULL DEFAULT 0, shortage INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, line_id))",
    ];
    ready = stmts.reduce((p: Promise<any>, q) => p.then(() => pool.query(q)), Promise.resolve()).then(() => undefined);
    ready.catch(() => {
      ready = null;
    });
  }
  return ready;
}

router.use(async (_req, res, next) => {
  if (!process.env.DATABASE_URL) {
    res.status(503).json({ message: "DATABASE_URL is not set" });
    return;
  }
  try {
    await init();
    next();
  } catch (e: any) {
    res.status(503).json({ message: "Robot database unavailable: " + e.message });
  }
});

// The robot's own settings (time slots, colour bands, holidays). Once the ids are unified (ref/unify.ts) the garment
// types and lines are not kept here at all: they are read from Settings every time, with the same ids as before.
// The shift calendar (patterns of hourly slots with their start, end and breaks, the week, holidays and overrides) lives in the same row
// as the rest of the settings, under "shift". A database that has none gets one: a fresh database gets the starting pattern
// (production-calc defaultShift), and one that already has settings gets a shift made from its old list of slots, so nothing it
// entered changes. The old flat list of slots and the list of holidays are kept in step with it for the screens that still read them.
function shiftOf(stored: any, hasRow: boolean): ShiftConfig {
  if (stored && stored.shift && validateShift(stored.shift).length === 0) return stored.shift as ShiftConfig;
  const holidays: string[] = Array.isArray(stored && stored.holidays) ? stored.holidays : [];
  if (!hasRow) return { ...defaultShift(), holidays };
  return migrateLegacySlots(Array.isArray(stored.slots) ? stored.slots : [], holidays);
}

export async function getConfig(): Promise<any> {
  const r = await pool.query("SELECT data FROM robot_config WHERE key = 'main'");
  const hasRow = !!r.rows[0];
  const stored = hasRow ? r.rows[0].data : DEFAULT_CONFIG;
  const shift = shiftOf(stored, hasRow);
  const withShift: any = { ...stored, shift, slots: legacySlots(shift), holidays: shift.holidays };
  // The lost-time reasons and defect types are kept in Settings, Reason lists (lib/reasons.ts); the old copy in this record is only a fallback.
  const [lost, defects] = await Promise.all([lostReasonList(), defectTypeList()]);
  if (lost) withShift.lostReasons = lost;
  if (defects) withShift.defectTypes = defects;
  if (await idsUnified()) return { ...withShift, garments: await robotGarmentsFromRef(), lines: await robotLinesFromRef() };
  return withShift;
}

export function hourlyFor(line: any, cfg: any): { target: number; garment: string } {
  const g = line.garmentId ? (cfg.garments || []).find((x: any) => x.id === line.garmentId) : null;
  const t = parseFloat(g ? g.target : line.target);
  return { target: isFinite(t) ? t : 0, garment: g ? g.name : "" };
}

export function isDay(s: unknown): s is string {
  return typeof s === "string" && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(s);
}

function shiftDay(day: string, delta: number): string {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

router.get("/config", async (_req, res) => {
  res.json(await getConfig());
});

router.put("/config", requireAdmin, async (req, res) => {
  // What the page sends is merged over the stored settings (a save that leaves a setting out, or an empty body, keeps it), and the stored row is locked while it is merged and written.
  const input: any = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
  const unified = await idsUnified();
  let body: any = input;
  // The shift is the truth for the hourly slots. The page may still send the old flat list and holiday list: the holidays are taken into the
  // shift, and the flat list is always made from it.
  // The two reason lists belong to Settings, Reason lists: a save from this page changes them there.
  if (Array.isArray(body.lostReasons)) await replaceReasons("lost_time", body.lostReasons.map((x: any) => ({ name: String(x.reason || ""), flags: { offStandard: !!x.offStandard } })));
  if (Array.isArray(body.defectTypes)) await replaceReasons("defect", body.defectTypes.map((n: any) => ({ name: String(n) })));
  await withTx(async (q) => {
    const cur = await q("SELECT data FROM robot_config WHERE key = 'main' FOR UPDATE");
    const hasRow = !!cur[0];
    const stored = hasRow ? cur[0].data : DEFAULT_CONFIG;
    // Garment types and lines are edited only in Settings once the ids are unified: keep the old stored copy as it was and save the rest.
    body = unified ? { ...stored, ...input, garments: stored.garments || [], lines: stored.lines || [] } : { ...stored, ...input };
    let shift: ShiftConfig = body.shift && validateShift(body.shift).length === 0 ? body.shift : shiftOf(stored, hasRow);
    // Only a holiday list that this save sent counts: the stored one is already inside the shift.
    if (Array.isArray(input.holidays)) shift = { ...shift, holidays: Array.from(new Set(input.holidays.filter((h: unknown) => isDay(h)))) as string[] };
    body = { ...body, shift, slots: legacySlots(shift), holidays: shift.holidays };
    await q("INSERT INTO robot_config (key, data) VALUES ('main', $1::jsonb) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data", [JSON.stringify(body)]);
  });
  res.json({ ok: true });
});

// The shift calendar. GET gives it with the starting pattern (to offer "reset"); PUT saves it after checking it (administrators only).
router.get("/shift", async (_req, res) => {
  const cfg = await getConfig();
  res.json({ shift: cfg.shift, starting: defaultShift() });
});

router.put("/shift", requireAdmin, async (req, res) => {
  const input = req.body && req.body.shift;
  if (!input || typeof input !== "object" || !Array.isArray(input.patterns)) {
    res.status(400).json({ message: "A shift calendar is required." });
    return;
  }
  const shift: ShiftConfig = {
    patterns: input.patterns.map((p: any) => normalisePattern({ id: String(p.id || ""), name: String(p.name || "").trim(), slots: Array.isArray(p.slots) ? p.slots : [], breaks: Array.isArray(p.breaks) ? p.breaks : [] })),
    week: { mon: "", tue: "", wed: "", thu: "", fri: "", sat: "", sun: "", ...(input.week || {}) },
    cycle: input.cycle && typeof input.cycle === "object" && Array.isArray(input.cycle.days) ? { name: String(input.cycle.name || ""), anchor: String(input.cycle.anchor || ""), days: input.cycle.days.map((d: unknown) => String(d || "")) } : null,
    holidays: Array.isArray(input.holidays) ? Array.from(new Set(input.holidays.filter((h: unknown) => isDay(h)))) as string[] : [],
    dayOverrides: input.dayOverrides && typeof input.dayOverrides === "object" ? input.dayOverrides : {},
    lineOverrides: input.lineOverrides && typeof input.lineOverrides === "object" ? input.lineOverrides : {},
  };
  const problems = validateShift(shift);
  if (problems.length) {
    res.status(400).json({ message: problems[0], problems });
    return;
  }
  // Read the stored settings under a lock and write the new shift into them, so a save of the settings at the same moment is not lost.
  await withTx(async (q) => {
    const cur = await q("SELECT data FROM robot_config WHERE key = 'main' FOR UPDATE");
    const base = cur[0] ? cur[0].data : DEFAULT_CONFIG;
    const next = { ...base, shift, slots: legacySlots(shift), holidays: shift.holidays };
    await q("INSERT INTO robot_config (key, data) VALUES ('main', $1::jsonb) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data", [JSON.stringify(next)]);
  });
  res.json({ ok: true, shift });
});

// One day's hourly slots for a line (or the factory), from the shift calendar: what the Board, Enter scores and the hourly sheet show.
router.get("/shift/day", async (req, res) => {
  const day = req.query.date;
  if (!isDay(day)) {
    res.status(400).json({ message: "date must be YYYY-MM-DD" });
    return;
  }
  const cfg = await getConfig();
  res.json(shiftFor(cfg.shift, day, String(req.query.lineId || "")));
});

// The minutes behind each line's efficiency for one day (earned, present, lost off-standard), for the Board and the TV. Efficiency is
// worked out in the page from these by adding the minutes of the lines first and dividing once.
export async function minutesRows(day: string) {
  const q = await pool.query("SELECT line_id, earned_minutes, present_minutes, off_standard_minutes, present_source FROM robot_dash_daily WHERE day = $1 AND line_id <> '_factory'", [day]);
  return q.rows.map((x: any) => ({ lineId: x.line_id, earnedMinutes: Number(x.earned_minutes), presentMinutes: Number(x.present_minutes), offStandardMinutes: Number(x.off_standard_minutes), presentSource: x.present_source || "" }));
}

router.get("/minutes", async (req, res) => {
  const day = req.query.date;
  if (!isDay(day)) {
    res.status(400).json({ message: "date must be YYYY-MM-DD" });
    return;
  }
  res.json({ rows: await minutesRows(day) });
});

router.get("/day", async (req, res) => {
  const day = req.query.date;
  if (!isDay(day)) {
    res.status(400).json({ message: "date must be YYYY-MM-DD" });
    return;
  }
  const cfg = await getConfig();
  const sc = await pool.query("SELECT line_id, slot_id, value FROM robot_scores WHERE day = $1", [day]);
  const tg = await pool.query("SELECT line_id, target, garment FROM robot_targets WHERE day = $1", [day]);
  const targets: Record<string, { target: number; garment: string }> = {};
  (cfg.lines || []).forEach((l: any) => {
    targets[l.id] = hourlyFor(l, cfg);
  });
  // A target saved for the day came from Start your lines (people, skills and times); without one the line shows its garment's fixed pace.
  const targetSource: Record<string, "setup" | "default"> = {};
  (cfg.lines || []).forEach((l: any) => { targetSource[l.id] = "default"; });
  tg.rows.forEach((r: any) => {
    targets[r.line_id] = { target: Number(r.target), garment: r.garment };
    targetSource[r.line_id] = "setup";
  });
  res.json({
    scores: sc.rows.map((r: any) => ({ lineId: r.line_id, slotId: r.slot_id, value: Number(r.value) })),
    targets,
    targetSource,
  });
});

router.put("/score", async (req, res) => {
  const { date, lineId, slotId, value } = req.body || {};
  if (!isDay(date) || !lineId || !slotId) {
    res.status(400).json({ message: "date, lineId and slotId are required" });
    return;
  }
  const cfg = await getConfig();
  const line = (cfg.lines || []).find((l: any) => l.id === lineId);
  if (!line) {
    res.status(400).json({ message: "Unknown line" });
    return;
  }
  const num = value === null || value === "" || value === undefined ? null : Number(value);
  if (num === null) {
    await pool.query("DELETE FROM robot_scores WHERE day = $1 AND line_id = $2 AND slot_id = $3", [date, lineId, slotId]);
  } else {
    if (!isFinite(num) || num < 0) {
      res.status(400).json({ message: "Value must be a number of zero or more" });
      return;
    }
    await pool.query(
      "INSERT INTO robot_scores (day, line_id, slot_id, value) VALUES ($1, $2, $3, $4) ON CONFLICT (day, line_id, slot_id) DO UPDATE SET value = EXCLUDED.value",
      [date, lineId, slotId, num],
    );
  }
  const h = hourlyFor(line, cfg);
  await pool.query(
    "INSERT INTO robot_targets (day, line_id, target, garment) VALUES ($1, $2, $3, $4) ON CONFLICT (day, line_id) DO NOTHING",
    [date, lineId, h.target, h.garment],
  );
  const t = await pool.query("SELECT target FROM robot_targets WHERE day = $1 AND line_id = $2", [date, lineId]);
  const hourly = Number(t.rows[0].target);
  const dayTarget = dailyTarget(hourly, daySlots(cfg, date, lineId));
  await pool.query(
    "INSERT INTO robot_daily (day, line_id, total, hourly, target, slots_filled) SELECT $1::text, $2::text, COALESCE(SUM(value), 0), $3::numeric, $4::numeric, COUNT(*) FROM robot_scores WHERE day = $1 AND line_id = $2 ON CONFLICT (day, line_id) DO UPDATE SET total = EXCLUDED.total, hourly = EXCLUDED.hourly, target = EXCLUDED.target, slots_filled = EXCLUDED.slots_filled",
    [date, lineId, hourly, dayTarget],
  );
  // History is kept permanently. The dashboard reads the daily record written here.
  await snapshotLine(pool, cfg, date, lineId);
  res.json({ ok: true });
});

// Daily quality numbers per line: rejects, reworks and shortage.
router.get("/quality", async (req, res) => {
  const day = req.query.date;
  if (!isDay(day)) {
    res.status(400).json({ message: "date must be YYYY-MM-DD" });
    return;
  }
  const r = await pool.query("SELECT line_id, rejects, reworks, shortage FROM robot_quality WHERE day = $1", [day]);
  res.json(r.rows.map((x: any) => ({ lineId: x.line_id, rejects: x.rejects, reworks: x.reworks, shortage: x.shortage })));
});

// (The old PUT /quality, which wrote a line's rejects, reworks and shortage and reset any field left out, was removed: nothing in the web app called it. End of shift saves the rejects and reworks through PUT /losses.)

// Totals for the quality KPIs: units made, rejects, reworks and shortage over the last N days, with the days they cover.
router.get("/quality/summary", async (req, res) => {
  const days = Math.min(365, Math.max(1, parseInt(String(req.query.days || "30"), 10) || 30));
  const from = shiftDay(saToday(), -days);
  const q = await pool.query("SELECT COALESCE(SUM(rejects), 0) AS rejects, COALESCE(SUM(reworks), 0) AS reworks, COALESCE(SUM(shortage), 0) AS shortage, COUNT(DISTINCT day) AS days FROM robot_quality WHERE day >= $1", [from]);
  // Units are counted only on the days quality was entered, so a day nobody entered does not look like a perfect day.
  const u = await pool.query("SELECT COALESCE(SUM(s.value), 0) AS units FROM robot_scores s WHERE s.day >= $1 AND EXISTS (SELECT 1 FROM robot_quality q WHERE q.day = s.day AND q.line_id = s.line_id)", [from]);
  const x: any = q.rows[0];
  res.json({ days: Number(x.days), rejects: Number(x.rejects), reworks: Number(x.reworks), shortage: Number(x.shortage), units: Number((u.rows[0] as any).units) });
});

router.get("/history", async (_req, res) => {
  // scoredMinutes: the shift minutes of the hours that have a score (from the daily record), so a day's percentage is units against hourly target x those minutes / 60
  const r = await pool.query("SELECT d.day, d.line_id, d.total, d.hourly, d.target, d.slots_filled, COALESCE(x.scored_minutes, 0) AS scored_minutes FROM robot_daily d LEFT JOIN robot_dash_daily x ON x.day = d.day AND x.line_id = d.line_id ORDER BY d.day DESC");
  res.json(
    r.rows.map((x: any) => ({
      day: x.day,
      lineId: x.line_id,
      total: Number(x.total),
      hourly: Number(x.hourly),
      target: Number(x.target),
      slotsFilled: Number(x.slots_filled),
      scoredMinutes: Number(x.scored_minutes),
    })),
  );
});

router.get("/takt", async (_req, res) => {
  const r = await pool.query("SELECT data FROM robot_takt WHERE key = 'main'");
  const doc: any = r.rows[0] ? r.rows[0].data : { garments: {} };
  res.json({ ...doc, rev: taktRev(doc) });
});

// One-off migration: links existing time-study operations to the operations library without changing
// names, seconds, garment SMV or hourly targets. Runs under the same lock as a save.
router.post("/takt/link", async (_req, res) => {
  const out = await withTaktLock(async (stored) => {
    const doc = stored && typeof stored === "object" ? stored : { garments: {} };
    const link = await linkTaktOps(pool, doc);
    return { doc: link.linked > 0 ? doc : null, out: { link, doc } };
  });
  console.log("[robot] takt library link: linked " + out.link.linked + ", added to library " + out.link.created);
  res.json({ ok: true, linked: out.link.linked, created: out.link.created, doc: { ...out.doc, rev: taktRev(out.doc) } });
});

// Saving a time study. The page sends { garments, changed, baseRev }: changed is the garment ids this person edited and
// baseRev is the revision the page loaded. With a changed list only those garments are put over the stored document, so
// someone else's garments saved in the meantime survive. An old page that sends no changed list replaces everything, as
// before. Either way the save is one locked read, merge and write, and the revision goes up by one.
router.put("/takt", async (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : { garments: {} };
  const baseRev = body.baseRev === undefined || body.baseRev === null || body.baseRev === "" ? null : Number(body.baseRev);
  const changed = Array.isArray(body.changed) ? body.changed : undefined;
  const result = await withTaktLock(async (stored) => {
    const storedRev = taktRev(stored);
    const merged: any = mergeTakt(stored, body, changed);
    // Every operation is linked to the shared operations library (matched by name, else added) before saving.
    let link = { linked: 0, created: 0 };
    try {
      link = await linkTaktOps(pool, merged);
    } catch (err) {
      console.error("[robot] takt library link", err);
    }
    // The page was working from an older revision and the stored document has moved on.
    const mergedOthers = !!changed && baseRev !== null && baseRev !== storedRev;
    // Takt study drives the garment SMV and the hourly target (line pace is set by the slowest operation).
    try {
      const cfg: any = await getConfig();
      const docs: Record<string, any[]> = merged.garments || {};
      const times = timesFromStudy(cfg.garments || [], docs);
      if (times.length) {
        await recordGarmentTimes(pool, cfg, times);
        await markBenchmarkSource(pool, merged, cfg);
      }
    } catch (err) {
      console.error("[robot] takt sync", err);
    }
    return { doc: merged, out: { merged, link, mergedOthers } };
  });
  res.json({ ok: true, rev: taktRev(result.merged), linked: result.link.linked, created: result.link.created, merged: result.mergedOthers, doc: result.merged });
});

// Fills the time study of every garment type that has none with benchmark operations and times (see benchmark.ts).
// Garments with the client's own times are left alone.
router.post("/takt/benchmark", requireAdmin, async (_req, res) => {
  const out = await applyBenchmark(pool, () => getConfig());
  console.log("[robot] benchmark time study: " + out.garments.filter((g) => g.status !== "kept").length + " garments written, " + out.libraryAdded.length + " operations added to the library");
  res.json({ ok: true, ...out });
});

// Reference data is the master list of garment types. This adds the ones the robot does not have yet (new ids) and
// copies the SMV across. Hourly targets and everything else on the robot garments are left alone.
router.post("/sync-garments", requireAdmin, async (_req, res) => {
  const refList = await getRef<any[]>(pool, "garments", []);
  const cfg: any = await getConfig();
  if (await idsUnified()) {
    // Nothing to copy: the robot reads the garment types from Settings.
    res.json({ ok: true, added: 0, updated: 0, total: (cfg.garments || []).length });
    return;
  }
  const out = syncRobotGarments(refList, cfg);
  if (out.added || out.updated) {
    await pool.query(
      "INSERT INTO robot_config (key, data) VALUES ('main', $1) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data",
      [JSON.stringify(cfg)],
    );
  }
  res.json({ ok: true, added: out.added, updated: out.updated, total: cfg.garments.length });
});

// What the hourly records say about each garment type: real efficiency and units a day, and whether the SMV looks wrong (see insights.ts).
router.get("/insights/styles", async (req, res) => {
  try {
    res.json({ styles: await styleInsights(pool, Number(req.query.days) || 60, Number(req.query.eff) || 65) });
  } catch (e: any) {
    res.status(500).json({ message: e.message });
  }
});

// The demo tools exist only in the BMA demo (DEMO_DATA in lib/features.ts). In any other app these routes do not exist.
router.use(["/demo", "/demo-orders"], (_req, res, next) => {
  if (!DEMO_DATA) {
    res.status(404).json({ message: "Not found" });
    return;
  }
  next();
});

// Demo factory for trying the robot: its own lines, plans, fifteen days of scores and a roll call. Removable (see demo.ts).
router.get("/demo", requireAdmin, async (_req, res) => {
  res.json(await demoStatus(pool));
});

router.post("/demo", requireAdmin, async (_req, res) => {
  try {
    const out = await buildDemo(pool, () => getConfig());
    console.log("[robot] demo factory loaded: " + out.lines.length + " lines, " + out.days + " days");
    res.json({ ok: true, ...out });
  } catch (e: any) {
    res.status(409).json({ message: e.message });
  }
});

router.delete("/demo", requireAdmin, async (_req, res) => {
  const ok = await removeDemo(pool, () => getConfig());
  if (!ok) {
    res.status(400).json({ message: "There is no demo data to remove" });
    return;
  }
  res.json({ ok: true });
});

// Demo orders for showing the whole path: orders at different points of their critical path, late reasons with owners and plan bars (see demoOrders.ts).
router.get("/demo-orders", requireAdmin, async (_req, res) => {
  res.json(await demoOrdersStatus(pool));
});

router.post("/demo-orders", requireAdmin, async (_req, res) => {
  try {
    const out = await buildDemoOrders(pool, () => getConfig());
    console.log("[robot] demo orders loaded: " + out.orders + " orders, " + out.plans + " plan bars");
    res.json({ ok: true, ...out });
  } catch (e: any) {
    res.status(409).json({ message: e.message });
  }
});

router.delete("/demo-orders", requireAdmin, async (_req, res) => {
  const ok = await removeDemoOrders(pool);
  if (!ok) {
    res.status(400).json({ message: "There are no demo orders to remove" });
    return;
  }
  res.json({ ok: true });
});

router.use("/planning", planningRouter(pool, () => getConfig()));
router.use("/flow", flowRouter(pool, () => getConfig()));
router.use("/ext", extRouter(pool, () => getConfig()));
// End of shift: lost time by reason, the quality check per line per day, and the reason for an hour under target (see losses.ts)
// Demo build: a database that was seeded before End of shift existed gets its demo lost time and quality on the first read.
router.use("/losses", async (req, _res, next) => {
  if (DEMO_MODE && req.method === "GET") await seedDemoLosses(pool).catch((e: any) => console.error("[robot] demo losses:", e.message));
  next();
});
router.use("/losses", lossesRouter(pool));
router.use("/downtime", downtimeRouter(pool, () => getConfig()));
router.use("/line-changes", lineChangesRouter(pool, () => getConfig()));
// Bundles: cut orders split into numbered bundles, ticket scans on and off the line (BMA demo, see bundles.ts)
router.use("/bundles", bundlesRouter(pool));

router.use((err: any, _req: any, res: any, _next: any) => {
  console.error("[robot]", err);
  res.status(500).json({ message: err && err.message ? err.message : "Server error" });
});

export default router;
