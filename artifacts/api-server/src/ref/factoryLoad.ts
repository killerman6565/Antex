import type { Pool } from "pg";
import { argentoLoadState, runArgentoLoad } from "./argentoLoad";
import { clearRobotHistory, clearTestData, loadBirthdays } from "./startupJob";
import { getRef } from "./store";

// The factory's own data (time studies, machines, operators, skills, birthdays) loaded from Settings, by an administrator, with a
// preview first. The same steps as the ARGENTO_LOAD start-up setting, which stays as a fallback, but there is no secret to set and no
// republish: the published app is already connected to the production database.

export type FactoryMode = "preview" | "apply" | "undo";

let running = false;

export async function factoryStatus(pool: Pool) {
  const s = await argentoLoadState(pool);
  const birthdays = await getRef<any[]>(pool, "birthdays", []);
  return { ...s, birthdays: birthdays.length };
}

// preview: a read-only report, nothing is written.
// apply: remove the demo factory if one is there, load the workbook (time studies, machines, operators, skills for qualified
//        operators), add the birthday calendar. A backup is saved first. Safe to repeat.
// undo: put the lists, time studies and skills back as they were before the load.
export async function runFactoryLoad(pool: Pool, mode: FactoryMode, opts: { clearRobot?: boolean } = {}): Promise<string[]> {
  if (running) throw new Error("A load is already running. Wait for it to finish.");
  running = true;
  const log: string[] = [];
  const say = (s = "") => {
    log.push(s);
    console.log("[factory-load] " + s);
  };
  try {
    if (mode === "preview") {
      await runArgentoLoad(pool, { apply: false, fillSkills: true }, say);
    } else if (mode === "undo") {
      await runArgentoLoad(pool, { restore: true }, say);
    } else {
      say("---- Removing demo data, if any ----");
      await clearTestData(say);
      say();
      say("---- Workbook data ----");
      await runArgentoLoad(pool, { apply: true, fillSkills: true }, say);
      say();
      say("---- Birthdays ----");
      await loadBirthdays(pool, say);
      if (opts.clearRobot) {
        say();
        say("---- Production Robot test history ----");
        await clearRobotHistory(pool, say);
      }
    }
    return log;
  } finally {
    running = false;
  }
}
