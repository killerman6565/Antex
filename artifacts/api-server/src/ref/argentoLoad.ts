/**
 * Argento: once-off load of the factory's own data (time studies, machines, operators' machine qualifications, working
 * defaults) from data/argento/argento-data.json. Not a feature: there is no import screen.
 *
 * Two ways to run it, both calling runArgentoLoad below:
 *   - the Replit shell: scripts/load-argento-data.ts (see docs/ARGENTO_DATA_LOAD_RUNBOOK.md)
 *   - the published app, at start-up, when the ARGENTO_LOAD setting is present (see startupJob.ts)
 *
 * Safe to run twice: the second run changes nothing. The garment-type mapping, machine-name mapping and the rules are
 * the tables at the top of this file, so they can be read and changed before anything is written.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Pool } from "pg";
import { getRef, newId, seedMachineTypes, setRef, syncRobotGarments, type SkillsDoc } from "./store";
type Say = (s?: string) => void;


// ---------------------------------------------------------------------------------------------------------------------
// Rules you can read and change
// ---------------------------------------------------------------------------------------------------------------------

// Workbook study (sheet name) -> garment type in the app. The first existing name that matches is used, otherwise the
// first name is created as a new garment type.
const GARMENT_MAP: Record<string, string[]> = {
  "Golfers": ["Golfers", "Golfer"],
  "Hoodie": ["Scuba hoodie", "Hoodie"],
  "Cody Joggers": ["Scuba jogger", "Joggers"],
  "Kiki-Ladies T-Shirts": ["Kiki ladies top"],
  "Lauren - T Shirts": ["Lauren girls top"],
  "Basil - boys T": ["Basil boys tee"],
  "Womens Legging - Tights": ["Ladies leggings"],
  "Womens Vest": ["Ladies vest"],
  "Z-Cody Ladies Vest": ["Ladies vest (Cody)"],
  "Drew T-Shirts": ["Drew T-shirt"],
  "Gia": ["Gia"],
};

// Machine / tool name in a study -> machine type name in the app. Names not listed here are not machines (laying,
// cutting, packing tools) and are left as text.
const SEWING_MACHINE_MAP: Record<string, string> = {
  "overlock": "Overlocker 4-thread",
  "overlock machine": "Overlocker 4-thread",
  "overlocker": "Overlocker 4-thread",
  "cover seam": "Cover seam",
  "cover seam machine": "Cover seam",
  "cover-seam": "Cover seam",
  "flat machine": "Plain (lockstitch)",
  "bartack": "Bartacker",
  "bartack machine": "Bartacker",
  "buttack machine": "Bartacker",
  "butack machine": "Bartacker",
  "but-tack machine": "Bartacker",
  "button hole machine": "Button hole",
  "button sew": "Button sew",
  "button sew machine": "Button sew",
  "elasticator": "Elasticator",
  "manual operation": "Manual (no machine)",
  "collar / cuff machines": "Collar and cuff machine",
};

// Machine Master row -> machine type name in the app.
const MASTER_MACHINE_MAP: Record<string, string> = {
  "overlock machine": "Overlocker 4-thread",
  "overlock (5 thread) machine": "Mock 5-thread",
  "coverseam machine": "Cover seam",
  "coverseam (binding) machine": "Coverseam binding",
  "flat machine": "Plain (lockstitch)",
  "double needle": "Twin needle",
  "multi needle coverseam machine": "Multi-needle coverseam",
  "posting machine": "Posting",
  "flat lock - chain stitch machine": "Flatlock (chain stitch)",
  "button hole machine": "Button hole",
  "button sew machine": "Button sew",
  "bartack": "Bartacker",
};

// "Qualified machine types" column of Resource Skills -> machine type name in the app.
const QUALIFICATION_MAP: Record<string, string> = {
  "lockstitch": "Plain (lockstitch)",
  "flatlock": "Flatlock (chain stitch)",
  "overlock": "Overlocker 4-thread",
  "coverseam": "Cover seam",
  "bartack": "Bartacker",
  "buttonhole": "Button hole",
  "button sew": "Button sew",
};

const WORKING_MINUTES = "540";
const DEFAULT_EFFICIENCY = "80";
const SMV_SOURCE = "Argento study";
const OPERATOR_LEVEL_FOR_FILL = 3; // the level the printed skills matrix used for every cell (90%, level 3)

// ---------------------------------------------------------------------------------------------------------------------

type Study = {
  sheet: string;
  statedSmv?: number;
  studyDateSerial?: string;
  ops: { stage: string; department: string; opNo: string; machine: string; activity: string; freq: number; cycles: number[]; avg: number; allowance: number; std: number }[];
};
type Data = {
  workingMinutesPerDay: number;
  defaultEfficiencyPct: number;
  studies: Study[];
  machines: { name: string; owned: number; repair: number; usable: number }[];
  operators: { clockNo: string; name: string; machines: string[] }[];
};

const BACKUP_KEY = "argentoLoadBackup";
const REF_KEYS = ["garments", "machineTypes", "operations", "operators", "skills", "lines", "machineRegister", "studyStages"];

const norm = (v: unknown) => String(v === undefined || v === null ? "" : v).trim().toLowerCase().replace(/\s+/g, " ");
const opKey = (v: unknown) => norm(v).replace(/[.\s]+$/g, "");
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const r2 = (n: number) => Math.round(n * 100) / 100;
const dateOf = (serial?: string) => {
  const n = Number(serial);
  if (!isFinite(n) || n < 30000) return "";
  return new Date(Date.UTC(1899, 11, 30) + n * 86400000).toISOString().slice(0, 10);
};
const nameTokens = (s: string) => norm(s).replace(/[^a-z ]/g, " ").split(" ").filter(Boolean).sort().join(" ");


async function main(pool: Pool, say: Say, APPLY: boolean, FILL_SKILLS: boolean) {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set. Run this in the Replit shell of the app.");

  const data: Data = loadData();

  // ---- stop signs ----
  if ((await getRef<any>(pool, "robotDemo", null)) !== null)
    throw new Error("The demo factory is still loaded. Remove it first (Settings, Production Robot, Remove demo data, or the clear step), then run this again.");
  if ((await getRef<any>(pool, "skillsBackup", null)) !== null)
    throw new Error("The skills matrix is the varied test version. Press Restore original on the Skills page first (or run the clear step), then run this again.");

  const unified = (await getRef<any>(pool, "idsUnified", null)) !== null;
  const garments = await getRef<any[]>(pool, "garments", []);
  const machineTypes = await getRef<any[]>(pool, "machineTypes", seedMachineTypes());
  const operations = await getRef<any[]>(pool, "operations", []);
  const operators = await getRef<any[]>(pool, "operators", []);
  const skills: SkillsDoc = (await getRef<any>(pool, "skills", null)) || { levels: {}, updated: {} };
  skills.levels = skills.levels || {};
  skills.updated = skills.updated || {};
  const lines = await getRef<any[]>(pool, "lines", []);
  const taktRow = await pool.query("SELECT data FROM robot_takt WHERE key = 'main'");
  const takt: any = taktRow.rows[0] ? taktRow.rows[0].data : { garments: {} };
  takt.garments = takt.garments || {};
  const cfgRow = await pool.query("SELECT data FROM robot_config WHERE key = 'main'").catch(() => ({ rows: [] as any[] }));
  const robotCfg: any = cfgRow.rows[0] ? cfgRow.rows[0].data : {};

  const before = {
    garments: JSON.parse(JSON.stringify(garments)),
    machineTypes: JSON.parse(JSON.stringify(machineTypes)),
    operations: JSON.parse(JSON.stringify(operations)),
    operators: JSON.parse(JSON.stringify(operators)),
    skills: JSON.parse(JSON.stringify(skills)),
    lines: JSON.parse(JSON.stringify(lines)),
    machineRegister: await getRef<any>(pool, "machineRegister", null),
    studyStages: await getRef<any>(pool, "studyStages", null),
    takt: JSON.parse(JSON.stringify(takt)),
    robotCfg: JSON.parse(JSON.stringify(robotCfg)),
  };
  say("ARGENTO DATA LOAD  " + (APPLY ? "(APPLY)" : "(dry run, nothing is written)"));

  try { const u = new URL(process.env.DATABASE_URL as string); say("Database: " + u.host + u.pathname + "   (the Database tab in Replit shows whether this is development or production)"); } catch (_e) { /* not a URL */ }
  say("Robot garment ids: " + (unified ? "Settings is the only list" : "robot still keeps its own copy (it will be kept level)"));
  say();

  // ---- machine types ----
  const machineTypeId = (name: string, created: string[]) => {
    const hit = machineTypes.find((m) => norm(m.name) === norm(name));
    if (hit) return hit.id as string;
    const m = { id: "mt-" + slug(name), name };
    machineTypes.push(m);
    created.push(name);
    return m.id;
  };
  const newTypes: string[] = [];

  // ---- machine register ----
  const register = data.machines.map((m) => {
    const type = MASTER_MACHINE_MAP[norm(m.name)];
    if (!type) throw new Error("Machine Master row has no mapping: " + m.name);
    return { id: machineTypeId(type, newTypes), name: type, workbookName: m.name, owned: m.owned, repair: m.repair, usable: m.usable, source: "Machine Master, list of 9 September 2026" };
  });

  // ---- garments, operations, time studies ----
  const stamp = new Date().toISOString();
  const libAdded: string[] = [];
  const stages: Record<string, any> = {};
  const report: { sheet: string; garment: string; status: string; ops: number; smv: number; stated?: number; target: number; prep: number; note: string; noSkill: number }[] = [];
  const touched: string[] = []; // robot garment ids whose study this run replaced

  // reuse ids of operations a previous run wrote, so running twice changes nothing
  const reuse = (gid: string) => new Map<string, string>(((takt.garments[gid] || []) as any[]).filter((o) => o && o.source === SMV_SOURCE).map((o) => [opKey(o.name), o.id] as [string, string]));

  for (const s of data.studies) {
    const candidates = GARMENT_MAP[s.sheet];
    if (!candidates) throw new Error("No garment mapping for the study: " + s.sheet);
    let g = garments.find((x) => candidates.some((c) => norm(c) === norm(x.name)));
    let created = false;
    if (!g) {
      g = { id: newId(), name: candidates[0], category: "", smv: "", smvSource: "manual", smvUpdated: "", hourlyTarget: "", price: "" };
      garments.push(g);
      created = true;
    }
    // the robot's own garment id
    let gid: string = String(g.id);
    if (!unified) {
      robotCfg.garments = Array.isArray(robotCfg.garments) ? robotCfg.garments : [];
      let rg = robotCfg.garments.find((x: any) => norm(x.name) === norm(g.name));
      if (!rg) {
        rg = { id: newId(), name: g.name, target: "" };
        robotCfg.garments.push(rg);
      }
      gid = rg.id;
    }

    const existing: any[] = takt.garments[gid] || [];
    const typed = existing.some((o) => o && o.source !== "benchmark" && o.source !== SMV_SOURCE && parseFloat(o.seconds) > 0);
    const sewing = s.ops.filter((o) => o.stage === "sewing");
    const prepMin = s.ops.filter((o) => o.stage === "prep").reduce((a, o) => a + o.std * o.freq, 0);
    if (typed) {
      report.push({ sheet: s.sheet, garment: g.name, status: "KEPT", ops: existing.length, smv: parseFloat(g.smv) || 0, stated: s.statedSmv, target: parseFloat(g.hourlyTarget) || 0, prep: r2(prepMin), note: "has times typed or timed by the client, not touched", noSkill: 0 });
      if (created) garments.splice(garments.indexOf(g), 1);
      continue;
    }

    const ids = reuse(gid);
    const date = dateOf(s.studyDateSerial);
    const ops: any[] = sewing.map((o) => {
      const clean = o.activity.trim().replace(/[.\s]+$/g, "");
      let lib = operations.find((x) => opKey(x.name) === opKey(clean));
      const mtName = SEWING_MACHINE_MAP[norm(o.machine)];
      if (!lib) {
        lib = { id: newId(), name: clean, machineTypeId: mtName ? machineTypeId(mtName, newTypes) : "", category: "" };
        operations.push(lib);
        libAdded.push(clean);
      } else if (!lib.machineTypeId && mtName) lib.machineTypeId = machineTypeId(mtName, newTypes);
      const seconds = r2(o.std * o.freq * 60);
      return {
        id: ids.get(opKey(clean)) || newId(),
        name: lib.name,
        seconds: String(seconds),
        cycles: o.cycles.map((c) => r2(c * 60)),
        operator: "",
        date,
        operationId: lib.id,
        machineTypeId: lib.machineTypeId || "",
        source: SMV_SOURCE,
      };
    });
    const secs = ops.map((o) => parseFloat(o.seconds));
    const total = secs.reduce((a, b) => a + b, 0);
    const smv = r2(total / 60);
    const target = Math.floor(3600 / Math.max(...secs));
    const prevOps = existing;
    const prevSecs = prevOps.map((o) => parseFloat(o && o.seconds)).filter((x) => isFinite(x) && x > 0);
    const prevTarget = prevSecs.length ? String(Math.floor(3600 / Math.max(...prevSecs))) : "";
    const status = created ? "added (new garment type)" : prevOps.length ? (prevOps.every((o) => o.source === SMV_SOURCE) ? "re-run" : "replaced benchmark") : "added";

    takt.garments[gid] = ops;
    touched.push(gid);
    g.smv = String(smv);
    g.smvSource = SMV_SOURCE;
    g.smvUpdated = stamp;
    g.smvStudyDate = date;
    // an hourly target typed in Settings is kept; one that only followed the old benchmark times moves with the study
    const curTarget = String(g.hourlyTarget || "").trim();
    if (!curTarget || curTarget === prevTarget || curTarget === String(target)) g.hourlyTarget = String(target);
    if (!unified) {
      const rg = robotCfg.garments.find((x: any) => x.id === gid);
      rg.smv = String(smv);
      rg.target = String(target);
      rg.fromTakt = true;
    }
    stages[gid] = {
      garment: g.name,
      study: s.sheet,
      studyDate: date,
      prepMinutes: r2(prepMin),
      stages: Object.fromEntries(
        ["laying", "cutting", "stamping", "heat transfer", "collars", "prep", "finishing", "packing"].map((st) => [
          st,
          s.ops.filter((o) => o.stage === st).map((o) => ({ opNo: o.opNo, name: o.activity, machine: o.machine, freq: o.freq, standardMinutes: Math.round(o.std * 1000) / 1000, cyclesMinutes: o.cycles })),
        ]),
      ),
    };
    const unskilled = ops.filter((o) => !operators.some((p) => ((skills.levels[p.id] || {})[o.operationId] || 0) > 0)).length;
    let note = "";
    if (s.statedSmv && Math.abs(s.statedSmv - smv) > 0.02) note = "workbook states " + s.statedSmv + " because it includes prep; prep (" + r2(prepMin) + " min) is left out like the other styles";
    report.push({ sheet: s.sheet, garment: g.name, status, ops: ops.length, smv, stated: s.statedSmv, target, prep: r2(prepMin), note, noSkill: unskilled });
  }
  if (!unified) syncRobotGarments(garments, robotCfg);

  // ---- operators: employee number and machine qualifications ----
  const matched: string[] = [];
  const unmatched: string[] = [];
  const ambiguous: string[] = [];
  let opChanged = 0;
  const active = operators.filter((o) => o && o.active !== false);
  for (const w of data.operators) {
    const byNo = w.clockNo ? active.filter((o) => String(o.employeeNo || "").trim() === w.clockNo) : [];
    const byName = active.filter((o) => nameTokens(o.name) === nameTokens(w.name));
    const pick = byNo.length === 1 ? byNo[0] : byNo.length > 1 ? null : byName.length === 1 ? byName[0] : null;
    if (byNo.length > 1 || (!byNo.length && byName.length > 1)) {
      ambiguous.push(w.clockNo + " " + w.name);
      continue;
    }
    if (!pick) {
      unmatched.push((w.clockNo ? w.clockNo + " " : "") + w.name);
      continue;
    }
    matched.push(pick.name);
    const ids = Array.from(new Set(w.machines.map((q) => QUALIFICATION_MAP[norm(q)]).filter(Boolean).map((t) => machineTypeId(t, newTypes))));
    const nextNo = String(pick.employeeNo || "").trim() || w.clockNo;
    if (JSON.stringify(pick.machineTypeIds || []) !== JSON.stringify(ids) || String(pick.employeeNo || "") !== nextNo) {
      pick.machineTypeIds = ids;
      if (nextNo) pick.employeeNo = nextNo;
      opChanged++;
    }
  }

  // ---- skills: operations of the new studies that nobody is skilled for ----
  // The skills matrix only knows the operations it was printed with. For an operation nobody has a level on, operators
  // the workbook lists as qualified on that machine type can be given level 3 (what the printed matrix used for every
  // cell). Operations the matrix already covers are never touched. Only applied with --fill-skills.
  const activeOps = operators.filter((x) => x && x.active !== false);
  const skilledBy = (opId: string) => activeOps.some((p) => ((skills.levels[p.id] || {})[opId] || 0) > 0);
  const studyOpIds = new Set<string>();
  touched.forEach((gid) => (takt.garments[gid] as any[]).forEach((o) => studyOpIds.add(o.operationId)));
  const unskilledBefore = new Set(Array.from(studyOpIds).filter((id) => !skilledBy(id)));
  const fillCells: [string, string][] = [];
  const qualifiedFor = (p: any, mt: string) => Array.isArray(p.machineTypeIds) && p.machineTypeIds.includes(mt);
  for (const op of operations) {
    if (!unskilledBefore.has(op.id) || !op.machineTypeId) continue;
    for (const p of activeOps) if (qualifiedFor(p, op.machineTypeId)) fillCells.push([p.id, op.id]);
  }
  const filledOps = new Set(fillCells.map((c) => c[1]));
  const stillUnskilled = Array.from(unskilledBefore).filter((id) => !filledOps.has(id)).length;
  if (FILL_SKILLS) {
    const touchedOperators = new Set<string>();
    for (const [pid, oid] of fillCells) {
      const row = (skills.levels[pid] = skills.levels[pid] || {});
      if (!row[oid]) {
        row[oid] = OPERATOR_LEVEL_FOR_FILL;
        touchedOperators.add(pid);
      }
    }
    touchedOperators.forEach((pid) => (skills.updated[pid] = stamp));
  }

  // ---- line defaults ----
  let linesChanged = 0;
  for (const l of lines) {
    if (!l) continue;
    let c = false;
    if (String(l.minutesPerDay) === "480") {
      l.minutesPerDay = WORKING_MINUTES;
      c = true;
    }
    if (String(l.efficiency) === "65") {
      l.efficiency = DEFAULT_EFFICIENCY;
      c = true;
    }
    if (c) linesChanged++;
  }

  // ---- the report ----
  say("TIME STUDIES (sewing operations only; the SMV is the total, same as the workbook)");
  for (const r of report) {
    say(
      "  " + r.sheet.padEnd(26) + " -> " + r.garment.padEnd(22) + " " + r.status.padEnd(24) + " ops " + String(r.ops).padStart(2) + "  SMV " + String(r.smv).padStart(6) +
        (r.stated !== undefined ? "  (workbook " + r.stated + ")" : "") + "  hourly " + r.target + (r.note ? "\n      note: " + r.note : ""),
    );
  }
  say();
  say("OPERATIONS LIBRARY: " + libAdded.length + " added" + (libAdded.length ? " (" + libAdded.slice(0, 8).join(", ") + (libAdded.length > 8 ? ", ..." : "") + ")" : ""));
  say("MACHINE TYPES: " + newTypes.length + " added" + (newTypes.length ? " (" + Array.from(new Set(newTypes)).join(", ") + ")" : ""));
  const tot = register.reduce((a, m) => ({ owned: a.owned + m.owned, repair: a.repair + m.repair, usable: a.usable + m.usable }), { owned: 0, repair: 0, usable: 0 });
  say("MACHINE REGISTER: " + register.length + " types, owned " + tot.owned + ", in repair " + tot.repair + ", usable " + tot.usable);
  say();
  say("OPERATORS: workbook " + data.operators.length + ", matched " + matched.length + ", not in the app " + unmatched.length + ", ambiguous " + ambiguous.length + ", records updated " + opChanged);
  if (unmatched.length) say("  Not in the app (not added): " + unmatched.join("; "));
  if (ambiguous.length) say("  Ambiguous (not touched): " + ambiguous.join("; "));
  say();
  say("SKILLS: " + unskilledBefore.size + " operations in the new studies have nobody skilled on them today (the balance cannot staff them).");
  say("  " + (FILL_SKILLS ? "Filled: " : "With --fill-skills: ") + fillCells.length + " cells set to level " + OPERATOR_LEVEL_FOR_FILL + " for operators the workbook lists as qualified on that machine type; " + stillUnskilled + " operation(s) would still have nobody (no qualified operator). Operations the matrix already covers are never touched.");
  if (!FILL_SKILLS) say("  Without --fill-skills the skills matrix is not changed.");
  say();
  say("LINE DEFAULTS: " + linesChanged + " line(s) moved from 480 minutes / 65% to " + WORKING_MINUTES + " minutes / " + DEFAULT_EFFICIENCY + "% (only lines still on the old defaults)");
  say("STUDY STAGES KEPT FOR LATER: laying, cutting, stamping, heat transfer, collars, prep, finishing, packing (not used by the line balance)");
  say();

  if (!APPLY) {
    say("Nothing was written (dry run). Read the report above before applying.");
    return;
  }

  // ---- write: backup first ----
  const existingBackup = await getRef<any>(pool, BACKUP_KEY, null);
  if (!existingBackup) await setRef(pool, BACKUP_KEY, { at: stamp, ...before });
  await setRef(pool, "machineTypes", machineTypes);
  await setRef(pool, "operations", operations);
  await setRef(pool, "garments", garments);
  await setRef(pool, "operators", operators);
  if (FILL_SKILLS) await setRef(pool, "skills", skills);
  await setRef(pool, "lines", lines);
  await setRef(pool, "machineRegister", register);
  await setRef(pool, "studyStages", { ...(before.studyStages || {}), ...stages });
  await pool.query("INSERT INTO robot_takt (key, data) VALUES ('main', $1) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data", [JSON.stringify(takt)]);
  if (!unified) await pool.query("INSERT INTO robot_config (key, data) VALUES ('main', $1) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data", [JSON.stringify(robotCfg)]);
  await setRef(pool, "argentoLoaded", { at: stamp, studies: report.length, fillSkills: FILL_SKILLS });
  say("Done. A backup was saved. To undo everything, run the restore step (shell: --restore; app setting: restore).");
  say("Restart the app (or wait a minute) so every page sees the new lists.");
}

async function restore(pool: Pool, say: Say) {
  const b = await getRef<any>(pool, BACKUP_KEY, null);
  if (!b) {
    say("There is no backup, so there is nothing to restore.");
    return;
  }
  for (const k of REF_KEYS) {
    const v = k === "machineRegister" || k === "studyStages" ? b[k] : b[k];
    if (v === null || v === undefined) await pool.query("DELETE FROM ref_data WHERE key = $1", [k]);
    else await setRef(pool, k, v);
  }
  await pool.query("INSERT INTO robot_takt (key, data) VALUES ('main', $1) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data", [JSON.stringify(b.takt)]);
  if (b.robotCfg && Object.keys(b.robotCfg).length) await pool.query("INSERT INTO robot_config (key, data) VALUES ('main', $1) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data", [JSON.stringify(b.robotCfg)]);
  await pool.query("DELETE FROM ref_data WHERE key IN ($1, $2)", [BACKUP_KEY, "argentoLoaded"]);
  say("Restored the lists, time studies and skills to how they were before the load (" + b.at + ").");
}

// Whether the workbook load has run, and whether a backup exists to undo it. For the Settings screen.
export async function argentoLoadState(pool: Pool): Promise<{ loaded: { at: string; studies: number; fillSkills: boolean } | null; backup: boolean }> {
  const loaded = await getRef<any>(pool, "argentoLoaded", null);
  const backup = await getRef<any>(pool, BACKUP_KEY, null);
  return { loaded: loaded || null, backup: !!backup };
}

export type ArgentoLoadOptions = { apply?: boolean; fillSkills?: boolean; restore?: boolean };

export async function runArgentoLoad(pool: Pool, opts: ArgentoLoadOptions, say: Say): Promise<void> {
  if (opts.restore) return restore(pool, say);
  return main(pool, say, !!opts.apply, !!opts.fillSkills);
}

// The data file sits in the repository (data/argento). From a script it is a few folders up; from the built server it is
// found by walking up from the server's own folder and from where the server was started.
export function readArgentoFile<T = any>(name: string): T {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const starts = [here, process.cwd()];
  for (const s of starts) {
    let dir = s;
    for (let i = 0; i < 7; i++) {
      const p = path.join(dir, "data", "argento", name);
      if (existsSync(p)) return JSON.parse(readFileSync(p, "utf8"));
      const up = path.dirname(dir);
      if (up === dir) break;
      dir = up;
    }
  }
  throw new Error("Could not find data/argento/" + name + " from " + here + " or " + process.cwd());
}

function loadData(): Data {
  return readArgentoFile<Data>("argento-data.json");
}
