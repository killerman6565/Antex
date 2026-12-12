/**
 * Argento data load from the Replit shell (the same code the published app runs at start-up when ARGENTO_LOAD is set).
 *
 *   pnpm --filter @workspace/api-server exec tsx scripts/load-argento-data.ts                 dry run, changes nothing
 *   pnpm --filter @workspace/api-server exec tsx scripts/load-argento-data.ts --apply         writes (backs up first)
 *   pnpm --filter @workspace/api-server exec tsx scripts/load-argento-data.ts --apply --fill-skills
 *   pnpm --filter @workspace/api-server exec tsx scripts/load-argento-data.ts --restore       puts everything back
 *
 * The shell is connected to the development database unless DATABASE_URL is set to the production one.
 */
import { Pool } from "pg";
import { runArgentoLoad } from "../src/ref/argentoLoad";

const args = new Set(process.argv.slice(2));
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

runArgentoLoad(pool, { apply: args.has("--apply"), fillSkills: args.has("--fill-skills"), restore: args.has("--restore") }, (s = "") => console.log(s))
  .catch((e) => {
    console.error("\nStopped, nothing was written: " + (e && e.message ? e.message : e));
    process.exitCode = 1;
  })
  .finally(() => pool.end());
