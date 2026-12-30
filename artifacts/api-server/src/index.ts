import app from "./app";
import { logger } from "./lib/logger";
import { markReady, markFailed } from "./lib/readiness";

const rawPort = process.env["PORT"];
if (!rawPort) {
  throw new Error("PORT environment variable is required but was not provided.");
}
const port = Number(rawPort);
if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

// The Order Management, Production Robot and Settings modules load on their first request and create their own tables
// then. Create them at start-up as well, so a fresh or development database has every table and column the app uses
// (Replit's publish step compares the two databases and would otherwise offer to drop what the development one lacks).
// Everything here is CREATE ... IF NOT EXISTS, so it changes nothing that already exists.
async function ensureModuleSchemas(): Promise<void> {
  if (!process.env.DATABASE_URL) return;
  // New tables come from the migration files in artifacts/api-server/migrations; the modules below still make their own.
  try {
    await (await import("./lib/migrate")).runMigrations();
  } catch (err) {
    logger.error({ err }, "Could not apply the migrations");
    // The server keeps answering (a partly migrated demo is better than none), but the failure is no longer silent: /healthz shows it as startupError.
    markFailed("A migration failed: " + String((err && (err as Error).message) || err));
  }
  try {
    await import("./om/index");
    const cp = await import("./om/controlPanel");
    await cp.cpReady;
  } catch (err) {
    logger.error({ err }, "Could not prepare the Order Management tables");
  }
  try {
    const robot = await import("./robot/index");
    await robot.init();
    const ext = await import("./robot/ext");
    await ext.initExt(robot.pool);
  } catch (err) {
    logger.error({ err }, "Could not prepare the Production Robot tables");
  }
  try {
    const store = await import("./ref/store");
    const { getPool } = await import("./lib/pg");
    await store.ensureRef(getPool());
  } catch (err) {
    logger.error({ err }, "Could not prepare the shared reference tables");
  }
}

// Listen at once. The migrations (which create the fabric stores tables) run in the background and a stores request that
// arrives before they finish waits for them (lib/stores/client.ts), so a cold start answers the health check straight away.
app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }
  logger.info({ port }, "Server listening");
  ensureModuleSchemas()
    .then(() => { logger.info("Module tables checked"); markReady(); })
    // The timers start first, so a one-off task that fails below can never leave nightly predictions, backups and call rules switched off for the life of the process.
    .then(async () => {
      const start = async (name: string, fn: () => Promise<unknown>) => { try { await fn(); } catch (err) { logger.error({ err, scheduler: name }, "Could not start a scheduler"); } };
      await start("predictions", async () => (await import("./om/prediction")).startNightlyPredictions());
      await start("backups", async () => (await import("./backup/index")).startBackupSchedule());
      await start("snapshots", async () => (await import("./lib/snapshot")).startSnapshotRefresher());
      await start("call rules", async () => (await import("./calls/rules")).startCallRules());
    })
    // Work that only has to happen once, anywhere (see lib/once.ts): done by one server, marked done, never repeated at a later cold start. Each is timed in the log.
    // A task that throws is logged and the next one still runs (a failed task leaves no row, so it is tried again at the next start).
    .then(async () => {
      const { runOnce } = await import("./lib/once");
      const t = async (key: string, fn: () => Promise<unknown>) => {
        const t0 = Date.now();
        try { const r = await runOnce(key, fn); logger.info({ task: key, result: r, ms: Date.now() - t0 }, "Start-up task"); }
        catch (err) { logger.error({ err, task: key }, "Start-up task failed"); }
      };
      await t("ax-seed-masters", async () => (await import("./ax/seed")).seedMasters());
      await t("ax-seed-targets", async () => (await import("./ax/seed")).seedTargets()); // systems loaded before Settings, Targets existed
      // A demo (sign-in off) or AX_AUTO_SAMPLE=1 fills itself with labelled sample data once, on an empty system. Clear sample data removes it and it is not loaded again.
      if (process.env.AX_AUTO_SAMPLE === "1" || (process.env.AX_AUTO_SAMPLE !== "0" && (await import("./lib/demo")).DEMO_MODE)) await t("ax-sample-auto", async () => { const q = await import("./lib/pg"); const n = Number((await q.query("SELECT count(*)::int AS n FROM ax_orders"))[0].n); return n ? "skipped, orders exist" : (await import("./ax/sample")).loadSample(); });
      // Measured speeds are kept per product (ax/speeds.ts) and updated as jobs finish; a system that already has runs works them all out once.
      await t("ax-speeds-first", async () => (await import("./ax/speeds")).refreshSpeeds());
      await t("backfill-masters", async () => (await import("./ref/resolve")).backfillMasters());
      await t("critical-path-seed", async () => (await import("./om/cpSync")).seedCriticalPath());
      await t("ledger-backfill", async () => (await import("./stock/ledger")).backfillLedger());
      await t("machines-from-register", async () => (await import("./maintenance/index")).backfillMachinesFromRegister());
      try { await (await import("./lib/reasons")).importLegacyReasons(); } catch (e: any) { logger.warn({ message: e && e.message }, "Reason lists not imported"); }
      await t("daily-facts-first", async () => (await import("./lib/dailyFacts")).refreshDailyFacts());
      const idx = await import("./lib/indexes");
      await t("indexes-" + idx.INDEXES_VERSION, async () => idx.ensureIndexes());
      // One tablet of each kind (fabric store, trims, cutting, quality, ...) exists from the start (see kiosk/index.ts).
      try { const n = await (await import("./kiosk/index")).ensureDefaultStations(); if (n) logger.info({ made: n }, "Default tablet stations made"); } catch (err) { logger.warn({ err }, "Could not make the default tablet stations"); }
      // A document left in a processing status by a server that stopped mid-request is named in the log (see lib/stuckDocuments.ts).
      try { const n = await (await import("./lib/stuckDocuments")).reportStuckDocuments(); if (n) logger.warn({ stuck: n }, "Documents are stuck in a processing status"); } catch (err) { logger.warn({ err }, "Could not look for stuck documents"); }
    })
    .then(async () => { (await import("./lib/snapshot")).clearSnapshots().then(() => import("./lib/dailyFacts")).then((m) => m.warmSnapshots()).catch(() => undefined); })
    .then(async () => {
      if (process.env.ARGENTO_LOAD) await (await import("./ref/startupJob")).runStartupJob();
    })
    .catch((err) => { logger.error({ err }, "Start-up job failed"); markFailed(String((err && err.message) || err)); markReady(); });
});
