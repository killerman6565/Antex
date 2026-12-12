import { Router, type IRouter } from "express";
import { timingSafeEqual } from "node:crypto";
import { init, pool, getConfig, hourlyFor, isDay, minutesRows } from "./index";

// Read-only feed for the factory TV. Open only with the secret in ROBOT_TV_KEY.
const router: IRouter = Router();

function keyOk(k: unknown): boolean {
  const secret = process.env.ROBOT_TV_KEY || "";
  if (secret.length < 16 || typeof k !== "string") return false;
  const a = Buffer.from(k);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

router.use(async (req, res, next) => {
  if (!keyOk(req.query.key)) {
    res.status(404).json({ message: "Not found" });
    return;
  }
  try {
    await init();
    next();
  } catch (e: any) {
    res.status(503).json({ message: "Unavailable: " + e.message });
  }
});

router.get("/config", async (_req, res) => {
  res.json(await getConfig());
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
  tg.rows.forEach((r: any) => {
    targets[r.line_id] = { target: Number(r.target), garment: r.garment };
  });
  res.json({
    scores: sc.rows.map((r: any) => ({ lineId: r.line_id, slotId: r.slot_id, value: Number(r.value) })),
    targets,
  });
});

// Open calls by line for the strip on the TV: the kind of call and how long it has been open. No names.
router.get("/calls", async (_req, res) => {
  try {
    const rows = await pool.query("SELECT c.line_id, t.label, floor(extract(epoch from (now() - c.raised_at)) / 60)::int AS age, (c.status = 'raised') AS waiting FROM calls c JOIN call_types t ON t.key = c.type WHERE c.status <> 'done' AND c.line_id <> '' ORDER BY c.raised_at");
    res.json({ calls: rows.rows.map((r: any) => ({ lineId: r.line_id, label: r.label, ageMinutes: r.age, waiting: r.waiting })) });
  } catch { res.json({ calls: [] }); }
});

// The minutes behind each line's efficiency for a day (read-only, numbers only), so the TV can show the standard-minute percentage.
router.get("/minutes", async (req, res) => {
  const day = req.query.date;
  if (!isDay(day)) {
    res.status(400).json({ message: "date must be YYYY-MM-DD" });
    return;
  }
  res.json({ rows: await minutesRows(day) });
});

export default router;
