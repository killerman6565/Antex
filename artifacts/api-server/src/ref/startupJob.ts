import { Pool } from "pg";
import { logger } from "../lib/logger";
import { readArgentoFile, runArgentoLoad } from "./argentoLoad";
import { getRef, newId, setRef } from "./store";

// One-off jobs for the published app, so the production database can be changed without a connection string:
// set the ARGENTO_LOAD setting (Replit Secrets), republish, read the deployment logs, then remove the setting.
// Several steps can be given in order, separated by commas, for example "clear,dry".
//
//   dry           read-only report of what the data load would do
//   apply         the data load (backup first)
//   apply-skills  the data load, and give qualified operators level 3 on operations nobody is skilled on
//   clear         remove the demo factory and restore the original skills matrix
//   clear-robot   delete the Production Robot's test history: scores, targets, daily figures, roll call, line setups and balances,
//                 and any A3 report titled "test". Keeps the time studies, skills, settings and every list.
//   restore       undo the data load from its backup
//   birthdays     add the birthday calendar (first names, day and month) to Settings; names already there are left alone
//
// The load is safe to repeat. A database lock makes sure only one running copy of the app does the job.
const MODES = ["dry", "apply", "apply-skills", "clear", "clear-robot", "restore", "birthdays"];
const LOCK_ID = 7_400_117;

export async function clearTestData(say: (s?: string) => void): Promise<void> {
  const robot = await import("../robot/index");
  const demo = await import("../robot/demo");
  const skills = await import("./demoSkills");
  await robot.init();
  const status = await demo.demoStatus(robot.pool);
  const saved = await skills.hasSkillsBackup(robot.pool);
  say("Demo factory loaded: " + (status.loaded ? "yes" : "no") + ". Varied test skills in place: " + (saved ? "yes" : "no") + ".");
  if (status.loaded) {
    await demo.removeDemo(robot.pool, robot.getConfig);
    say("Demo factory removed.");
  }
  if (saved) {
    await skills.restoreSkills(robot.pool);
    say("Original skills matrix restored.");
  }
}

export async function loadBirthdays(pool: Pool, say: (s?: string) => void): Promise<void> {
  const file = readArgentoFile<{ people: { name: string; month: number; day: number; check?: boolean }[] }>("birthdays.json");
  const list = await getRef<any[]>(pool, "birthdays", []);
  let added = 0;
  for (const p of file.people) {
    const have = list.some((x) => String(x.name).toLowerCase() === p.name.toLowerCase() && Number(x.month) === p.month && Number(x.day) === p.day);
    if (have) continue;
    list.push({ id: newId(), name: p.name, month: p.month, day: p.day, ...(p.check ? { check: true } : {}) });
    added++;
  }
  if (added) await setRef(pool, "birthdays", list);
  say("Birthday calendar: " + added + " added, " + (file.people.length - added) + " already there.");
}

const ROBOT_HISTORY_TABLES = ["robot_scores", "robot_quality", "robot_targets", "robot_daily", "robot_dash_daily", "robot_attendance", "robot_balance", "robot_run", "robot_order_plan", "robot_losses", "robot_hour_reasons"];

// For when everything the robot recorded so far was testing. Day-by-day records only: the time studies (robot_takt), the robot
// settings and every list in Settings are not touched.
export async function clearRobotHistory(pool: Pool, say: (s?: string) => void): Promise<void> {
  for (const t of ROBOT_HISTORY_TABLES) {
    try {
      const r = await pool.query("DELETE FROM " + t);
      say(t + ": " + (r.rowCount || 0) + " row(s) deleted");
    } catch (e: any) {
      if (e && e.code === "42P01") say(t + ": table does not exist, nothing to do");
      else throw e;
    }
  }
  try {
    const r = await pool.query("DELETE FROM a3_reports WHERE lower(trim(title)) = 'test'");
    say("a3_reports titled test: " + (r.rowCount || 0) + " deleted");
  } catch (e: any) {
    if (!e || e.code !== "42P01") throw e;
  }
}

export async function runStartupJob(): Promise<void> {
  const steps = String(process.env.ARGENTO_LOAD || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!steps.length) return;
  const tag = "[argento-load] ";
  const say = (s = "") => logger.info(tag + s);
  const bad = steps.filter((s) => !MODES.includes(s));
  if (bad.length) {
    logger.error(tag + "Unknown ARGENTO_LOAD value '" + bad.join(", ") + "'. Use: " + MODES.join(", ") + " (several allowed, separated by commas)");
    return;
  }
  if (!process.env.DATABASE_URL) return;
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
  const lock = await pool.connect();
  try {
    const got = (await lock.query("SELECT pg_try_advisory_lock($1) AS ok", [LOCK_ID])).rows[0].ok;
    if (!got) {
      say("Another copy of the app is already running this job, so this one skips it.");
      return;
    }
    for (const step of steps) {
      say("---- step: " + step + " ----");
      if (step === "clear") await clearTestData(say);
      else if (step === "birthdays") await loadBirthdays(pool, say);
      else if (step === "clear-robot") await clearRobotHistory(pool, say);
      else await runArgentoLoad(pool, { apply: step === "apply" || step === "apply-skills", fillSkills: step === "apply-skills", restore: step === "restore" }, (s = "") => say(s));
    }
    say("Finished. Remove the ARGENTO_LOAD setting and republish so this does not run again.");
  } catch (err: any) {
    logger.error(tag + "Stopped: " + (err && err.message ? err.message : err));
  } finally {
    await lock.query("SELECT pg_advisory_unlock($1)", [LOCK_ID]).catch(() => undefined);
    lock.release();
    await pool.end().catch(() => undefined);
  }
}
