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

// The tables come from the migration files in artifacts/api-server/migrations.
async function prepareDatabase(): Promise<void> {
  if (!process.env.DATABASE_URL) return;
  try {
    await (await import("./lib/migrate")).runMigrations();
  } catch (err) {
    logger.error({ err }, "Could not apply the migrations");
    // The server keeps answering, but the failure is not silent: /healthz shows it as startupError.
    markFailed("A migration failed: " + String((err && (err as Error).message) || err));
  }
}

// Listen at once. The migrations run in the background and a request that arrives before they finish waits for them (lib/readiness.ts), so a cold start answers the health check straight away.
app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }
  logger.info({ port }, "Server listening");
  prepareDatabase()
    .then(() => { logger.info("Database ready"); markReady(); })
    // The timer starts first, so a one-off task that fails below can never leave backups switched off for the life of the process.
    .then(async () => {
      try { (await import("./backup/index")).startBackupSchedule(); } catch (err) { logger.error({ err }, "Could not start the backup schedule"); }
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
    })
    .catch((err) => { logger.error({ err }, "Start-up job failed"); markFailed(String((err && err.message) || err)); markReady(); });
});
