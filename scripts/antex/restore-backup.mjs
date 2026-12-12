// Loads an Antex server backup (antex-backup-*.json.gz) into a database that has the ax_ tables.
//
//   node scripts/antex/restore-backup.mjs <backup file> <database url> [--replace]
//
// 1. Start the API once against the new, empty database so it creates the tables (it also loads the Antex masters).
// 2. Stop the API. Run this script. It refuses to run if any ax_ table already holds rows, unless you add --replace,
//    which empties every ax_ table first (the whole load is one transaction: if anything fails, nothing changes).
// 3. Start the API again.
// Needs the `pg` package: run it from artifacts/api-server (cd artifacts/api-server; node ../../scripts/antex/restore-backup.mjs ...) or set NODE_PATH.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createRequire } from "node:module";

const [file, url, flag] = process.argv.slice(2);
if (!file || !url) { console.error("Usage: node restore-backup.mjs <backup file> <database url> [--replace]"); process.exit(2); }
const require = createRequire(process.cwd() + "/");
const { Client } = require("pg");

const data = JSON.parse(gunzipSync(readFileSync(file)).toString("utf8"));
if (data.app !== "antex" || !data.tables) { console.error("That file is not an Antex backup."); process.exit(2); }

const c = new Client({ connectionString: url });
await c.connect();
try {
  const have = new Set((await c.query("SELECT tablename FROM pg_tables WHERE schemaname = current_schema() AND tablename LIKE 'ax\\_%'")).rows.map((r) => r.tablename));
  const missing = Object.keys(data.tables).filter((t) => !have.has(t));
  if (missing.length) throw new Error("These tables are not in the database yet (start the API once first): " + missing.join(", "));
  await c.query("BEGIN");
  const filled = [];
  for (const t of have) { const n = Number((await c.query('SELECT count(*)::int AS n FROM "' + t + '"')).rows[0].n); if (n) filled.push(t + " (" + n + ")"); }
  if (filled.length && flag !== "--replace") throw new Error("The database is not empty: " + filled.join(", ") + ". Use an empty database, or add --replace to empty it first.");
  if (filled.length) await c.query("TRUNCATE " + [...have].map((t) => '"' + t + '"').join(", ") + " RESTART IDENTITY");
  // Parents before children, so foreign keys hold while loading.
  const fk = (await c.query("SELECT conrelid::regclass::text AS child, confrelid::regclass::text AS parent FROM pg_constraint WHERE contype = 'f'")).rows.map((r) => [r.child.replace(/"/g, ""), r.parent.replace(/"/g, "")]);
  const order = []; const seen = new Set();
  const visit = (t) => { if (seen.has(t) || !(t in data.tables)) return; seen.add(t); for (const [ch, pa] of fk) if (ch === t && pa !== t) visit(pa); order.push(t); };
  Object.keys(data.tables).forEach(visit);
  let rows = 0;
  for (const t of order) {
    const list = data.tables[t];
    if (!list.length) continue;
    // jsonb_populate_recordset turns each JSON row back into the table's own column types.
    await c.query('INSERT INTO "' + t + '" SELECT * FROM jsonb_populate_recordset(null::"' + t + '", $1::jsonb)', [JSON.stringify(list)]);
    rows += list.length;
  }
  // Counters (SERIAL columns) continue after the highest restored id.
  const seqs = (await c.query("SELECT s.relname AS seq, t.relname AS tbl, a.attname AS col FROM pg_class s JOIN pg_depend d ON d.objid = s.oid AND d.deptype = 'a' JOIN pg_class t ON t.oid = d.refobjid JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = d.refobjsubid WHERE s.relkind = 'S' AND t.relname LIKE 'ax\\_%'")).rows;
  for (const s of seqs) await c.query('SELECT setval(\'"' + s.seq + '"\', greatest(1, (SELECT coalesce(max("' + s.col + '"), 0) FROM "' + s.tbl + '")))');
  await c.query("COMMIT");
  console.log("Restored " + rows + " rows into " + Object.keys(data.tables).length + " tables from a backup made " + data.exportedAt + ".");
} catch (e) {
  try { await c.query("ROLLBACK"); } catch { /* nothing open */ }
  console.error("Not restored: " + e.message); process.exitCode = 1;
} finally { await c.end(); }
