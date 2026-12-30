#!/usr/bin/env node
/**
 * Restores a backup file made by the app (Settings, Backups) into a database.
 *
 *   DATABASE_URL=postgres://... node scripts/restore-backup.mjs path/to/bma-backup-....ndjson.gz --yes
 *
 * Steps: start the app once against the target database so it makes every table (it does this by itself when it starts), stop it, then run this.
 * It EMPTIES every table in the backup and loads the backup's rows in their place, so it asks for --yes and prints which database it is about to replace.
 * Then it moves each counter (serial numbers) past the highest number loaded, and checks every table has the number of rows the backup says.
 */
import fs from "node:fs";
import zlib from "node:zlib";
import readline from "node:readline";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(root, "artifacts", "api-server", "package.json"));
const { Pool } = require("pg");
const file = process.argv[2];
if (!file || !process.env.DATABASE_URL) { console.error("Usage: DATABASE_URL=postgres://... node scripts/restore-backup.mjs <backup.ndjson.gz> --yes"); process.exit(1); }
const u = new URL(process.env.DATABASE_URL);
console.log("Target database: " + u.hostname + u.pathname);
if (!process.argv.includes("--yes")) { console.error("This replaces the data in that database. Run again with --yes to go ahead."); process.exit(1); }

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const client = await pool.connect();
let manifest = null, batch = [], current = "", loaded = {}, expected = {}, end = null;
// json_populate_recordset ignores any key the target table has no column for, so a backup from a newer build would load "successfully" and quietly lose the new columns.
// The first row of each table is checked against the target table: any key without a column stops the restore (and, being one transaction, changes nothing).
const checked = new Set();
const checkColumns = async (t, row) => {
  if (checked.has(t)) return; checked.add(t);
  const have = new Set((await client.query("SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1", [t])).rows.map((r) => r.column_name));
  const extra = Object.keys(row).filter((k) => !have.has(k));
  if (extra.length) throw new Error("Table " + t + " has no column " + extra.join(", ") + " in the target database. The backup was made by a newer build: start that build once against the target first.");
};
const flush = async () => { if (!batch.length) return; await checkColumns(current, batch[0]); await client.query(`INSERT INTO "${current}" SELECT * FROM json_populate_recordset(null::"${current}", $1::json)`, [JSON.stringify(batch)]); loaded[current] = (loaded[current] || 0) + batch.length; batch = []; };
try {
  await client.query("BEGIN");
  // The reader is made here, right before it is used: made earlier it would start reading and lose the first lines.
  const rl = readline.createInterface({ input: fs.createReadStream(file).pipe(zlib.createGunzip()), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line) continue; const o = JSON.parse(line);
    if (o.manifest) {
      manifest = o.manifest;
      const have = new Set((await client.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")).rows.map((r) => r.tablename));
      // A table the app makes only when its module is first used may not exist yet: make it from the definition stored in the backup. The app adds indexes and links when it starts.
      for (const t of manifest.tables.filter((t) => !have.has(t))) { if (!manifest.ddl || !manifest.ddl[t]) throw new Error("Table " + t + " is not in the target database and the backup has no definition for it. Start the app once against the target first."); await client.query(manifest.ddl[t]); console.log("Made missing table " + t); }
      // Every migration the backup had must already be applied in the target, or the target is an older build than the one that made the backup.
      const targetMigrations = new Set((await client.query("SELECT id FROM schema_migrations").catch(() => ({ rows: [] }))).rows.map((r) => r.id));
      // 0001 to 0037 made the base system's tables, which Antex no longer creates: a backup from an older build still restores (its extra tables come from the definitions above).
      const missingMigrations = (manifest.migrations || []).filter((m) => !targetMigrations.has(m) && !/^00(0[1-9]|[12][0-9]|3[0-7])_/.test(m));
      if (missingMigrations.length) throw new Error("The target database has not applied " + missingMigrations.length + " migration(s) the backup had (" + missingMigrations.slice(0, 3).join(", ") + (missingMigrations.length > 3 ? ", ..." : "") + "). Start the newer build once against the target first. Nothing was changed.");
      await client.query("TRUNCATE " + manifest.tables.map((t) => '"' + t + '"').join(", ") + " RESTART IDENTITY CASCADE");
      console.log("Backup made " + manifest.createdAt + ", " + manifest.tables.length + " tables. Loading...");
    } else if (o.t) { if (o.t !== current) { await flush(); current = o.t; } batch.push(o.r); if (batch.length >= 1000) await flush(); }
    else if (o.done) { await flush(); expected[o.done] = o.rows; }
    else if (o.end) end = o.end;
  }
  await flush();
  if (!end) throw new Error("The file stops early: it is not a complete backup. Nothing was changed.");
  for (const t of manifest.tables) if ((loaded[t] || 0) !== (expected[t] || 0)) throw new Error("Table " + t + " loaded " + (loaded[t] || 0) + " rows but the backup says " + expected[t] + ". Nothing was changed.");
  // counters: move each serial column past the highest value loaded
  const cols = (await client.query("SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' AND column_default LIKE 'nextval(%'")).rows;
  for (const c of cols) { if (!manifest.tables.includes(c.table_name)) continue; await client.query(`SELECT setval(pg_get_serial_sequence('"${c.table_name}"', '${c.column_name}'), GREATEST(COALESCE((SELECT max("${c.column_name}") FROM "${c.table_name}"), 0), 1), (SELECT count(*) FROM "${c.table_name}") > 0)`); }
  await client.query("COMMIT");
  console.log("Restored " + end.rows + " rows into " + end.tables + " tables. Start the app again.");
} catch (e) {
  await client.query("ROLLBACK").catch(() => undefined); console.error("Restore failed and was rolled back" + (current ? " while loading " + current : "") + ": " + e.message); process.exitCode = 1;
} finally { client.release(); await pool.end(); }
