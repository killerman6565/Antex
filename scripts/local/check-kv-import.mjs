// Tests scripts/migrate-kv-to-pg.mjs without Replit.
//
//   SOURCE_URL=postgres://.../bma SCRATCH_URL=postgres://.../bma_mig node scripts/local/check-kv-import.mjs
//
// SOURCE_URL is a database the API has already filled (for example after node scripts/seed-demo.mjs mms). SCRATCH_URL is an
// empty database. The check turns every stores row in the source back into the key-value keys the old store held, runs the
// migration script on that dump (dry run, real, again, and with --overwrite), and compares every column of every row in the
// scratch database with the source. If the script's column mapping differed from the API's, the comparison would show it.

import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const { Pool } = createRequire(path.join(root, "artifacts/api-server/package.json"))("pg");
const SOURCE = process.env.SOURCE_URL, SCRATCH = process.env.SCRATCH_URL;
if (!SOURCE || !SCRATCH) { console.error("Set SOURCE_URL and SCRATCH_URL"); process.exit(2); }

const src = new Pool({ connectionString: SOURCE }), dst = new Pool({ connectionString: SCRATCH });
const TABLES = [
  ["rolls", "roll:", (r) => r.data.rollId, "id"], ["roll_history", "history:", (r) => r.id, "id"], ["receivings", "receiving:", (r) => r.id, "id"],
  ["deliveries", "delivery:", (r) => r.id, "id"], ["cut_sheets", "job:", (r) => r.id, "id"], ["transfers", "transfer:", (r) => r.id, "id"],
  ["discrepancies", "discrepancy:", (r) => r.id, "id"], ["claims", "claim:", (r) => r.id, "id"],
];

// 1. the source, as key-value keys
const dump = {};
const sourceCounts = {};
for (const [table, prefix, keyOf] of TABLES) {
  const rows = (await src.query("SELECT * FROM " + table + " ORDER BY id")).rows;
  sourceCounts[table] = rows.length;
  for (const r of rows) dump[prefix + keyOf(r)] = r.data;
}
const prices = (await src.query("SELECT * FROM fabric_prices")).rows; sourceCounts.fabric_prices = prices.length;
for (const r of prices) dump["price:" + r.fabric_type] = r.data;
const sets = (await src.query("SELECT * FROM stores_settings")).rows; sourceCounts.stores_settings = sets.length;
for (const r of sets) dump["settings:" + r.key] = r.data;
for (const r of (await src.query("SELECT * FROM id_counters")).rows) dump["counter:" + r.name] = Number(r.value);
// A few keys that must be reported, not copied or lost silently.
dump["mystery:1"] = { a: 1 };
dump["history:bad"] = "not a record";
const file = path.join(mkdtempSync(path.join(tmpdir(), "kvdump-")), "dump.json");
writeFileSync(file, JSON.stringify(dump));
console.log("Source counts:", JSON.stringify(sourceCounts));
assert.ok(Object.values(sourceCounts).every((n) => n > 0), "every family needs at least one row in the source, so the comparison covers it");

// 2. an empty scratch database with the stores tables
await dst.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
await dst.query(readFileSync(path.join(root, "artifacts/api-server/migrations/0002_stores.sql"), "utf8"));
await dst.query(readFileSync(path.join(root, "artifacts/api-server/migrations/0003_masters.sql"), "utf8"));
await dst.query("INSERT INTO masters_backfill (name) VALUES ('customers_styles_v1')"); // an import must clear this so vendors are picked up at the next start

const run = (...a) => execFileSync("node", [path.join(root, "scripts/migrate-kv-to-pg.mjs"), "--from-file", file, ...a], { env: { ...process.env, DATABASE_URL: SCRATCH }, encoding: "utf8" });

const dry = run("--dry-run");
assert.match(dry, /Keys in no known family/); assert.match(dry, /mystery:1/); assert.match(dry, /history:bad/);
assert.equal((await dst.query("SELECT count(*)::int AS n FROM rolls")).rows[0].n, 0, "a dry run must write nothing");
console.log("dry run ok: wrote nothing, reported the unknown and the bad key");

const first = run();
for (const [table] of TABLES) assert.match(first, new RegExp(table.padEnd(16) + "\\s+" + sourceCounts[table] + "\\s+written\\s+" + sourceCounts[table] + "\\s"), table + " first run");
console.log("first run ok: every row written");
assert.equal((await dst.query("SELECT count(*)::int AS n FROM masters_backfill WHERE name = 'customers_styles_v1'")).rows[0].n, 0, "the import must clear the masters backfill flag");
console.log("backfill flag cleared by the import ok");

const second = run();
for (const [table] of TABLES) assert.match(second, new RegExp(table.padEnd(16) + "\\s+" + sourceCounts[table] + "\\s+written\\s+0\\s"), table + " second run");
console.log("second run ok: nothing written twice");

// Change a row in the scratch database, check that the default run leaves it alone and --overwrite puts it back.
await dst.query("UPDATE rolls SET data = jsonb_set(data, '{notes}', '\"CHANGED\"') WHERE id = (SELECT min(id) FROM rolls)");
run();
assert.equal((await dst.query("SELECT data->>'notes' AS n FROM rolls ORDER BY id LIMIT 1")).rows[0].n, "CHANGED", "default run must not overwrite");
const over = run("--overwrite");
assert.match(over, /rolls\s+\d+\s+written\s+0\s/);
assert.notEqual((await dst.query("SELECT data->>'notes' AS n FROM rolls ORDER BY id LIMIT 1")).rows[0].n, "CHANGED", "--overwrite must restore it");
console.log("overwrite ok: default run left a changed row alone, --overwrite restored it");

// 3. every column of every row equals the source
for (const [table] of TABLES) {
  const a = (await src.query("SELECT * FROM " + table + " ORDER BY id")).rows;
  const b = (await dst.query("SELECT * FROM " + table + " ORDER BY id")).rows;
  assert.deepEqual(b, a, table + ": rows differ between the API's writes and the import");
}
for (const [table, key] of [["fabric_prices", "fabric_type"], ["stores_settings", "key"]]) {
  const strip = (rows) => rows.map(({ updated_at, ...r }) => r);
  assert.deepEqual(strip((await dst.query("SELECT * FROM " + table + " ORDER BY " + key)).rows), strip((await src.query("SELECT * FROM " + table + " ORDER BY " + key)).rows), table);
}
const sc = (await src.query("SELECT * FROM id_counters ORDER BY name")).rows, dc = (await dst.query("SELECT * FROM id_counters ORDER BY name")).rows;
assert.deepEqual(dc, sc, "counters");
console.log("columns ok: all " + TABLES.length + " tables, prices, settings and counters are identical to what the API wrote");
const locs = (await dst.query("SELECT count(*)::int AS n FROM locations")).rows[0].n;
console.log("locations filled from rolls: " + locs);
await src.end(); await dst.end();
console.log("\nALL CHECKS PASSED");
