import type { Pool } from "pg";
import { getRef, setRef } from "../ref/store";
import { initLosses } from "./losses";

// Demo only (this file is part of the BMA demo layer, not of the shared app): lost time, quality and the reason for short hours, for the
// demo lines' existing days, so the End of shift page and the dashboard's OEE section have something to show. Runs once per demo (a flag on
// the demo manifest). Lost time explains part of the gap between available and earned minutes, never all of it, so performance stays
// below 100%. Style changeover is the largest loss on purpose.

const DEFAULT_DEFECT_TYPES = ["Broken stitch", "Open seam", "Measurement out of tolerance", "Puckering", "Shading", "Stains or soiling"];
const DEFAULT_REASONS = ["Machine breakdown", "Waiting for work", "Style changeover", "Power cut", "Quality rework", "Other"];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100000) / 100000; // 0 .. 1
}

// Typical [reject %, rework %] for the demo lines, in line order: some lines clearly better than others.
const QUALITY_LEVELS: [number, number][] = [[1.2, 4.2], [1.8, 5.5], [3.2, 8.6], [2.4, 7.0], [1.0, 3.8], [2.0, 6.0]];
const DEFECT_WEIGHTS = [30, 22, 16, 13, 11, 8];

export async function seedDemoLosses(pool: Pool): Promise<number> {
  const m = await getRef<any>(pool, "robotDemo", null);
  if (!m || m.lossesSeeded) return 0;
  const lineIds: string[] = m.lineIds || [];
  if (!lineIds.length) return 0;
  await initLosses(pool);
  const cfg = await pool.query("SELECT data FROM robot_config WHERE key = 'main'");
  const stored = cfg.rows[0] ? cfg.rows[0].data : {};
  const defectTypes: string[] = Array.isArray(stored.defectTypes) && stored.defectTypes.length ? stored.defectTypes : DEFAULT_DEFECT_TYPES;
  const reasonNames: string[] = Array.isArray(stored.lostReasons) && stored.lostReasons.length ? stored.lostReasons.map((r: any) => String(r.reason)) : DEFAULT_REASONS;
  const greenFrom = Number(stored.greenFrom) || 75;

  const d = await pool.query(
    "SELECT day, line_id, total, hourly_target, operators, minutes_worked, smv FROM robot_dash_daily WHERE line_id = ANY($1::text[]) AND operators > 0 AND smv > 0 AND minutes_worked > 0 ORDER BY day",
    [lineIds],
  );
  const days = Array.from(new Set(d.rows.map((x: any) => String(x.day)))).sort();
  const powerCutDay = days.length > 4 ? days[3] : "";
  let count = 0;
  for (const x of d.rows) {
    const day = String(x.day);
    const lineId = String(x.line_id);
    const li = Math.max(0, lineIds.indexOf(lineId));
    const key = day + "|" + lineId;
    const operators = Number(x.operators);
    const available = operators * Number(x.minutes_worked);
    const earned = Number(x.total) * Number(x.smv);
    const gap = Math.max(0, available - earned);

    // Operator minutes by reason
    const lost: Record<string, number> = {};
    if (hash(key + "co") < 0.45) lost["Style changeover"] = Math.round(operators * (25 + hash(key + "co2") * 20));
    lost["Machine breakdown"] = Math.round(gap * 0.03 * (0.5 + hash(key + "mb")));
    if (hash(key + "ww") > 0.35) lost["Waiting for work"] = Math.round(gap * 0.025 * (0.3 + hash(key + "ww2")));
    if (hash(key + "qr") > 0.5) lost["Quality rework"] = Math.round(gap * 0.03 * (0.5 + hash(key + "qr2")));
    if (day === powerCutDay) lost["Power cut"] = operators * 30;
    // Never explain more than 60% of the gap with logged lost time
    const total = Object.values(lost).reduce((a, b) => a + b, 0);
    const cap = gap * 0.6;
    if (total > cap && total > 0) for (const k of Object.keys(lost)) lost[k] = Math.round((lost[k] * cap) / total);
    for (const k of Object.keys(lost)) if (!lost[k]) delete lost[k];
    // What was typed: minutes and how many operators were affected (a changeover or power cut hits the whole line)
    const detail: Record<string, { minutes: number; operators: number }> = {};
    for (const [k, v] of Object.entries(lost)) {
      const whole = k === "Style changeover" || k === "Power cut";
      const ops = whole ? operators : Math.max(1, Math.min(operators, Math.round(operators * (0.15 + hash(key + k + "o") * 0.25))));
      detail[k] = { minutes: Math.max(1, Math.round(v / ops)), operators: ops };
      lost[k] = detail[k].minutes * ops;
    }

    const checked = Math.round(Number(x.total));
    let quality: any = null;
    if (checked > 0) {
      const [rej, rwk] = QUALITY_LEVELS[li % QUALITY_LEVELS.length];
      const rejected = Math.round((checked * Math.max(0.2, rej + (hash(key + "rj") - 0.5) * 1.2)) / 100);
      const reworked = Math.round((checked * Math.max(1, rwk + (hash(key + "rw") - 0.5) * 2.5)) / 100);
      const defective = rejected + reworked;
      const w = defectTypes.map((_, k) => Math.max(1, (DEFECT_WEIGHTS[k] ?? 6) * (0.6 + hash(key + "d" + k) * 0.8)));
      const wSum = w.reduce((a, b) => a + b, 0);
      const defects: Record<string, number> = {};
      let left = defective;
      for (let k = 0; k < defectTypes.length; k++) {
        const n = k === defectTypes.length - 1 ? left : Math.min(left, Math.round((defective * w[k]) / wSum));
        if (n > 0) defects[defectTypes[k]] = n;
        left -= n;
      }
      quality = { checked, rejected, reworked, defects };
    }
    const ins = await pool.query(
      "INSERT INTO robot_losses (day, line_id, lost, detail, quality, notes, updated) VALUES ($1,$2,$3,$4,$5,'Demo data',$6) ON CONFLICT (day, line_id) DO NOTHING",
      [day, lineId, JSON.stringify(lost), JSON.stringify(detail), quality ? JSON.stringify(quality) : null, new Date().toISOString()],
    );
    count += ins.rowCount || 0;

    // A reason for each hour that came in below the green line, drawn from what was lost that day (or a breakdown if nothing was logged)
    const target = Number(x.hourly_target) || 0;
    if (target > 0) {
      const scores = await pool.query("SELECT slot_id, value FROM robot_scores WHERE day = $1 AND line_id = $2 ORDER BY slot_id", [day, lineId]);
      const pool_ = Object.keys(lost).length ? Object.keys(lost) : [reasonNames[0]];
      for (const s of scores.rows) {
        if ((Number(s.value) / target) * 100 >= greenFrom) continue;
        if (hash(key + String(s.slot_id) + "skip") < 0.2) continue; // some short hours are left without a reason, as in real life
        const reason = pool_[Math.floor(hash(key + String(s.slot_id) + "r") * pool_.length)];
        await pool.query("INSERT INTO robot_hour_reasons (day, line_id, slot_id, reason) VALUES ($1,$2,$3,$4) ON CONFLICT (day, line_id, slot_id) DO NOTHING", [day, lineId, String(s.slot_id), reason]);
      }
    }
  }
  await setRef(pool, "robotDemo", { ...m, lossesSeeded: true });
  if (count) console.log(`[robot] demo: added lost time and quality for ${count} line days`);
  return count;
}
