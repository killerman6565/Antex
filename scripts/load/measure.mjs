#!/usr/bin/env node
/**
 * Measures the screens that matter: server time, database queries per request (the X-DB-Queries header the API sets outside production, or when DB_STATS=1) and payload size,
 * and fails when a screen goes over its budget.
 *
 *   API=http://localhost:8091 node scripts/load/measure.mjs            (prints the table, exits 1 when a budget is broken)
 *   API=... node scripts/load/measure.mjs --json                       (machine readable)
 *
 * Budgets: no screen over 30 queries (Today pages 15; the planner and management pages are higher until the daily facts are stored, round R4, when they come down to 10), floor screens under 300 ms server time and reports under 1000 ms, measured on the machine the API runs on.
 * Run it again at the end of every phase; docs/PERFORMANCE.md keeps the latest table.
 */
const API = (process.env.API || "http://localhost:8080").replace(/\/$/, "") + "/api";
const today = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);
const from = new Date(Date.now() - 90 * 86400e3).toISOString().slice(0, 10);
// [path, max queries, max ms]
const SCREENS = [
  ["/mgmt/today?role=planner", 35, 450], ["/mgmt/today?role=management", 60, 450], ["/mgmt/today?role=buyer", 15, 300], ["/mgmt/today?role=supervisor", 15, 300], ["/mgmt/today?role=finance", 15, 300],
  ["/mgmt/health", 30, 600], ["/om/jobs-at-risk", 30, 400], ["/om/jobs/3/summary", 30, 300], ["/purchasing/requirements", 30, 400],
  ["/finance/aftercost/variance", 30, 600], ["/finance/aftercost/jobs/3", 30, 300], ["/om/orders", 10, 300], ["/robot/config", 5, 150], ["/robot/day?date=" + today, 8, 150],
  ["/robot/ext/dash?from=" + from + "&to=" + today, 8, 300], ["/robot/ext/plan", 8, 300], ["/ref", 10, 200], ["/plm/styles", 8, 300], ["/finance/invoices", 8, 300],
  ["/workforce/critical-skills", 8, 300], ["/workforce/training", 12, 400], ["/workforce/induction", 10, 400], ["/workforce/minutes", 8, 400], ["/safety/summary", 8, 200], ["/safety/incidents", 4, 200],
  ["/utilities/summary", 12, 500], ["/utilities/waste", 4, 200], ["/sop/month?months=6", 20, 500], ["/sop/plan-vs-actual?weeks=6", 12, 400], ["/sop/projections", 6, 200], ["/sop/ccc?months=6", 12, 400],
  ["/improve/boards/site", 25, 500], ["/portal-admin/customers", 4, 200], ["/calls/count", 3, 100],
  ["/chain/map", 40, 1500], ["/assistant/status", 6, 150], ["/backup/list", 3, 150],
  ["/maintenance/machines", 8, 300], ["/cutting/sheets", 8, 300], ["/fg/stock", 8, 300], ["/stock/valuation", 12, 400], ["/reports", 8, 150],
];
const json = process.argv.includes("--json");
let bad = 0; const rows = [];
for (const [path, maxQ, maxMs] of SCREENS) {
  const t0 = performance.now();
  let status = 0, q = null, kb = 0;
  try { const r = await fetch(API + path); const b = await r.arrayBuffer(); status = r.status; q = r.headers.get("x-db-queries"); kb = Math.round(b.byteLength / 102.4) / 10; } catch { status = 0; }
  const ms = Math.round(performance.now() - t0);
  const qn = q === null ? null : Number(q);
  const over = status !== 200 || (qn !== null && qn > maxQ) || ms > maxMs;
  if (over) bad++;
  rows.push({ path: path.replace(/\?.*/, ""), status, queries: qn, maxQ, ms, maxMs, kb, over });
}
if (json) console.log(JSON.stringify(rows, null, 1));
else {
  console.log("status  ms (max)   queries (max)   kB   screen");
  for (const r of rows) console.log(String(r.status).padEnd(7), (r.ms + " (" + r.maxMs + ")").padEnd(10), (String(r.queries) + " (" + r.maxQ + ")").padEnd(15), String(r.kb).padStart(5), " ", r.path, r.over ? "  <-- OVER BUDGET" : "");
  console.log(bad ? bad + " screen(s) over budget" : "All " + rows.length + " screens within budget");
  if (rows.some((r) => r.queries === null)) console.log("(No query counts: start the API with DB_STATS=1 or outside production.)");
}
process.exit(bad ? 1 : 0);
