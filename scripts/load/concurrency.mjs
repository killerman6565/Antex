#!/usr/bin/env node
// A morning on a big site, replayed: many sessions at once, each doing what its role does. Finds pool, lock and slow-query problems that one request at a time never shows.
//   API=http://localhost:8091 node scripts/load/concurrency.mjs [--sessions 200] [--seconds 40]
// Roles: a supervisor per line scores the hour, reads the board and Today (30 lines); planners and merchandisers read jobs and the planning board; a TV polls the board.
// Prints requests, errors, and p50/p95/max per kind. Exits 1 on any error or when the p95 of a read goes over 1.5 seconds.
const API = (process.env.API || "http://localhost:8080").replace(/\/$/, "") + "/api";
const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? Number(process.argv[i + 1]) : d; };
const SESSIONS = arg("sessions", 200), SECONDS = arg("seconds", 40);
const today = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);
const LINE_IDS = (await (await fetch(API + "/robot/config")).json()).lines.map((l) => l.id);
if (!LINE_IDS.length) { console.error("The robot has no lines"); process.exit(1); }
const stats = new Map(); let errors = 0;
const rec = (k, ms, ok) => { const s = stats.get(k) || { ms: [], bad: 0 }; s.ms.push(ms); if (!ok) { s.bad++; errors++; } stats.set(k, s); };
async function hit(kind, path, init) {
  const t0 = performance.now();
  try { const r = await fetch(API + path, init); await r.arrayBuffer(); rec(kind, performance.now() - t0, r.status < 400); } catch { rec(kind, performance.now() - t0, false); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const end = Date.now() + SECONDS * 1000;
async function supervisor(i) {
  const line = LINE_IDS[i % LINE_IDS.length];
  await sleep(Math.random() * 3000);
  while (Date.now() < end) {
    await hit("board", "/robot/day?date=" + today);
    await hit("score (write)", "/robot/score", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date: today, lineId: line, slotId: "s" + (1 + Math.floor(Math.random() * 9)), value: 90 + Math.floor(Math.random() * 40) }) });
    await hit("today", "/mgmt/today?role=supervisor");
    await sleep(4000 + Math.random() * 4000);
  }
}
async function office() {
  await sleep(Math.random() * 3000);
  while (Date.now() < end) {
    await hit("jobs list", "/om/orders?scope=recent");
    await hit("jobs at risk", "/om/jobs-at-risk");
    await hit("health", "/mgmt/health");
    await hit("planning", "/robot/ext/plan");
    await hit("reports", "/reports");
    await sleep(3000 + Math.random() * 3000);
  }
}
async function tv() { while (Date.now() < end) { await hit("tv feed", "/robot/ext/dash?from=" + today + "&to=" + today); await sleep(5000); } }
const jobs = [];
for (let i = 0; i < SESSIONS; i++) jobs.push(i % 8 === 0 ? office() : i % 40 === 1 ? tv() : supervisor(i));
await Promise.all(jobs);
const q = (a, p) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))];
let slow = false;
console.log("kind".padEnd(16), "n".padStart(6), "p50".padStart(7), "p95".padStart(7), "max".padStart(7), "errors".padStart(7));
for (const [k, s] of stats) { const p95 = q(s.ms, 0.95); if (!k.includes("write") && p95 > 1500) slow = true; console.log(k.padEnd(16), String(s.ms.length).padStart(6), String(Math.round(q(s.ms, 0.5))).padStart(7), String(Math.round(p95)).padStart(7), String(Math.round(Math.max(...s.ms))).padStart(7), String(s.bad).padStart(7)); }
console.log(errors ? errors + " errors" : "no errors", slow ? "| a read is slower than 1.5 s at p95" : "");
process.exit(errors || slow ? 1 : 0);
