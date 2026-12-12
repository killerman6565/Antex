import type { Pool } from "pg";
import { newId } from "./store";

// Only used until the one-off unification of ids has been run (see unify.ts). Until then the Production Robot still keeps
// its own copy of the garment types and lines, so saving them in Settings copies the fields across, matching by name or by
// the saved link. After unifying, the robot reads them from Settings and this file does nothing.
// Order Management, Costing and the MMS never get a copy: they read the lists from Settings when they load.

const lc = (v: unknown) => String(v === undefined || v === null ? "" : v).trim().toLowerCase();
const num = (v: unknown) => {
  const n = parseFloat(String(v === undefined || v === null ? "" : v));
  return isFinite(n) ? n : NaN;
};

async function robotConfig(pool: Pool): Promise<any | null> {
  try {
    const r = await pool.query("SELECT data FROM robot_config WHERE key = 'main'");
    return r.rows[0] ? r.rows[0].data : null;
  } catch (_e) {
    return null;
  }
}

async function saveRobotConfig(pool: Pool, cfg: any): Promise<void> {
  await pool.query("INSERT INTO robot_config (key, data) VALUES ('main', $1) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data", [JSON.stringify(cfg)]);
}

export type PushResult = { robot: number; costing: number; om: number; notes: string[] };

export async function pushGarments(pool: Pool, list: any[]): Promise<PushResult> {
  const out: PushResult = { robot: 0, costing: 0, om: 0, notes: [] };
  const garments = (list || []).filter((g) => g && lc(g.name));
  try {
    const cfg = await robotConfig(pool);
    if (!cfg) return out;
    cfg.garments = Array.isArray(cfg.garments) ? cfg.garments : [];
    let changed = false;
    garments.forEach((g) => {
      const target = String(g.hourlyTarget === undefined || g.hourlyTarget === null ? "" : g.hourlyTarget).trim();
      const smv = num(g.smv);
      const hit = cfg.garments.find((x: any) => lc(x.name) === lc(g.name));
      if (!hit) {
        cfg.garments.push({ id: newId(), name: String(g.name).trim(), target, ...(smv > 0 ? { smv: String(smv) } : {}) });
        out.robot++;
        changed = true;
        return;
      }
      let touched = false;
      if (target !== "" && String(hit.target || "") !== target) {
        hit.target = target;
        touched = true;
      }
      if (smv > 0 && String(hit.smv || "") !== String(smv)) {
        hit.smv = String(smv);
        touched = true;
      }
      if (touched) {
        out.robot++;
        changed = true;
      }
    });
    if (changed) await saveRobotConfig(pool, cfg);
  } catch (e: any) {
    out.notes.push("Production Robot: " + e.message);
  }
  return out;
}

// Lines: copies the name and the robot target to the linked Production Robot line. A line with no link yet is created
// in the robot unless it belongs to Order Management only. Returns the list with any new links filled in.
export async function pushLines(pool: Pool, list: any[], garments: any[]): Promise<{ lines: any[]; result: PushResult }> {
  const result: PushResult = { robot: 0, costing: 0, om: 0, notes: [] };
  const lines = (list || []).map((l) => ({ ...l }));
  const refGarment = (id: string) => (garments || []).find((g) => g && g.id === id);
  try {
    const cfg = await robotConfig(pool);
    if (!cfg) return { lines, result };
    cfg.lines = Array.isArray(cfg.lines) ? cfg.lines : [];
    cfg.garments = Array.isArray(cfg.garments) ? cfg.garments : [];
    let changed = false;
    lines.forEach((l) => {
      if (!lc(l.name)) return;
      const rg = l.robotGarmentId ? refGarment(String(l.robotGarmentId)) : null;
      const robotGarment = rg ? cfg.garments.find((x: any) => lc(x.name) === lc(rg.name)) : null;
      const garmentId = robotGarment ? robotGarment.id : "";
      const target = String(l.robotTarget === undefined || l.robotTarget === null ? "" : l.robotTarget).trim();
      let hit = l.robotLineId ? cfg.lines.find((x: any) => x.id === l.robotLineId) : null;
      if (!hit && !l.robotLineId) {
        const same = cfg.lines.find((x: any) => lc(x.name) === lc(l.name));
        if (same) {
          l.robotLineId = same.id;
          hit = same;
        } else {
          if (lc(l.omLineName)) return; // Order Management only: leave the robot alone
          hit = { id: newId(), name: String(l.name).trim(), garmentId, target };
          cfg.lines.push(hit);
          l.robotLineId = hit.id;
          result.robot++;
          changed = true;
          return;
        }
      }
      if (!hit) return;
      let touched = false;
      if (String(hit.name) !== String(l.name).trim()) {
        hit.name = String(l.name).trim();
        touched = true;
      }
      if (l.robotGarmentId !== undefined || l.robotTarget !== undefined) {
        if (String(hit.garmentId || "") !== garmentId) {
          hit.garmentId = garmentId;
          touched = true;
        }
        if (String(hit.target || "") !== target) {
          hit.target = target;
          touched = true;
        }
      }
      if (touched) {
        result.robot++;
        changed = true;
      }
    });
    if (changed) await saveRobotConfig(pool, cfg);
  } catch (e: any) {
    result.notes.push("Production Robot: " + e.message);
  }
  return { lines, result };
}
