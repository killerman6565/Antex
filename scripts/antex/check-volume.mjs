// One year on: every read the screens make, on two years of made-up work, stays quick and small.
// AX_API=http://127.0.0.1:PORT DATABASE_URL=... AX_THROWAWAY=1 node scripts/antex/check-volume.mjs   (a throwaway database with the sample in it)
// check-all runs this one on its own, so that the other checks do not slow its timings.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { axRoutes } from "./lib-routes.mjs";
const pg = createRequire(new URL("../../artifacts/api-server/package.json", import.meta.url))("pg");
const B = (process.env.AX_API || "http://127.0.0.1:8091") + "/api/ax";
if (!process.env.AX_THROWAWAY) { console.log("FAIL run this only against a throwaway database (AX_THROWAWAY=1)"); process.exit(1); }
const SLOW_MS = Number(process.env.AX_SLOW_MS || 500), BIG = 40 * 1024;
const check = (name, good, seen = "") => console.log((good ? "ok   " : "FAIL ") + name + (seen ? " (" + seen + ")" : ""));
const db = new pg.Client({ connectionString: process.env.DATABASE_URL }); await db.connect();
if (!(await db.query("SELECT 1 FROM ax_orders WHERE no LIKE 'V-%' LIMIT 1")).rows.length) {
  await db.query(readFileSync(new URL("./volume.sql", import.meta.url), "utf8"));
  await db.query("VACUUM ANALYZE"); // what the database does by itself overnight
}
const count = async (t) => (await db.query("SELECT count(*)::int AS n FROM " + t)).rows[0].n;
check("two years of work is in", (await count("ax_orders")) > 4800 && (await count("ax_units")) > 60000, (await count("ax_orders")) + " orders, " + (await count("ax_units")) + " packs");

const one = async (sql) => (await db.query(sql)).rows[0]?.v;
const ids = { order: await one("SELECT id AS v FROM ax_orders WHERE no LIKE 'V-%' ORDER BY id DESC LIMIT 1"), job: await one("SELECT id AS v FROM ax_jobs WHERE no LIKE 'VJ-%' ORDER BY id DESC LIMIT 1"),
  machine: await one("SELECT code AS v FROM ax_machines WHERE kind = 'production' ORDER BY sort LIMIT 1") };
// every read without something to fill in, plus the ones a page opens for one record
const reads = [...new Set([...axRoutes().filter((r) => r.method === "GET" && !r.path.includes(":") && !r.path.startsWith("/admin") && r.path !== "/batch").map((r) => r.path), "/home",
  "/orders?status=open&limit=50&parts=1&withTotal=1", "/orders?status=dispatched&limit=50&parts=1&withTotal=1", "/orders?status=open&late=1&limit=50", "/orders?q=V-12&limit=50",
  "/floor/machines?dept=knitting", "/dispatch?limit=60", "/reports/overproduction?lines=0",
  "/orders/" + ids.order, "/plan/jobs/" + ids.job + "/card", "/floor/machines/" + ids.machine, "/costing/jobs/" + ids.job])];
// files and things that change as they are read have their own checks
const NOT_LISTS = /^\/(files|public)\b/;
const slow = [], big = [], failed = [], chatty = []; let worst = ["", 0], biggest = ["", 0], most = ["", 0];
// a hosted database answers each round trip some milliseconds late, so a read that asks it hundreds of questions is slow there however quick it is here
const TRIPS = 160;
for (const p of reads.filter((x) => !NOT_LISTS.test(x))) {
  let ms = Infinity, size = 0, status = 0, trips = 0;
  for (let i = 0; i < 2 && ms > SLOW_MS; i++) { // one more go for a read that was unlucky
    const t = Date.now(); const r = await fetch(B + p); const text = await r.text(); ms = Math.min(ms, Date.now() - t); size = text.length; status = r.status; trips = Number(r.headers.get("x-db-queries") || 0);
  }
  if (status >= 500) failed.push(p + " " + status);
  if (ms > SLOW_MS) slow.push(p + " " + ms + " ms");
  if (size > BIG) big.push(p + " " + Math.round(size / 1024) + " kB");
  if (ms > worst[1]) worst = [p, ms]; if (size > biggest[1]) biggest = [p, size];
  if (trips > TRIPS) chatty.push(p + " " + trips); if (trips > most[1]) most = [p, trips];
}
check("no read fails", !failed.length, failed.slice(0, 6).join(", ") || reads.length + " reads");
check("every read answers within " + SLOW_MS + " ms", !slow.length, slow.slice(0, 8).join(", ") || "slowest " + worst[0] + " " + worst[1] + " ms");
check("no list is over 40 kB", !big.length, big.slice(0, 8).join(", ") || "largest " + biggest[0] + " " + Math.round(biggest[1] / 1024) + " kB");
check("no read asks the database more than " + TRIPS + " questions", !chatty.length, chatty.slice(0, 8).join(", ") || "most " + most[0] + " " + most[1]);
await db.end();
