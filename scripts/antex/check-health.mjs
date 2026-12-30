// "Does it all add up": each sum is broken by hand and must be named, then put back.
// AX_API=http://127.0.0.1:PORT DATABASE_URL=... AX_THROWAWAY=1 node scripts/antex/check-health.mjs   (a throwaway database)
import { createRequire } from "node:module";
import { utimesSync } from "node:fs";
import path from "node:path";
const pg = createRequire(new URL("../../artifacts/api-server/package.json", import.meta.url))("pg");
const B = (process.env.AX_API || "http://127.0.0.1:8091") + "/api/ax";
if (!process.env.AX_THROWAWAY) { console.log("FAIL run this only against a throwaway database (AX_THROWAWAY=1)"); process.exit(1); }
const db = new pg.Client({ connectionString: process.env.DATABASE_URL }); await db.connect();
const check = (name, good, seen = "") => console.log((good ? "ok   " : "FAIL ") + name + (seen ? " (" + seen + ")" : ""));
const call = async (method, p, body) => { const r = await fetch(B + p, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); return r.json(); };
const run = async () => Object.fromEntries((await call("POST", "/admin/health")).findings.map((f) => [f.key, f]));
const row = async (sql, args) => (await db.query(sql, args)).rows[0];
const KEYS = ["packed", "lines", "sent", "yarn", "places", "runs", "uptime", "backup"];

await call("POST", "/admin/backups/run");
const clean = await run();
check("on sample data every sum adds up", KEYS.every((k) => clean[k]?.ok), KEYS.filter((k) => !clean[k]?.ok).map((k) => k + ": " + clean[k]?.examples[0]?.text).join("; "));

async function broken(key, name, breakIt, mend, says) {
  const ran = await breakIt();
  if (ran === false) { check(name, false, "nothing in the sample data to break"); return; }
  const now = await run();
  check(name, !now[key].ok && now[key].examples.some((x) => says.test(x.text) && x.href.startsWith("/")), now[key].examples[0]?.text || "not named");
  check("and only that one", KEYS.filter((k) => k !== key).every((k) => now[k].ok), KEYS.filter((k) => !now[k].ok && k !== key).join(", "));
  await mend();
}

let x;
await broken("packed", "more packed than made is named", async () => {
  x = await row("SELECT j.id, j.produced_m, j.line_id FROM ax_jobs j JOIN ax_units u ON u.line_id = j.line_id AND u.status <> 'void' AND u.kind = 'unit' AND j.no = ANY(string_to_array(u.job_no, ', ')) WHERE j.kind = 'main' AND j.status = 'done' AND j.produced_m > 100 LIMIT 1"); if (!x) return false;
  await db.query("UPDATE ax_jobs SET produced_m = 1 WHERE id = $1", [x.id]);
}, () => db.query("UPDATE ax_jobs SET produced_m = $2 WHERE id = $1", [x.id, x.produced_m]), /packed/);

await broken("lines", "a line that no longer matches its jobs is named", async () => {
  x = await row("SELECT l.id, l.qty FROM ax_order_lines l JOIN ax_orders o ON o.id = l.order_id WHERE NOT l.cancelled AND l.closed_short_at IS NULL AND o.status <> 'cancelled' AND EXISTS (SELECT 1 FROM ax_jobs j WHERE j.line_id = l.id AND j.kind = 'main' AND j.status <> 'cancelled') AND NOT EXISTS (SELECT 1 FROM ax_jobs j WHERE j.line_id = l.id AND j.kind = 'main' AND j.status NOT IN ('draft','queued','planned','ready','cancelled')) LIMIT 1"); if (!x) return false;
  await db.query("UPDATE ax_order_lines SET qty = qty + 25 WHERE id = $1", [x.id]);
}, () => db.query("UPDATE ax_order_lines SET qty = $2 WHERE id = $1", [x.id, x.qty]), /ordered/);

await broken("sent", "a delivery note that differs from its packs is named", async () => {
  x = await row("SELECT l.id, l.qty FROM ax_dispatch_lines l JOIN ax_dispatches d ON d.id = l.dispatch_id WHERE d.cancelled_at IS NULL AND l.unit = 'm' AND d.warehouse = 'durban' AND d.kind = 'customer' AND EXISTS (SELECT 1 FROM ax_units u WHERE u.dispatch_id = d.id) LIMIT 1"); if (!x) return false;
  await db.query("UPDATE ax_dispatch_lines SET qty = qty + 40 WHERE id = $1", [x.id]);
}, () => db.query("UPDATE ax_dispatch_lines SET qty = $2 WHERE id = $1", [x.id, x.qty]), /scanned/);

await broken("yarn", "a yarn lot that disagrees with its history is named", async () => {
  x = await row("SELECT id, qty FROM ax_mat_lots ORDER BY id LIMIT 1"); if (!x) return false;
  await db.query("UPDATE ax_mat_lots SET qty = qty + 3 WHERE id = $1", [x.id]);
}, () => db.query("UPDATE ax_mat_lots SET qty = $2 WHERE id = $1", [x.id, x.qty]), /history says/);

await broken("places", "a stock place below nothing is named", async () => {
  x = await row("SELECT key FROM ax_warehouses WHERE mode = 'quantity' LIMIT 1"); if (!x) return false;
  await db.query("INSERT INTO ax_stock_moves (warehouse, product_code, qty, unit, kind, day, who) VALUES ($1, 'CHECK-CODE', -5, 'm', 'count', current_date, 'check')", [x.key]);
}, () => db.query("DELETE FROM ax_stock_moves WHERE product_code = 'CHECK-CODE'"), /more has left/);

await broken("runs", "a run left open on a finished job is named", async () => {
  x = await row("SELECT id FROM ax_jobs WHERE status = 'done' AND machine <> '' ORDER BY id LIMIT 1"); if (!x) return false;
  // started a minute ago, so that it does not also upset the uptime figures
  x = await row("INSERT INTO ax_runs (job_id, machine, started_at) SELECT id, machine, now() - interval '1 second' FROM ax_jobs WHERE id = $1 RETURNING id", [x.id]);
}, () => db.query("DELETE FROM ax_runs WHERE id = $1", [x.id]), /still open/);

await broken("uptime", "one head running two jobs at once is named", async () => {
  x = await row("SELECT r.machine, r.lane, r.started_at, r.job_id, (SELECT j.id FROM ax_jobs j WHERE j.id <> r.job_id AND j.status = 'done' ORDER BY j.id LIMIT 1) AS other FROM ax_runs r WHERE r.ended_at IS NOT NULL AND r.ended_at - r.started_at > interval '20 minutes' AND r.started_at > now() - interval '20 days' ORDER BY r.id LIMIT 1"); if (!x) return false;
  x = await row("INSERT INTO ax_runs (job_id, machine, lane, started_at, ended_at) VALUES ($1,$2,$3,$4::timestamptz, $4::timestamptz + interval '15 minutes') RETURNING id", [x.other, x.machine, x.lane, x.started_at]);
}, () => db.query("DELETE FROM ax_runs WHERE id = $1", [x.id]), /same head/);

const backups = await call("GET", "/admin/backups");
await broken("backup", "a backup more than a day old is named", async () => {
  const then = new Date(Date.now() - 40 * 3600e3);
  for (const f of backups.rows) utimesSync(path.join(backups.dir, f.name), then, then);
}, async () => { const now = new Date(); for (const f of backups.rows) utimesSync(path.join(backups.dir, f.name), now, now); }, /hours old/);

await db.query("UPDATE ax_mat_lots SET qty = qty + 1 WHERE id = (SELECT min(id) FROM ax_mat_lots)"); await run();
check("Home says so", (await call("GET", "/home")).health === 1);
check("the Health page shows the last run", (await call("GET", "/admin/health")).problems === 1);
await db.query("UPDATE ax_mat_lots SET qty = qty - 1 WHERE id = (SELECT min(id) FROM ax_mat_lots)"); await run();
check("and stops saying so once mended", (await call("GET", "/home")).health === 0);

const all = await call("GET", "/admin/export-all.json");
const tables = (await db.query("SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = current_schema() AND tablename LIKE 'ax\\_%'")).rows[0].n;
check("the download holds every table", Object.keys(all).length - 1 === tables, Object.keys(all).length - 1 + " of " + tables);
check("and no PIN or link hash", !/pin_hash|token_hash/.test(JSON.stringify(all)));
await db.end();
