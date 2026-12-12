#!/usr/bin/env node
/**
 * Starts a local Postgres for development, so the API can run on a computer that has none.
 *
 * One-time set-up (outside the repo, so nothing here is committed):
 *   mkdir ../bma-local
 *   cd ../bma-local
 *   npm init -y
 *   npm install embedded-postgres
 *
 * Then, from the repo root, in its own terminal that stays open:
 *   node scripts/local/start-pg.cjs ../bma-local
 *
 * It prints READY and the connection string to use as DATABASE_URL. Stop it with Ctrl+C. The data is kept in ../bma-local/pgdata, so
 * the database survives a restart; delete that folder to start from nothing.
 *
 * Optional: BMA_PG_PASSWORD (default "postgres") and the port as the third argument (default 54329). This is a throwaway local
 * database: never point DATABASE_URL at the production database while testing.
 */
const path = require("path");
const fs = require("fs");

const tools = path.resolve(process.argv[2] || "../bma-local");
const dataDir = path.join(tools, "pgdata");
const port = Number(process.argv[3] || 54329);
const password = process.env.BMA_PG_PASSWORD || "postgres";

let EmbeddedPostgres;
try {
  // Resolve the package by name as if from inside the tools folder, so its own entry rules apply.
  const mod = require("module").createRequire(path.join(tools, "package.json"))("embedded-postgres");
  EmbeddedPostgres = mod.default || mod;
} catch (e) {
  console.error("embedded-postgres could not be loaded from " + tools + ". See the set-up steps at the top of this file. " + (e && e.message ? e.message : e));
  process.exit(1);
}

(async () => {
  // UTF8 on purpose: on Windows the default is WIN1252, which refuses the arrow and other characters the app writes into history notes (an environment problem, not an app bug).
  // It only applies when the data folder is first made; delete ../bma-local/pgdata to start again with it.
  const pg = new EmbeddedPostgres({ databaseDir: dataDir, user: "postgres", password, port, persistent: true, initdbFlags: ["--encoding=UTF8", "--locale=C"] });
  if (!fs.existsSync(path.join(dataDir, "PG_VERSION"))) await pg.initialise();
  await pg.start();
  try { await pg.createDatabase("bma"); } catch (e) { /* it already exists */ }
  console.log("READY. Use:  DATABASE_URL=postgres://postgres:" + password + "@127.0.0.1:" + port + "/bma");
  const stop = async () => { try { await pg.stop(); } finally { process.exit(0); } };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  setInterval(() => {}, 1 << 30);
})().catch((e) => { console.error("FAILED", e); process.exit(1); });
