import { query } from "../lib/pg";
import { absenceReasonList, replaceReasons, importLegacyReasons } from "../lib/reasons";
import { Router, type IRouter } from "express";
import { getPool } from "../lib/pg";
import type { Pool } from "pg";
import { requireAdmin } from "../lib/authorization";
import { pushGarments, pushLines } from "./push";
import { applyDemoSkills, hasSkillsBackup, restoreSkills } from "./demoSkills";
import { applyUnify, buildPlan, hasUnifyBackup, isUnified, restoreUnify } from "./unify";
import { adoptMmsGarments, customersForMms, reconcileOm } from "./readthrough";
import { factoryStatus, runFactoryLoad } from "./factoryLoad";
import { DEMO_DATA, FACTORY_LOAD } from "../lib/features";
import { DEMO_MODE } from "../lib/demo";
import { seedDemoBirthdays } from "./demoBirthdays";
import { anniversaryPeople, birthdaySummary, peopleWithBirthdays } from "./birthdays";
import { settingsDb } from "../lib/stores/index.js";
import {
  ensureRef,
  getRef,
  getRefSeeded,
  getSkillSpeeds,
  getSkills,
  seedAbsenceReasons,
  seedMachineTypes,
  setRef,
  updateRef,
  getRefVersion,
  RefConflictError,
  VERSIONS_KEY,
} from "./store";
import { baseVersionOf, versionsOf } from "./version";

const router: IRouter = Router();
const pool = getPool();

// List keys hold arrays. skills and skillSpeeds hold objects.
const LIST_KEYS = ["customers", "garments", "lines", "machineTypes", "operations", "operators", "absenceReasons", "machineRegister", "birthdays"];
const OBJECT_KEYS = ["skills", "skillSpeeds"];


let lastAdopt = 0;
router.get("/", async (_req, res) => {
  try {
    // Adopting the fabric stores' garment types is a check that almost never finds anything to do: once a minute is enough.
    if (Date.now() - lastAdopt > 60_000) { lastAdopt = Date.now(); await adoptMmsGarments().catch((e: any) => console.error("[ref] could not adopt the MMS garment types:", e.message)); }
    // One query for all the lists (it used to be one query per list), then the lists that start from a built-in default are made only when they are missing.
    await ensureRef(pool);
    const all = new Map<string, any>((await pool.query("SELECT key, data FROM ref_data")).rows.map((r) => [String(r.key), r.data]));
    const get = <T,>(key: string, fallback: T): T => (all.has(key) ? (all.get(key) as T) : fallback);
    const seeded = async <T,>(key: string, seed: () => T): Promise<T> => (all.has(key) ? (all.get(key) as T) : getRefSeeded(pool, key, seed()));
    const [machineTypes, skills, skillSpeeds, absenceReasons] = await Promise.all([seeded("machineTypes", seedMachineTypes), getSkills(pool), getSkillSpeeds(pool), seeded("absenceReasons", seedAbsenceReasons)]);
    res.json({
      customers: get<any[]>("customers", []),
      garments: get<any[]>("garments", []),
      lines: await linesWithTimetable(get<any[]>("lines", [])),
      machineTypes: machineTypes,
      operations: get<any[]>("operations", []),
      operators: get<any[]>("operators", []),
      skills: skills,
      skillSpeeds: skillSpeeds,
      absenceReasons: (await absenceReasonList()) || absenceReasons,
      machineRegister: await registerFromAssets(get<any[]>("machineRegister", [])),
      birthdays: get<any[]>("birthdays", []),
      // The version of each list, for a screen to send back as baseVersion when it saves (see store.ts).
      versions: versionsOf(all.get(VERSIONS_KEY), [...LIST_KEYS, ...OBJECT_KEYS]),
    });
  } catch (e: any) {
    res.status(503).json({ message: "Reference data unavailable: " + e.message });
  }
});

// Who has a birthday today and in the next seven days, for the callout at the top right. Names and day and month only, so
// it is open to everyone who is signed in (not just administrators).
// A line's working minutes per day are not typed: they come from the shift timetable (robot/planning.ts typicalMinutes). The stored number is only a fallback.
async function linesWithTimetable(lines: any[]): Promise<any[]> {
  try {
    const { getConfig } = await import("../robot/index");
    const { typicalMinutes } = await import("../robot/planning");
    const cfg = await getConfig();
    // Machines on a line are counted from the asset register in Maintenance (machines in service on that line, by type), not typed.
    const reg = await query("SELECT line_id, machine_type_id, count(*)::int AS n FROM machines WHERE status = 'in_service' AND line_id <> '' GROUP BY 1,2").catch(() => [] as any[]);
    const byLine = new Map<string, Record<string, string>>();
    for (const r of reg) { const m = byLine.get(r.line_id) || {}; m[r.machine_type_id] = String(r.n); byLine.set(r.line_id, m); }
    return lines.map((l) => {
      const m = typicalMinutes(cfg.shift, String(l.robotLineId || l.id));
      const mc = byLine.get(String(l.id)) || (l.robotLineId ? byLine.get(String(l.robotLineId)) : undefined);
      return { ...l, ...(m ? { minutesPerDay: String(m), minutesFromTimetable: true } : {}), ...(mc ? { machines: mc, machinesFromRegister: true } : {}) };
    });
  } catch { return lines; }
}

// The machine counts per type are the asset register in Maintenance (every machine with an asset number). The typed list in the reference data is only used until assets exist.
async function registerFromAssets(typed: any[]): Promise<any[]> {
  try {
    const rows = await query("SELECT machine_type_id AS id, MAX(type_name) AS name, count(*) FILTER (WHERE status <> 'disposed')::int AS owned, count(*) FILTER (WHERE status = 'in_repair')::int AS repair FROM machines GROUP BY machine_type_id ORDER BY MAX(type_name)");
    if (!rows.length) return typed;
    return rows.map((r: any) => ({ id: r.id, name: r.name, owned: r.owned, repair: r.repair, usable: Math.max(0, r.owned - r.repair), source: "asset register in Maintenance", fromAssets: true }));
  } catch { return typed; }
}

router.get("/birthdays", async (_req, res) => {
  try {
    // Demo build: an empty calendar gets made-up birthdays once, so the cake in the top bar has something to show
    if (DEMO_MODE) await seedDemoBirthdays(pool).catch((e: any) => console.error("[ref] demo birthdays:", e.message));
    const list = await getRef<any[]>(pool, "birthdays", []);
    const operators = await getRef<any[]>(pool, "operators", []);
    res.json(birthdaySummary(peopleWithBirthdays(list, operators), new Date(), 7, anniversaryPeople(operators)));
  } catch (e: any) {
    res.status(503).json({ message: "Birthdays unavailable: " + e.message });
  }
});

// The first time Settings is opened, customers and lines that the MMS and Order Management already held (and Settings
// did not) are adopted into Settings. After that Settings is the only list and this changes nothing. Safe to repeat.
router.post("/adopt", requireAdmin, async (_req, res) => {
  const notes: string[] = [];
  try {
    let legacy: string[] = [];
    try {
      const list = await settingsDb.get<string[]>("customers");
      legacy = Array.isArray(list) ? list.map((x) => String(x)) : [];
    } catch (_e) {
      /* nothing saved in the MMS yet */
    }
    await customersForMms(legacy, ["Karoo Outfitters", "Savanna Sportswear", "Harbour Workwear"]);
  } catch (e: any) {
    notes.push("MMS customers: " + e.message);
  }
  try {
    await reconcileOm();
  } catch (_e) {
    /* Order Management tables do not exist yet */
  }
  res.json({ ok: true, notes });
});

// One-off: the Production Robot adopts Settings as its list of garment types and lines (see unify.ts).
router.get("/unify", requireAdmin, async (_req, res) => {
  const unified = await isUnified(pool);
  const backup = await hasUnifyBackup(pool);
  if (unified) {
    res.json({ unified, backup });
    return;
  }
  const plan = await buildPlan(pool);
  res.json({ unified, backup, blocked: plan.blocked, warnings: plan.warnings, summary: plan.summary });
});

router.post("/unify", requireAdmin, async (_req, res) => {
  if (await isUnified(pool)) {
    res.status(409).json({ message: "Already unified" });
    return;
  }
  try {
    const plan = await applyUnify(pool);
    console.log("[ref] ids unified: " + JSON.stringify(plan.summary));
    res.json({ ok: true, warnings: plan.warnings, summary: plan.summary });
  } catch (e: any) {
    res.status(409).json({ message: "Nothing was changed. " + e.message });
  }
});

router.post("/unify/restore", requireAdmin, async (_req, res) => {
  try {
    const ok = await restoreUnify(pool);
    if (!ok) {
      res.status(400).json({ message: "There is nothing to restore" });
      return;
    }
    res.json({ ok: true });
  } catch (e: any) {
    res.status(409).json({ message: e.message });
  }
});

// One skill cell at a time, so two people editing the matrix do not overwrite each other.
router.put("/skill", requireAdmin, async (req, res) => {
  const { operatorId, operationId } = req.body || {};
  const level = Number(req.body && req.body.level);
  if (!operatorId || !operationId || !Number.isInteger(level) || level < 0 || level > 4) {
    res.status(400).json({ message: "operatorId, operationId and a level from 0 to 4 are required" });
    return;
  }
  // The row is locked while this one cell changes, so two supervisors ticking different cells both keep their change.
  await updateRef<any>(pool, "skills", { levels: {}, updated: {} }, (d) => {
    const s = { levels: { ...((d && d.levels) || {}) }, updated: { ...((d && d.updated) || {}) } } as { levels: Record<string, Record<string, number>>; updated: Record<string, string> };
    const row = { ...(s.levels[operatorId] || {}) };
    if (level === 0) delete row[operationId];
    else row[operationId] = level;
    s.levels[operatorId] = row;
    s.updated[operatorId] = new Date().toISOString();
    return { ...(d || {}), ...s };
  });
  res.json({ ok: true, version: await getRefVersion(pool, "skills") });
});

// Test data: a realistic spread of skill levels. The original matrix is saved first and can be restored.
// Varied skills for testing exist only in the BMA demo (DEMO_DATA in lib/features.ts).
router.use("/demo-skills", (_req, res, next) => {
  if (!DEMO_DATA) {
    res.status(404).json({ message: "Not found" });
    return;
  }
  next();
});

router.get("/demo-skills", async (_req, res) => {
  res.json({ backedUp: await hasSkillsBackup(pool) });
});

router.post("/demo-skills", requireAdmin, async (_req, res) => {
  const out = await applyDemoSkills(pool);
  console.log("[ref] demo skills applied to " + out.operators + " operators");
  res.json({ ok: true, ...out });
});

router.post("/demo-skills/restore", requireAdmin, async (_req, res) => {
  const ok = await restoreSkills(pool);
  if (!ok) {
    res.status(400).json({ message: "There is no saved matrix to restore" });
    return;
  }
  res.json({ ok: true });
});

// The factory's own data, loaded by an administrator from Settings (preview, apply, undo). See factoryLoad.ts.
router.get("/factory-load", requireAdmin, async (_req, res) => {
  if (!FACTORY_LOAD) {
    res.status(404).json({ message: "Not available in this deployment" });
    return;
  }
  try {
    res.json(await factoryStatus(pool));
  } catch (e: any) {
    res.status(503).json({ message: e.message });
  }
});

router.post("/factory-load", requireAdmin, async (req, res) => {
  if (!FACTORY_LOAD) {
    res.status(404).json({ message: "Not available in this deployment" });
    return;
  }
  const mode = String((req.body && req.body.mode) || "");
  if (mode !== "preview" && mode !== "apply" && mode !== "undo") {
    res.status(400).json({ message: "mode must be preview, apply or undo" });
    return;
  }
  try {
    const log = await runFactoryLoad(pool, mode, { clearRobot: !!(req.body && req.body.clearRobot) });
    res.json({ ok: true, log, ...(await factoryStatus(pool)) });
  } catch (e: any) {
    res.status(409).json({ message: e.message });
  }
});

router.put("/:key", requireAdmin, async (req, res) => {
  const key = String(req.params.key);
  const body = req.body;
  const baseVersion = baseVersionOf(req.query && req.query.baseVersion);
  if (baseVersion === null) {
    res.status(400).json({ message: "baseVersion must be a whole number" });
    return;
  }
  // A stale screen is refused here and nothing is changed; the client reloads the list.
  const stale = (e: any): boolean => {
    if (!(e instanceof RefConflictError)) return false;
    res.status(409).json({ message: e.message, code: "stale" });
    return true;
  };
  if (LIST_KEYS.includes(key)) {
    if (!Array.isArray(body)) {
      res.status(400).json({ message: "Expected a list for " + key });
      return;
    }
    if (key === "operations") {
      const seen = new Set<string>();
      for (const o of body) {
        const n = String((o && o.name) || "").trim().toLowerCase();
        if (!n) continue;
        if (seen.has(n)) {
          res.status(400).json({ message: "Operation names must be unique. Duplicate: " + o.name });
          return;
        }
        seen.add(n);
      }
    }
    try {
      await setRef(pool, key, body, baseVersion);
    } catch (e) {
      if (stale(e)) return;
      throw e;
    }
    // The absence reasons belong to Settings, Reason lists: a save from the old editor changes them there.
    if (key === "absenceReasons") await replaceReasons("absence", body.map((x: any) => ({ name: String((x && x.name) || ""), code: x && x.id ? String(x.id) : undefined })));
    // The customers table (terms, VAT, currency, contacts) is the commercial record of the same customers: every name here has a row there, switched on or off with it.
    if (key === "customers") {
      try {
        const { customerIdFor } = await import("./resolve");
        for (const c of body) { const n = String((c && c.name) || "").trim(); if (!n) continue; const id = await customerIdFor(n); await query("UPDATE customers SET active = $2 WHERE id = $1", [id, c.active !== false]); }
      } catch (e: any) { console.error("[ref] could not keep the customers table in step", e.message); }
    }
    // The apps read these lists from here. Only until the Production Robot's ids are unified does it still keep a copy.
    let pushed: any = null;
    if ((key === "garments" || key === "lines") && !(await isUnified(pool))) {
      try {
        if (key === "garments") pushed = await pushGarments(pool, body);
        else {
          const garments = await getRef<any[]>(pool, "garments", []);
          const out = await pushLines(pool, body, garments);
          await setRef(pool, "lines", out.lines);
          pushed = out.result;
        }
      } catch (e: any) {
        pushed = { robot: 0, costing: 0, om: 0, notes: ["Could not copy to the Production Robot: " + e.message] };
      }
    }
    res.json({ ok: true, pushed, version: await getRefVersion(pool, key) });
    return;
  }
  if (OBJECT_KEYS.includes(key)) {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      res.status(400).json({ message: "Expected an object for " + key });
      return;
    }
    if (key === "skillSpeeds") {
      for (const k of ["1", "2", "3", "4"]) {
        const v = Number(body[k]);
        if (!isFinite(v) || v < 0 || v > 100) {
          res.status(400).json({ message: "Skill speeds must be percentages from 0 to 100" });
          return;
        }
      }
    }
    if (key === "skills" && (typeof body.levels !== "object" || body.levels === null)) {
      res.status(400).json({ message: "Expected {levels, updated} for skills" });
      return;
    }
    try {
      await setRef(pool, key, body, baseVersion);
    } catch (e) {
      if (stale(e)) return;
      throw e;
    }
    res.json({ ok: true, version: await getRefVersion(pool, key) });
    return;
  }
  res.status(400).json({ message: "Unknown reference list: " + key });
});

export default router;
