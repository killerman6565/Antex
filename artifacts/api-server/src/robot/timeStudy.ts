import type { Pool } from "pg";
import { getRef, setRef, syncRefSmv } from "../ref/store";
import { idsUnified } from "../ref/readthrough";
import { withTx } from "../lib/pg";
import { taktRev } from "./taktMerge";

// Every write to the one time study document (key main) goes through here, so two saves queue instead of overwriting each
// other. The row is made if missing, locked, handed to fn as it stands, and written back with the revision one higher when
// fn returns a document. fn may return null to leave the row as it is.
export async function withTaktLock<T>(fn: (stored: any) => Promise<{ doc: any | null; out: T }>): Promise<T> {
  return withTx(async (q) => {
    await q("INSERT INTO robot_takt (key, data) VALUES ('main', '{\"garments\":{}}'::jsonb) ON CONFLICT (key) DO NOTHING");
    const rows = await q("SELECT data FROM robot_takt WHERE key = 'main' FOR UPDATE");
    const stored = rows[0] ? rows[0].data : { garments: {} };
    const res = await fn(stored);
    if (res.doc) {
      res.doc.rev = taktRev(stored) + 1;
      await q("UPDATE robot_takt SET data = $1::jsonb WHERE key = 'main'", [JSON.stringify(res.doc)]);
    }
    return res.out;
  });
}

// The time study is the source of a garment type's SMV. Where that lands depends on whether the robot still keeps its
// own garment list (before the one-off unification) or reads the garment types straight from Settings (after it).

export type GarmentTimes = { id: string; name: string; smv: string; target: string };

const lc = (v: unknown) => String(v === undefined || v === null ? "" : v).trim().toLowerCase();

// SMV is the total of the operation times; the hourly target follows the slowest operation (a single operator's pace).
export function timesFromStudy(garments: any[], docs: Record<string, any[]>): GarmentTimes[] {
  const out: GarmentTimes[] = [];
  (garments || []).forEach((g: any) => {
    const secs = (docs[g.id] || [])
      .map((o: any) => parseFloat(o && o.seconds))
      .filter((x: number) => isFinite(x) && x > 0);
    if (!secs.length) return;
    const total = secs.reduce((p: number, q: number) => p + q, 0);
    out.push({ id: g.id, name: g.name, smv: String(Math.round((total / 60) * 100) / 100), target: String(Math.floor(3600 / Math.max(...secs))) });
  });
  return out;
}

export async function recordGarmentTimes(pool: Pool, cfg: any, times: GarmentTimes[]): Promise<void> {
  if (!times.length) return;
  if (await idsUnified()) {
    // Settings holds the garment types. The time study sets the SMV; the hourly target is only filled in when blank, so a
    // number typed in Settings is never overwritten by a study.
    const list = await getRef<any[]>(pool, "garments", []);
    const stamp = new Date().toISOString();
    let changed = false;
    times.forEach((t) => {
      const hit = list.find((x) => String(x.id) === t.id) || list.find((x) => lc(x.name) === lc(t.name));
      if (!hit) return;
      hit.smv = t.smv;
      hit.smvSource = "time study";
      hit.smvUpdated = stamp;
      if (!String(hit.hourlyTarget || "").trim()) hit.hourlyTarget = t.target;
      changed = true;
    });
    if (changed) await setRef(pool, "garments", list);
    return;
  }
  // Before unifying: the robot's own copy gets the SMV and target, and Settings gets the SMV.
  (cfg.garments || []).forEach((g: any) => {
    const t = times.find((x) => x.id === g.id);
    if (!t) return;
    g.smv = t.smv;
    g.target = t.target;
    g.fromTakt = true;
  });
  await pool.query("INSERT INTO robot_config (key, data) VALUES ('main', $1) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data", [JSON.stringify(cfg)]);
  await syncRefSmv(pool, cfg.garments || []);
}
