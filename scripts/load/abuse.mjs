#!/usr/bin/env node
// Sends awkward input to the API and fails on any 5xx (a crash or an unhandled error) or a leaked stack trace. Not an attack tool: it only looks for places where bad input is not turned into a clear 4xx.
//   API=http://localhost:8091 node scripts/load/abuse.mjs
const API = (process.env.API || "http://localhost:8080").replace(/\/$/, "") + "/api";
const GETS = ["/om/orders", "/om/orders?scope=bad&limit=-5&offset=abc", "/om/orders?q=%27%3B%20DROP%20TABLE%20orders%3B--", "/robot/day?date=not-a-date", "/robot/ext/dash?from=x&to=y", "/mgmt/today?role=nobody", "/reports/nope", "/purchasing/pos?status=%00",
  "/stock/valuation?asOf=zzz", "/workforce/minutes?from=2026-13-45&to=", "/utilities/summary?months=-1", "/utilities/summary?months=99999", "/safety/incidents?status=%27", "/chain/map", "/sop/month?months=abc", "/finance/invoices?limit=99999999", "/calls?status=%27%20OR%201%3D1", "/quality/reports/pareto?from=a&to=b", "/portal/orders", "/portal/orders/1e309?as=x"];
const BODIES = [{}, [], "text", null, { name: "x".repeat(200000) }, { id: "../../etc/passwd" }, { qty: "NaN", amount: -1e309, date: "2026-02-30" }, { description: "<script>alert(1)</script>", by: "x'; DROP TABLE orders;--" }];
const POSTS = ["/safety/incidents", "/safety/needles", "/utilities/meters", "/utilities/readings", "/utilities/waste", "/workforce/training", "/chain/delivered", "/chain/stages", "/calls", "/improve/ideas", "/improve/register", "/sop/projections", "/sop/penalties", "/purchasing/pos", "/finance/invoices", "/fg/shipments", "/trims/lots", "/cutting/sheets", "/maintenance/breakdowns", "/portal-admin/customers/x", "/robot/score", "/robot/downtime", "/app-settings", "/assistant/chat", "/backup/run-not-here"];
let bad = 0, n = 0;
const check = (label, r, text) => { n++; if (r.status >= 500 || /\bat\s+\S+\s+\(.*:\d+:\d+\)|node_modules|ECONN|stack/i.test(text.slice(0, 2000))) { bad++; console.log("BAD", r.status, label, text.slice(0, 160).replace(/\s+/g, " ")); } };
for (const g of GETS) { try { const r = await fetch(API + g); check("GET " + g, r, await r.text()); } catch (e) { bad++; console.log("BAD no answer", g, e.message); } }
for (const p of POSTS) for (const b of BODIES) for (const m of ["POST", "PUT"]) {
  try { const r = await fetch(API + p, { method: m, headers: { "Content-Type": "application/json" }, body: typeof b === "string" ? b : JSON.stringify(b) }); check(m + " " + p + " " + JSON.stringify(b).slice(0, 30), r, await r.text()); } catch (e) { bad++; console.log("BAD no answer", p, e.message); }
}
// malformed JSON and a body that is too large
for (const p of POSTS.slice(0, 6)) { const r = await fetch(API + p, { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"a":' }); check("malformed " + p, r, await r.text()); }
const big = await fetch(API + "/safety/incidents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ description: "x".repeat(7_000_000) }) }); check("7 MB body", big, await big.text());
const h = await fetch(API + "/healthz"); console.log(`${n} requests, ${bad} bad. Server still answering: ${h.status === 200}`); process.exit(bad || h.status !== 200 ? 1 : 0);
