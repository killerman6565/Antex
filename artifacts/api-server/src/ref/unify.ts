import type { Pool, PoolClient } from "pg";
import { createHash } from "node:crypto";
import { bumpRefVersion, forgetRefMemo, getRef } from "./store";

// One-off unification of ids. Settings (ref_data) is the one list of garment types and production lines. The Production
// Robot used to keep its own garment and line lists with its own ids, and every score, plan, balance and time study is
// keyed to those ids. So the reference list ADOPTS the robot's ids (the robot's history is never touched), and the
// robot's own copy is retired: from then on it reads the lists from Settings.
//
// It only changes ids and fills blanks. Nothing is deleted. Everything it changes is saved first (ref_data key
// "unifyBackup") and can be put back with restoreUnify.

const lc = (v: unknown) => String(v === undefined || v === null ? "" : v).trim().toLowerCase();
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

type Change = { day: string; line_id: string; from: string; to: string };

export type UnifyPlan = {
  blocked: string;
  warnings: string[];
  summary: {
    garmentsMatched: number;
    garmentIdsChanged: number;
    garmentsAddedFromRobot: number;
    linesMatched: number;
    lineIdsChanged: number;
    linesAddedFromRobot: number;
    valuesFilled: number;
    runsToUpdate: number;
    balancesToUpdate: number;
  };
  // internal, used to apply
  original: { garments: any[]; lines: any[]; operators: any[]; robotConfig: any | null };
  next: { garments: any[]; lines: any[]; operators: any[] };
  garmentMap: Record<string, string>;
  lineMap: Record<string, string>;
  runs: Change[];
  balances: Change[];
};

async function rows(pool: Pool, sql: string): Promise<any[]> {
  try {
    return (await pool.query(sql)).rows;
  } catch (_e) {
    return []; // the table does not exist yet
  }
}

export async function isUnified(pool: Pool): Promise<boolean> {
  return (await getRef<any>(pool, "idsUnified", null)) !== null;
}

export async function hasUnifyBackup(pool: Pool): Promise<boolean> {
  return (await getRef<any>(pool, "unifyBackup", null)) !== null;
}

export async function buildPlan(pool: Pool): Promise<UnifyPlan> {
  const garments = clone(await getRef<any[]>(pool, "garments", []));
  const lines = clone(await getRef<any[]>(pool, "lines", []));
  const operators = clone(await getRef<any[]>(pool, "operators", []));
  const cfgRows = await rows(pool, "SELECT data FROM robot_config WHERE key = 'main'");
  const cfg: any = cfgRows[0] ? cfgRows[0].data : { garments: [], lines: [] };
  const original = { garments: clone(garments), lines: clone(lines), operators: clone(operators), robotConfig: cfgRows[0] ? clone(cfg) : null };
  const rg: any[] = Array.isArray(cfg.garments) ? cfg.garments : [];
  const rl: any[] = Array.isArray(cfg.lines) ? cfg.lines : [];
  const warnings: string[] = [];
  const summary = { garmentsMatched: 0, garmentIdsChanged: 0, garmentsAddedFromRobot: 0, linesMatched: 0, lineIdsChanged: 0, linesAddedFromRobot: 0, valuesFilled: 0, runsToUpdate: 0, balancesToUpdate: 0 };

  // Prices set in Costing before Settings held them.
  const costing = await rows(pool, "SELECT data FROM costing_settings WHERE key = 'factory'");
  const costingGarments: any[] = costing[0] && costing[0].data && Array.isArray(costing[0].data.garments) ? costing[0].data.garments : [];

  // ---- Garment types ----
  const garmentMap: Record<string, string> = {};
  const claimed = new Set<string>();
  garments.forEach((g) => {
    const hit = rg.find((x) => lc(x.name) === lc(g.name) && lc(x.name) !== "" && !claimed.has(String(x.id)));
    const cg = costingGarments.find((x) => lc(x.name) === lc(g.name));
    if (cg && !String(g.price || "").trim() && String(cg.price || "").trim()) {
      g.price = String(cg.price);
      summary.valuesFilled++;
    }
    if (!hit) return;
    claimed.add(String(hit.id));
    summary.garmentsMatched++;
    if (!String(g.hourlyTarget || "").trim() && String(hit.target || "").trim()) {
      g.hourlyTarget = String(hit.target);
      summary.valuesFilled++;
    }
    if (!(parseFloat(g.smv) > 0) && parseFloat(hit.smv) > 0) {
      g.smv = String(hit.smv);
      g.smvSource = "time study";
      summary.valuesFilled++;
    }
    if (String(hit.id) !== String(g.id)) {
      garmentMap[String(g.id)] = String(hit.id);
      g.id = String(hit.id);
      summary.garmentIdsChanged++;
    }
  });
  rg.forEach((x) => {
    if (claimed.has(String(x.id)) || !lc(x.name)) return;
    garments.push({ id: String(x.id), name: String(x.name).trim(), category: "", smv: x.smv ? String(x.smv) : "", smvSource: x.fromTakt ? "time study" : "manual", smvUpdated: "", hourlyTarget: x.target ? String(x.target) : "", price: "" });
    summary.garmentsAddedFromRobot++;
  });

  // ---- Production lines ----
  const lineMap: Record<string, string> = {};
  const claimedL = new Set<string>();
  lines.forEach((l) => {
    if (l.robotGarmentId && garmentMap[String(l.robotGarmentId)]) l.robotGarmentId = garmentMap[String(l.robotGarmentId)];
    let hit = l.robotLineId ? rl.find((x) => String(x.id) === String(l.robotLineId) && !claimedL.has(String(x.id))) : undefined;
    if (!hit && !l.robotLineId) hit = rl.find((x) => lc(x.name) === lc(l.name) && lc(x.name) !== "" && !claimedL.has(String(x.id)));
    if (hit) {
      claimedL.add(String(hit.id));
      summary.linesMatched++;
      if (String(hit.id) !== String(l.id)) {
        lineMap[String(l.id)] = String(hit.id);
        l.id = String(hit.id);
        summary.lineIdsChanged++;
      }
      l.robotLineId = String(hit.id);
      if (l.active === false) warnings.push('"' + l.name + '" is inactive in Settings, so it will not show on the Production Robot. Its history stays under the same id.');
      if (!String(l.robotGarmentId || "").trim() && hit.garmentId && garments.some((g) => String(g.id) === String(hit.garmentId))) {
        l.robotGarmentId = String(hit.garmentId);
        summary.valuesFilled++;
      }
      if (l.robotTarget === undefined || l.robotTarget === null || String(l.robotTarget) === "") {
        if (String(hit.target || "").trim()) {
          l.robotTarget = String(hit.target);
          summary.valuesFilled++;
        }
      }
    } else if (l.robotLineId) {
      warnings.push('"' + l.name + '" was linked to a robot line that no longer exists. It stays a robot line, with no earlier history.');
      l.robotLineId = String(l.id);
    } else if (!String(l.omLineName || "").trim()) {
      l.robotLineId = String(l.id); // a sewing line unless it is an Order Management line only
    }
  });
  rl.forEach((x) => {
    if (claimedL.has(String(x.id)) || !lc(x.name)) return;
    lines.push({
      id: String(x.id),
      name: String(x.name).trim(),
      operators: "",
      minutesPerDay: "540",
      efficiency: "80",
      active: true,
      robotLineId: String(x.id),
      ...(x.garmentId && garments.some((g) => String(g.id) === String(x.garmentId)) ? { robotGarmentId: String(x.garmentId) } : {}),
      robotTarget: x.target ? String(x.target) : "",
    });
    summary.linesAddedFromRobot++;
  });
  operators.forEach((o) => {
    if (o && o.homeLineId && lineMap[String(o.homeLineId)]) o.homeLineId = lineMap[String(o.homeLineId)];
  });

  // The ids must be unique, or the lists cannot be told apart.
  let blocked = "";
  const dup = (list: any[], what: string) => {
    const seen = new Set<string>();
    for (const x of list) {
      const id = String(x.id);
      if (seen.has(id)) return "Two " + what + " would share the id " + id + ". Nothing was changed.";
      seen.add(id);
    }
    return "";
  };
  blocked = dup(garments, "garment types") || dup(lines, "lines");

  // Records of days already run that name the garment by its Settings id.
  const runs: Change[] = [];
  (await rows(pool, "SELECT day, line_id, garment_id FROM robot_run WHERE garment_id <> ''")).forEach((r) => {
    const to = garmentMap[String(r.garment_id)];
    if (to) runs.push({ day: r.day, line_id: r.line_id, from: String(r.garment_id), to });
  });
  const balances: Change[] = [];
  (await rows(pool, "SELECT day, line_id, data->'garment'->>'id' AS gid FROM robot_balance WHERE data->'garment'->>'id' IS NOT NULL")).forEach((r) => {
    const to = garmentMap[String(r.gid)];
    if (to) balances.push({ day: r.day, line_id: r.line_id, from: String(r.gid), to });
  });
  summary.runsToUpdate = runs.length;
  summary.balancesToUpdate = balances.length;

  return { blocked, warnings, summary, original, next: { garments, lines, operators }, garmentMap, lineMap, runs, balances };
}

// A fingerprint of the three lists that unify rewrites. Keys are sorted first because Postgres stores JSON with its own key order.
function canonical(v: unknown): string {
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return "{" + Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => JSON.stringify(k) + ":" + canonical(o[k])).join(",") + "}";
  }
  return JSON.stringify(v === undefined ? null : v);
}
export function listsHash(garments: unknown, lines: unknown, operators: unknown): string {
  return createHash("sha1").update(canonical({ garments, lines, operators })).digest("hex");
}

// Tables that hold a line id or a garment type id which unify does not repoint. If any row carries an id that would change,
// the unify is refused, because those rows would be left pointing at an id that no longer exists in Settings.
const LINE_TABLES: [string, string][] = [["machines", "line_id"], ["breakdowns", "line_id"], ["calls", "line_id"], ["incidents", "line_id"], ["flow_limits", "line_id"], ["line_changes", "line_id"]];
const GARMENT_TABLES: [string, string][] = [["styles", "garment_type_id"]];

async function stillUsing(pool: Pool, ids: string[], tables: [string, string][]): Promise<string[]> {
  const found: string[] = [];
  if (!ids.length) return found;
  for (const [t, col] of tables) {
    try {
      const r = await pool.query("SELECT count(*)::int AS n FROM " + t + " WHERE " + col + " = ANY($1::text[])", [ids]);
      if (Number(r.rows[0].n) > 0) found.push(t + " (" + r.rows[0].n + ")");
    } catch (_e) {
      /* the table does not exist yet, so nothing there to leave behind */
    }
  }
  return found;
}

async function put(c: PoolClient, key: string, data: unknown): Promise<void> {
  await c.query("INSERT INTO ref_data (key, data) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data", [key, JSON.stringify(data)]);
  await bumpRefVersion(c, key);
}

export async function applyUnify(pool: Pool): Promise<UnifyPlan> {
  const plan = await buildPlan(pool);
  if (plan.blocked) throw new Error(plan.blocked);
  const left = [...(await stillUsing(pool, Object.keys(plan.lineMap), LINE_TABLES)), ...(await stillUsing(pool, Object.keys(plan.garmentMap), GARMENT_TABLES))];
  if (left.length) throw new Error("These records still use ids that unify would change, so they would be left pointing at nothing: " + left.join(", ") + ". Unify only repoints the Production Robot scores and balances.");
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await put(c, "unifyBackup", { at: new Date().toISOString(), ...plan.original, garmentMap: plan.garmentMap, lineMap: plan.lineMap, runs: plan.runs, balances: plan.balances });
    await put(c, "garments", plan.next.garments);
    await put(c, "lines", plan.next.lines);
    await put(c, "operators", plan.next.operators);
    for (const r of plan.runs) await c.query("UPDATE robot_run SET garment_id = $3 WHERE day = $1 AND line_id = $2", [r.day, r.line_id, r.to]);
    for (const b of plan.balances) await c.query("UPDATE robot_balance SET data = jsonb_set(data, '{garment,id}', to_jsonb($3::text)) WHERE day = $1 AND line_id = $2", [b.day, b.line_id, b.to]);
    await put(c, "idsUnified", { at: new Date().toISOString(), version: 1, hash: listsHash(plan.next.garments, plan.next.lines, plan.next.operators) });
    await c.query("COMMIT");
    forgetRefMemo();
  } catch (e) {
    await c.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
  return plan;
}

// Puts Settings' garment types, lines and operators, and the robot's own garment and line lists, back as they were. Every
// run and balance record that names a garment by its adopted id is pointed back at the old id, including records written
// since. The robot's slots, colour bands and holidays are kept as they are now.
export async function restoreUnify(pool: Pool): Promise<boolean> {
  const saved = await getRef<any>(pool, "unifyBackup", null);
  if (!saved) return false;
  // Restoring writes the saved lists back whole, so anything edited in Settings since the unify would be lost: refuse once the lists differ from what unify wrote.
  const marker = await getRef<any>(pool, "idsUnified", null);
  if (marker && marker.hash) {
    const now = listsHash(await getRef<any[]>(pool, "garments", []), await getRef<any[]>(pool, "lines", []), await getRef<any[]>(pool, "operators", []));
    if (now !== marker.hash) throw new Error("Garment types, lines or operators have been edited since the unify, so putting the old lists back would lose those edits. Nothing was changed.");
  }
  if ((await getRef<any>(pool, "robotDemo", null)) !== null) throw new Error("Remove the demo data first (Settings, Production Robot), then undo.");
  const back: Record<string, string> = {};
  Object.keys(saved.garmentMap || {}).forEach((old) => (back[String(saved.garmentMap[old])] = old));
  const c = await pool.connect();
  const exists = async (t: string) => (await c.query("SELECT to_regclass($1) AS r", [t])).rows[0].r !== null;
  try {
    await c.query("BEGIN");
    await put(c, "garments", saved.garments || []);
    await put(c, "lines", saved.lines || []);
    await put(c, "operators", saved.operators || []);
    if (saved.robotConfig) {
      const cur = (await c.query("SELECT data FROM robot_config WHERE key = 'main'")).rows[0];
      const next = cur ? { ...cur.data, garments: saved.robotConfig.garments || [], lines: saved.robotConfig.lines || [] } : saved.robotConfig;
      await c.query("INSERT INTO robot_config (key, data) VALUES ('main', $1) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data", [JSON.stringify(next)]);
    }
    const newIds = Object.keys(back);
    if (newIds.length && (await exists("robot_run"))) {
      const rs = await c.query("SELECT day, line_id, garment_id FROM robot_run WHERE garment_id = ANY($1::text[])", [newIds]);
      for (const r of rs.rows) await c.query("UPDATE robot_run SET garment_id = $3 WHERE day = $1 AND line_id = $2", [r.day, r.line_id, back[String(r.garment_id)]]);
    }
    if (newIds.length && (await exists("robot_balance"))) {
      const bs = await c.query("SELECT day, line_id, data->'garment'->>'id' AS gid FROM robot_balance WHERE data->'garment'->>'id' = ANY($1::text[])", [newIds]);
      for (const b of bs.rows) await c.query("UPDATE robot_balance SET data = jsonb_set(data, '{garment,id}', to_jsonb($3::text)) WHERE day = $1 AND line_id = $2", [b.day, b.line_id, back[String(b.gid)]]);
    }
    await c.query("DELETE FROM ref_data WHERE key IN ('idsUnified', 'unifyBackup')");
    await c.query("COMMIT");
    forgetRefMemo();
  } catch (e) {
    await c.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
  return true;
}