// Copies the fabric stores data from the Replit key-value store into the Postgres tables made by migration 0002_stores.
//
//   node scripts/migrate-kv-to-pg.mjs --dry-run              read the store, print what would be written, write nothing
//   node scripts/migrate-kv-to-pg.mjs                        copy what is not in Postgres yet (needs DATABASE_URL)
//   node scripts/migrate-kv-to-pg.mjs --overwrite            also replace records that already exist in Postgres
//   node scripts/migrate-kv-to-pg.mjs --from-file dump.json  read a JSON dump ({ "roll:ABC": {...}, ... }, the format
//                                                            scripts/backup.js writes) instead of the live store
//
// The live store only exists on Replit, so run it in the Replit Shell. The API must have started once on the new code, so
// that the tables exist. By default nothing already in Postgres is touched, which makes it safe to run twice and safe to
// run after the app has started taking new entries. Use --overwrite only to redo an import from scratch.

import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const args = process.argv.slice(2);
const DRY = args.includes("--dry-run");
const OVERWRITE = args.includes("--overwrite");
const fromFile = args.includes("--from-file") ? args[args.indexOf("--from-file") + 1] : "";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

// ---------------------------------------------------------------------------------------------------------------------
// Which key families go to which table. These column lists must match the `columns` functions in
// artifacts/api-server/src/lib/stores/*.ts; scripts/migrate-kv-to-pg.test.mjs checks that they do.
// ---------------------------------------------------------------------------------------------------------------------

const num = (v) => { if (v === null || v === undefined || v === "") return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const txt = (v) => (v === null || v === undefined ? null : String(v));
const ts = (v) => { if (!v) return null; const d = new Date(String(v)); return isNaN(d.getTime()) ? null : d.toISOString(); };

export const FAMILIES = [
  { prefix: "roll:", table: "rolls", counter: "roll", columns: (r) => ({
    roll_id: txt(r.rollId), type: txt(r.type), cat: txt(r.cat), colour: txt(r.colour), loc: txt(r.loc), supplier: txt(r.supplier),
    customer: txt(r.customer), po: txt(r.po), len: num(r.len), remain: num(r.remain),
    receiving_id: r.receivingId === undefined || r.receivingId === null ? null : String(r.receivingId),
    created_at: ts(r.createdAt), updated_at: ts(r.updatedAt) }) },
  { prefix: "history:", table: "roll_history", counter: "history", columns: (r) => ({
    roll_id: txt(r.rollId), type: txt(r.type), date_text: txt(r.date), qty: num(r.qty), balance: num(r.balance),
    operator: txt(r.operator), created_at: ts(r.createdAt) }) },
  { prefix: "receiving:", table: "receivings", counter: "receiving", columns: (r) => ({
    date_text: txt(r.date), supplier: txt(r.supplier), dn: txt(r.dn), po: txt(r.po), customer: txt(r.customer), mode: txt(r.mode),
    created_at: ts(r.createdAt) }) },
  { prefix: "delivery:", table: "deliveries", counter: "delivery", columns: (r) => ({
    ref: txt(r.ref), supplier: txt(r.supplier), dn: txt(r.dn), po: txt(r.po), customer: txt(r.customer), status: txt(r.status),
    expected_date: txt(r.expectedDate), created_at: ts(r.createdAt), updated_at: ts(r.updatedAt) }) },
  { prefix: "job:", table: "cut_sheets", counter: "job", columns: (r) => ({
    cut_no: txt(r.jobNo), order_no: txt(r.orderNo), customer: txt(r.customer), status: txt(r.status),
    created_at: ts(r.createdAt), updated_at: ts(r.updatedAt) }) },
  { prefix: "transfer:", table: "transfers", counter: "transfer", columns: (r) => ({
    roll_id: txt(r.rollId), date_text: txt(r.date), from_loc: txt(r.from ?? r.fromLoc), to_loc: txt(r.to ?? r.toLoc),
    created_at: ts(r.createdAt) }) },
  { prefix: "discrepancy:", table: "discrepancies", counter: "discrepancy", columns: (r) => ({
    roll_id: txt(r.rollId), status: txt(r.status), date_text: txt(r.date), created_at: ts(r.createdAt), resolved_at: ts(r.resolvedAt) }) },
  { prefix: "claim:", table: "claims", counter: "claim", columns: (r) => ({
    supplier: txt(r.supplier), kind: txt(r.kind), date_text: txt(r.date), created_at: ts(r.createdAt) }) },
];

// Reads a key list and values from a live Replit store, or from a JSON dump.
async function readAll() {
  if (fromFile) {
    const dump = JSON.parse(readFileSync(fromFile, "utf8"));
    return new Map(Object.entries(dump));
  }
  let Database;
  try { Database = require("@replit/database"); } catch {
    throw new Error("@replit/database is not installed here. Run this on Replit, or pass --from-file with a dump from scripts/backup.js.");
  }
  const db = new Database();
  const raw = await db.list("");
  const keys = Array.isArray(raw) ? raw : Object.keys(raw ?? {});
  const out = new Map();
  for (let i = 0; i < keys.length; i += 50) {
    const batch = keys.slice(i, i + 50);
    const vals = await Promise.all(batch.map((k) => db.get(k)));
    batch.forEach((k, j) => { if (vals[j] != null) out.set(k, vals[j]); });
  }
  return out;
}

// Splits the store into rows per table, and reports what could not be placed. Pure: no database, so it is testable.
export function plan(store) {
  const tables = new Map(FAMILIES.map((f) => [f.table, []]));
  const prices = [];
  const settings = [];
  const counters = new Map();
  const skipped = [];
  const unknown = [];

  for (const [key, valueRaw] of store) {
    if (key.startsWith("counter:")) { const n = num(valueRaw); if (n !== null) counters.set(key.slice(8), n); continue; }
    if (key.startsWith("settings:")) { settings.push({ key: key.slice(9), data: valueRaw }); continue; }
    if (key.startsWith("price:")) {
      const v = valueRaw && typeof valueRaw === "object" ? valueRaw : {};
      if (!v.fabricType) { skipped.push({ key, why: "no fabricType" }); continue; }
      prices.push(v); continue;
    }
    const fam = FAMILIES.find((f) => key.startsWith(f.prefix));
    if (!fam) { unknown.push(key); continue; }
    const rec = valueRaw && typeof valueRaw === "object" ? valueRaw : null;
    if (!rec) { skipped.push({ key, why: "not a record" }); continue; }
    // The id is inside the record; the key's tail is the fallback (history, receiving ... are keyed by id).
    let id = num(rec.id);
    if (id === null && fam.prefix !== "roll:") id = num(key.slice(fam.prefix.length));
    if (id === null || !Number.isInteger(id)) { skipped.push({ key, why: "no numeric id" }); continue; }
    tables.get(fam.table).push({ fam, rec: { ...rec, id } });
  }

  // Two rolls cannot share a roll id (the table forbids it); keep the one with the higher id and say so.
  const rolls = tables.get("rolls");
  const seen = new Map();
  for (const row of rolls) {
    const rid = row.rec.rollId;
    if (seen.has(rid)) {
      const prev = seen.get(rid);
      const [keep, drop] = prev.rec.id >= row.rec.id ? [prev, row] : [row, prev];
      seen.set(rid, keep);
      drop.dropped = true;
      skipped.push({ key: "roll:" + rid + " (id " + drop.rec.id + ")", why: "duplicate roll id" });
    } else seen.set(rid, row);
  }
  tables.set("rolls", rolls.filter((r) => !r.dropped));

  // Next number per family: the stored counter, or the highest id used if that is higher (or the counter is missing).
  const nextCounters = new Map();
  for (const f of FAMILIES) {
    const maxId = Math.max(0, ...tables.get(f.table).map((r) => r.rec.id));
    nextCounters.set(f.counter, Math.max(counters.get(f.counter) ?? 0, maxId));
  }
  return { tables, prices, settings, nextCounters, skipped, unknown };
}

function report(p, written) {
  const line = (name, n, w) => console.log("  " + name.padEnd(16) + String(n).padStart(6) + (w ? "   written " + String(w.added).padStart(6) + "   already there " + String(w.existing).padStart(6) : ""));
  console.log("Family counts (read from the store" + (written ? ", and what went into Postgres" : "") + "):");
  for (const f of FAMILIES) line(f.table, p.tables.get(f.table).length, written && written[f.table]);
  line("fabric_prices", p.prices.length, written && written.fabric_prices);
  line("stores_settings", p.settings.length, written && written.stores_settings);
  console.log("Counters: " + [...p.nextCounters].map(([k, v]) => k + "=" + v).join(", "));
  if (p.skipped.length) { console.log("Skipped " + p.skipped.length + ":"); for (const s of p.skipped.slice(0, 20)) console.log("  " + s.key + ": " + s.why); }
  if (p.unknown.length) { console.log("Keys in no known family (NOT copied) " + p.unknown.length + ":"); for (const k of p.unknown.slice(0, 20)) console.log("  " + k); }
}

async function write(p) {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const { Pool } = createRequire(path.join(root, "artifacts/api-server/package.json"))("pg");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const written = {};
  const client = await pool.connect();
  try {
    const have = (await client.query("SELECT to_regclass('rolls') AS t, to_regclass('id_counters') AS c")).rows[0];
    if (!have.t || !have.c) throw new Error("The stores tables are not there yet. Start the API once on the new code (it applies migration 0002_stores), then run this again.");
    await client.query("BEGIN");
    const conflict = (key, cols) => OVERWRITE ? " ON CONFLICT (" + key + ") DO UPDATE SET " + cols.map((c) => c + " = EXCLUDED." + c).join(", ") : " ON CONFLICT DO NOTHING";

    for (const f of FAMILIES) {
      let added = 0, existing = 0;
      for (const { rec } of p.tables.get(f.table)) {
        const cols = f.columns(rec);
        // created_at stays at its default when the record has none.
        const names = Object.keys(cols).filter((k) => !(k === "created_at" && cols[k] === null));
        const all = ["id", "data", ...names];
        const marks = all.map((_, i) => (i === 1 ? "$2::jsonb" : "$" + (i + 1)));
        const text = "INSERT INTO " + f.table + " (" + all.join(", ") + ") VALUES (" + marks.join(", ") + ")" + conflict("id", all.slice(1)) + " RETURNING (xmax = 0) AS inserted";
        const r = await client.query(text, [rec.id, JSON.stringify(rec), ...names.map((k) => cols[k])]);
        if (r.rowCount && r.rows[0].inserted) added++; else existing++;
      }
      written[f.table] = { added, existing };
    }
    let added = 0, existing = 0;
    for (const v of p.prices) {
      const r = await client.query(
        "INSERT INTO fabric_prices (fabric_type, price_per_metre, garment_type, data) VALUES ($1,$2,$3,$4::jsonb)" +
          conflict("fabric_type", ["price_per_metre", "garment_type", "data"]) + " RETURNING (xmax = 0) AS inserted",
        [v.fabricType, num(v.pricePerMetre), txt(v.garmentType), JSON.stringify(v)]);
      if (r.rowCount && r.rows[0].inserted) added++; else existing++;
    }
    written.fabric_prices = { added, existing };
    added = 0; existing = 0;
    for (const s of p.settings) {
      const r = await client.query(
        "INSERT INTO stores_settings (key, data) VALUES ($1, $2::jsonb)" + conflict("key", ["data"]) + " RETURNING (xmax = 0) AS inserted",
        [s.key, JSON.stringify(s.data === undefined ? null : s.data)]);
      if (r.rowCount && r.rows[0].inserted) added++; else existing++;
    }
    written.stores_settings = { added, existing };

    // Numbers never go down: the counter ends at the higher of what is in Postgres and what the store had.
    for (const [name, value] of p.nextCounters) {
      await client.query(
        "INSERT INTO id_counters (name, value) VALUES ($1, $2) ON CONFLICT (name) DO UPDATE SET value = GREATEST(id_counters.value, EXCLUDED.value)",
        [name, value]);
    }

    // Places inside the warehouses, from where the rolls sit now. Rolls still carry the place as text.
    await client.query(
      "INSERT INTO locations (id, warehouse_id, code, name, kind) " +
        "SELECT DISTINCT (CASE WHEN upper(data->>'storageLoc') = 'QUARANTINE' THEN 'QUAR' ELSE 'MAIN' END) || ':' || (data->>'storageLoc'), " +
        "(CASE WHEN upper(data->>'storageLoc') = 'QUARANTINE' THEN 'QUAR' ELSE 'MAIN' END), data->>'storageLoc', data->>'storageLoc', 'bin' " +
        "FROM rolls WHERE coalesce(data->>'storageLoc', '') <> '' ON CONFLICT DO NOTHING");
    // The masters backfill (customers, vendors, styles from existing data) runs once at start-up. Vendors come from the rolls and
    // receivings that were only just copied in, so let it run again at the next start; it finds before it makes, so it is safe.
    const bf = (await client.query("SELECT to_regclass('masters_backfill') AS t")).rows[0];
    if (bf.t) await client.query("DELETE FROM masters_backfill WHERE name = 'customers_styles_v1'");
    await client.query("COMMIT");
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* keep the first error */ }
    throw e;
  } finally {
    client.release();
    await pool.end();
  }
  return written;
}

async function main() {
  console.log((DRY ? "DRY RUN (nothing is written). " : "") + "Reading " + (fromFile ? fromFile : "the Replit key-value store") + " ...");
  const store = await readAll();
  console.log(store.size + " keys read.");
  const p = plan(store);
  if (DRY) { report(p, null); console.log("\nDry run finished. Run without --dry-run to copy."); return; }
  const written = await write(p);
  report(p, written);
  console.log("\nDone. " + (OVERWRITE ? "Existing records were replaced." : "Records already in Postgres were left alone."));
}

// Run only when started from the command line, so the test can import plan() and FAMILIES.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error("FAILED: " + (e && e.message ? e.message : e)); process.exit(1); });
}
