/**
 * Removes the Production Robot demo factory and puts the original skills matrix back, from the Replit shell, for when the
 * app screens are not usable (the same two actions as "Remove demo data" and "Restore original" in the app).
 *
 *   pnpm --filter @workspace/api-server exec tsx scripts/clear-test-data.ts          shows what is there, changes nothing
 *   pnpm --filter @workspace/api-server exec tsx scripts/clear-test-data.ts --yes    does both
 *
 * Demo data removal only deletes what the demo wrote (its lines, scores and roll-call rows). Restoring the skills puts the
 * matrix back exactly as it was before the first "Vary skills": any skill level typed in by hand since then is lost.
 */
import { pool, init, getConfig } from "../src/robot/index";
import { demoStatus, removeDemo } from "../src/robot/demo";
import { hasSkillsBackup, restoreSkills } from "../src/ref/demoSkills";
import { getRef } from "../src/ref/store";

const YES = process.argv.includes("--yes");
const say = (s = "") => console.log(s);

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set. Run this in the Replit shell of the app.");
  const u = new URL(process.env.DATABASE_URL);
  say("Database: " + u.host + u.pathname + "   (compare with the Database tab in Replit: development or production)");
  await init();

  const demo = await demoStatus(pool);
  const skillsSaved = await hasSkillsBackup(pool);
  const operators = (await getRef<any[]>(pool, "operators", [])).length;
  const garments = (await getRef<any[]>(pool, "garments", [])).length;
  const lines = (await getRef<any[]>(pool, "lines", [])).length;
  say("In this database: " + operators + " operators, " + garments + " garment types, " + lines + " lines");
  say("Demo factory loaded: " + (demo.loaded ? "yes" : "no"));
  say("Varied test skills in place: " + (skillsSaved ? "yes (original matrix is saved)" : "no"));
  say();
  if (!demo.loaded && !skillsSaved) {
    say("Nothing to clear. If the app still shows demo lines or varied skills, this shell is probably pointing at a different database from the published app (see the Database line above).");
    return;
  }
  if (!YES) {
    say("Nothing was changed. Run again with --yes to " + [demo.loaded ? "remove the demo factory" : "", skillsSaved ? "restore the original skills matrix" : ""].filter(Boolean).join(" and ") + ".");
    return;
  }
  if (demo.loaded) {
    await removeDemo(pool, getConfig);
    say("Demo factory removed.");
  }
  if (skillsSaved) {
    await restoreSkills(pool);
    say("Original skills matrix restored.");
  }
  say("Done. Wait a minute before checking the app.");
}

main()
  .catch((e) => {
    console.error("\nStopped: " + (e && e.message ? e.message : e));
    process.exitCode = 1;
  })
  .finally(() => process.exit());
