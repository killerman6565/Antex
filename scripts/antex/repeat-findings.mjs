// Repeats the faults in docs/next/01_FINDINGS.md against a THROWAWAY copy and says STILL THERE or GONE for each. Run it before a package (watch it fail) and after (watch it go).
// It writes orders, jobs, packs and settings, so it refuses to run unless AX_THROWAWAY=1 is set. Never point it at a database with real work in it.
//   AX_THROWAWAY=1 AX_API=http://127.0.0.1:8091 DATABASE_URL=postgres://... node scripts/antex/repeat-findings.mjs [F01 F07 ...]
import { createRequire } from "node:module";
if (process.env.AX_THROWAWAY !== "1") { console.error("Set AX_THROWAWAY=1 to say this database may be written to."); process.exit(2); }
const pg = createRequire(new URL("../../artifacts/api-server/package.json", import.meta.url))("pg");
const db = new pg.Client({ connectionString: process.env.DATABASE_URL }); await db.connect();
const API = (process.env.AX_API || "http://127.0.0.1:8091") + "/api/ax";
const q = async (s, p = []) => (await db.query(s, p)).rows;
const one = async (s, p) => (await q(s, p))[0] || {};
const call = async (m, path, body) => { const r = await fetch(API + path, { method: m, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j }; };
const get = async (p) => (await call("GET", p)).j;
const run = Date.now().toString(36); let n = 0; const code = (await get("/lookups")); const pk = code.packaging.find((x) => !x.canHold).key;
const op = "T Tester";
const products = async (dept, k) => (await q("SELECT code FROM ax_products p WHERE dept = $1 AND active IS NOT FALSE AND NOT EXISTS (SELECT 1 FROM ax_jobs j WHERE j.product_code = p.code) ORDER BY code LIMIT $2", [dept, k]).catch(() => q("SELECT code FROM ax_products p WHERE dept = $1 AND NOT EXISTS (SELECT 1 FROM ax_jobs j WHERE j.product_code = p.code) ORDER BY code LIMIT $2", [dept, k]))).map((x) => x.code);
const pool = await products("knitting", 40); const nextProduct = () => pool.shift();
// the sample keeps most machines busy, and these replays need free knitting machines (this database is thrown away)
await q("UPDATE ax_runs SET ended_at = now(), end_kind = 'finished' WHERE ended_at IS NULL AND job_id IN (SELECT id FROM ax_jobs WHERE dept = 'knitting' AND created_by = 'sample')");
await q("UPDATE ax_stops SET ended_at = now() WHERE ended_at IS NULL AND dept = 'knitting'");
await q("UPDATE ax_jobs SET status = 'done', actual_end = coalesce(actual_end, now()) WHERE dept = 'knitting' AND created_by = 'sample' AND status NOT IN ('done','cancelled')");
await q("DELETE FROM ax_changeovers WHERE first_good_at IS NULL AND dept = 'knitting'");
const machine = async () => (await one("SELECT code FROM ax_machines m WHERE dept = 'knitting' AND kind = 'production' AND active AND status <> 'down' AND NOT EXISTS (SELECT 1 FROM ax_jobs j WHERE j.machine = m.code AND j.status NOT IN ('done','cancelled')) AND NOT EXISTS (SELECT 1 FROM ax_stops s WHERE s.machine = m.code AND s.ended_at IS NULL) AND NOT EXISTS (SELECT 1 FROM ax_blocks b WHERE b.machine = m.code AND b.ends_at > now()) ORDER BY sort LIMIT 1")).code;
/** An order with one line, its job on a machine, and (when `made` is given) that many metres booked on it. */
async function job({ product = nextProduct(), qty = 1000, due = "2027-06-30", made = 0, place = true, dept } = {}) {
  const o = (await call("POST", "/orders", { customer: "Sample customer A", po: "RF" + run + ++n, due, lines: [{ productCode: product, qty }] })).j;
  const j = await one("SELECT id, line_id, no FROM ax_jobs WHERE order_id = $1 AND kind = 'main' ORDER BY id LIMIT 1", [o.id]); const r = { order: o.id, id: j.id, line: j.line_id, product, dept };
  if (!place) return r;
  r.machine = await machine(); r.assign = await call("POST", "/plan/jobs/" + r.id + "/assign", { machine: r.machine }); await q("UPDATE ax_jobs SET status = 'cancelled' WHERE feeds_job = $1", [r.id]);
  if (made) { await call("POST", "/floor/jobs/" + r.id + "/start", { operator: op, machine: r.machine }); await call("POST", "/floor/jobs/" + r.id + "/output", { operator: op, metres: made }); }
  return r;
}
const pack = (j, metres) => call("POST", "/packing/units", { lineId: j.line, packaging: pk, metres, packer: op });
const openRow = async (id) => { const v = await get("/orders?status=open&limit=400"); return (v.rows || v).find((x) => x.id === id); };

// each returns [still there?, what was seen]
const F = {
  F01: ["Drafting twice and discarding loses metres from a split job", async () => {
    const p = (await products("school", 1))[0]; const o = (await call("POST", "/orders", { customer: "Sample customer A", po: "RF" + run + ++n, due: "2027-05-28", lines: [{ productCode: p, qty: 120000 }] })).j;
    const sum = async () => Number((await one("SELECT sum(metres) AS m FROM ax_jobs WHERE order_id = $1 AND kind = 'main' AND status <> 'cancelled'", [o.id])).m);
    const a = await sum(); await call("POST", "/plan/draft", { dept: "school" }); await call("POST", "/plan/draft", { dept: "school" }); await call("POST", "/plan/discard", { dept: "school" }); const b = await sum();
    await call("PUT", "/orders/" + o.id, { cancel: true }); return [a !== b, a + " m before, " + b + " m after"]; }],
  F02: ["An old open order falls off the open list once 600 newer orders exist", async () => {
    const j = await job({ place: false }); await q("UPDATE ax_orders SET created_at = '2024-01-05', due = '2024-02-01' WHERE id = $1", [j.order]);
    await q("INSERT INTO ax_orders (no, customer, po, status) SELECT 'RF-' || $1 || '-' || g, 'Sample customer A', 'x', 'open' FROM generate_series(1, 600) g", [run]);
    const row = await openRow(j.order); await q("DELETE FROM ax_orders WHERE no LIKE 'RF-' || $1 || '-%'", [run]); return [!row, row ? "listed" : "missing from the open list"]; }],
  F03: ["An overdue order that is packed but not sent reads On track", async () => {
    const j = await job({ qty: 400, due: "2026-11-20", made: 400 }); await call("POST", "/floor/jobs/" + j.id + "/finish", { operator: op }); await pack(j, 400); const r = await openRow(j.order); return [!!r && r.risk !== "late", "risk is " + (r && r.risk)]; }],
  F04: ["An order sent 1% short never closes", async () => {
    const j = await job({ qty: 1000, made: 990 }); await call("POST", "/floor/jobs/" + j.id + "/finish", { operator: op }); const u = await pack(j, 990); await call("POST", "/dispatch", { orderId: j.order, unitIds: [u.j.units[0].id] }); const r = await openRow(j.order); return [!!r, r ? "990 of 1 000 m sent, stage " + r.stage : "closed"]; }],
  F05: ["Measured speed counts the nights", async () => {
    const p = nextProduct(); for (let k = 0; k < 3; k++) { const d = String(1 + k * 2).padStart(2, "0"), e = String(2 + k * 2).padStart(2, "0"); const j = (await q("INSERT INTO ax_jobs (no, kind, product_code, dept, machine, heads, metres, produced_m, status) VALUES ($1,'main',$2,'knitting','KM40',1,5976,5976,'done') RETURNING id", ["RF5" + run + k, p]))[0].id; await q("INSERT INTO ax_runs (job_id, machine, lane, heads, operator, started_at, ended_at, metres) VALUES ($1,'KM40',1,1,'t',$2,$3,5976)", [j, "2026-12-" + d + " 07:00+02", "2026-12-" + e + " 15:18+02"]); }
    await call("POST", "/reports/rates/refresh"); const l = await get("/reports/rates?all=1"); const x = (l.rows || l).find((y) => y.code === p); return [!x || Math.abs(x.measured - 6) > 0.3, "true 6.00 m a minute, measured " + (x && x.measured)]; }],
  F06: ["Placing a job by hand throws away the product's own speed", async () => {
    const p = nextProduct(); await q("UPDATE ax_products SET run_rate_mpm = 9.9, rate_source = 'stopwatch' WHERE code = $1", [p]); const j = await job({ product: p }); const r = await one("SELECT rate_mpm::float AS r, rate_source AS s FROM ax_jobs WHERE id = $1", [j.id]); return [Number(r.r) !== 9.9, "product 9.9, job got " + r.r + " (" + r.s + ")"]; }],
  F07: ["The plan runs through closed days", async () => {
    const j = await job({ qty: 60000 }); const e = (await one("SELECT planned_start AS s, planned_end AS e FROM ax_jobs WHERE id = $1", [j.id])); const mid = await q("SELECT to_char(d, 'YYYY-MM-DD') AS d FROM generate_series(($1::timestamptz)::date + 1, ($2::timestamptz)::date - 1, '1 day') d WHERE extract(isodow FROM d) < 6 AND d::date NOT IN (SELECT day FROM ax_calendar) LIMIT 2", [e.s, e.e]);
    for (const m of mid) await q("INSERT INTO ax_calendar (day, kind, note) VALUES ($1, 'closed', 'RF') ON CONFLICT DO NOTHING", [m.d]); await call("POST", "/plan/jobs/" + j.id + "/assign", { machine: j.machine }); const f = await one("SELECT planned_end AS e FROM ax_jobs WHERE id = $1", [j.id]); await q("DELETE FROM ax_calendar WHERE note = 'RF'");
    const moved = (new Date(f.e) - new Date(e.e)) / 864e5; await call("POST", "/plan/jobs/" + j.id + "/unassign", {}); return [moved < 1.5, mid.length + " days closed, finish moved by " + moved.toFixed(1) + " days"]; }],
  F33: ["The plan is only worked out again when something changes", async () => {
    const j = await job({ qty: 500 }); await q("UPDATE ax_jobs SET planned_start = now() - interval '3 days', planned_end = now() - interval '2 days' WHERE id = $1", [j.id]);
    await q("UPDATE ax_plan_runs SET at = now() - interval '1 hour'").catch(() => {}); const b = await get("/plan/board?dept=knitting");
    const f = await one("SELECT planned_end AS e FROM ax_jobs WHERE id = $1", [j.id]); await call("POST", "/plan/jobs/" + j.id + "/unassign", {}); const stale = new Date(f.e) < new Date(Date.now() - 3600e3); return [stale, stale ? "opening the board left a finish date in the past" : "opening the board worked the plan out again (" + (b.planAt ? "time shown" : "no time") + ")"]; }],
  F08: ["Yarn already issued is taken off twice", async () => {
    const b = await one("SELECT product_code AS p, material_code AS m FROM ax_bom LIMIT 1"); if (!b.p) return [null, "needs a product with a recipe (load the sample)"]; await call("POST", "/materials/receive", { code: b.m, qty: 500, lot: "RF" + run }); const j = await job({ product: b.p, qty: 20000 }); const av = async () => (await get("/materials?limit=1000")).rows.find((r) => r.code === b.m).available;
    const a = await av(), need = (await get("/materials/job/" + j.id)).lines.find((l) => l.code === b.m).toIssueKg; await call("POST", "/materials/issue", { code: b.m, qty: need, jobId: j.id }); const c = await av(); return [Math.abs(a - c) > 0.2, "free to use " + a + " kg before the issue, " + c + " kg after (" + need + " kg issued to a job already counted)"]; }],
  F09: ["Scrapped metres come back as ready to pack", async () => {
    const j = await job({ qty: 1000, made: 1000 }); const u = await pack(j, 1000); await call("POST", "/units/" + u.j.units[0].id + "/void", { reason: "scrapped", outcome: "scrapped" }); const l = (await get("/packing/ready?line=" + j.line)).lines[0]; return [!!l && l.availableM > 0, "ready to pack after scrapping all of it: " + (l ? l.availableM : 0) + " m"]; }],
  F10: ["Lost time is charged on more machines than the minute rate was worked out for", async () => {
    const m = await one("SELECT code, dept FROM ax_machines WHERE kind = 'production' AND active AND NOT in_rate LIMIT 1"); const before = await get("/reports/lost-time");
    await q("INSERT INTO ax_stops (machine, dept, scope, reason, started_at, ended_at) VALUES ($1, $2, 'machine', 'Other', now() - interval '5 days', now() - interval '1 day')", [m.code, m.dept]);
    const after = await get("/reports/lost-time"); return [after.totalCost !== before.totalCost || after.totalMin <= before.totalMin, "a stop on a machine outside the rate: minutes " + before.totalMin + " to " + after.totalMin + ", rand " + before.totalCost + " to " + after.totalCost]; }],
  F11: ["Reject % compares today's rejects with what was packed, not what was made", async () => {
    const p = nextProduct(); await q("UPDATE ax_products SET piece_weight_gpm = 250 WHERE code = $1", [p]); await job({ product: p, qty: 2000, made: 2000 }); const d = (await get("/reports/rejects")).byDept.find((x) => x.dept === "knitting") || { madeKg: 0 }; return [!(d.madeKg >= 500), "500 kg made today, report says " + d.madeKg + " kg made"]; }],
  F12: ["Metres per head are not stored as figures", async () => {
    const j = await job({ qty: 1000, made: 10 }); await call("POST", "/floor/jobs/" + j.id + "/output", { operator: op, metres: 50, head: 1, lane: 1, heads: [{ lane: 1, metres: 50 }] }); const r = await one("SELECT lane FROM ax_output WHERE job_id = $1 ORDER BY id DESC LIMIT 1", [j.id]); return [r.lane === null, "lane stored: " + r.lane]; }],
  F13: ["An impossible number of metres is accepted", async () => { const j = await job({ qty: 1000, made: 10 }); const r = await call("POST", "/floor/jobs/" + j.id + "/output", { operator: op, metres: 999999 }); return [r.s === 200, "999 999 m answered " + r.s]; }],
  F14: ["Cancelling an order leaves its job running", async () => { const j = await job({ qty: 1000, made: 10 }); const c = await call("PUT", "/orders/" + j.order, { cancel: true }); const r = await one("SELECT status FROM ax_jobs WHERE id = $1", [j.id]); return [c.s === 200 && r.status === "running", "cancel answered " + c.s + ", job is " + r.status]; }],
  F15: ["A pack can be given to an order line for another product", async () => { const a = await job({ qty: 300, made: 300 }), b = await job({ qty: 300, place: false }); const u = await pack(a, 300); await call("POST", "/units/" + u.j.units[0].id + "/unallocate", {}); const r = await call("POST", "/units/" + u.j.units[0].id + "/allocate", { orderId: b.order, lineId: b.line }); return [r.s === 200, "answered " + r.s]; }],
  F16: ["The server takes the same customer order number twice (the order screen asks, the server does not)", async () => { const b = { customer: "Sample customer A", po: "SAME" + run, due: "2027-06-30", lines: [{ productCode: nextProduct(), qty: 10 }] }; await call("POST", "/orders", b); const r = await call("POST", "/orders", b); return [r.s === 201, "second one answered " + r.s]; }],
  F17: ["Day and night shift reports show the same figures", async () => { const a = await get("/shift/auto?dept=knitting&shift=day"), b = await get("/shift/auto?dept=knitting&shift=night"); return [a.outputM > 0 && a.outputM === b.outputM, "day " + a.outputM + " m, night " + b.outputM + " m"]; }],
  F18: ["The shift report cannot count calls for help", async () => { await call("POST", "/calls", { kind: "supervisor", machine: "KM41", operator: op }); const a = await get("/shift/auto?dept=knitting"); return [a.calls === null || a.calls === undefined, "calls: " + a.calls]; }],
  F19: ["Job cost charges the machine for the nights", async () => {
    const j = (await q("INSERT INTO ax_jobs (no, kind, product_code, dept, machine, heads, metres, produced_m, status, actual_end) VALUES ($1,'main',$2,'knitting','KM42',1,5976,5976,'done', now()) RETURNING id", ["RF19" + run, nextProduct()]))[0].id; await q("INSERT INTO ax_runs (job_id, machine, lane, heads, operator, started_at, ended_at, metres) VALUES ($1,'KM42',1,1,'t','2026-12-01 07:00+02','2026-12-02 15:18+02',5976)", [j]);
    const r = await get("/costing/jobs/" + j); return [r.machineMin > 1100, "996 working minutes, charged " + r.machineMin]; }],
  F20: ["A save made with no signal gets the time the signal came back", async () => { const j = await job({ qty: 1000, made: 10 }); const at = new Date(Date.now() - 40 * 6e4).toISOString(); await q("UPDATE ax_runs SET started_at = now() - interval '2 hours' WHERE job_id = $1", [j.id]); const s = await call("POST", "/floor/machines/" + j.machine + "/stop", { operator: op, reason: "Other", at, deviceNow: new Date().toISOString() }); const r = await one("SELECT extract(epoch FROM (now() - started_at)) / 60 AS m FROM ax_stops WHERE id = $1", [s.j.id]); return [Number(r.m) < 35, "stop pressed 40 min ago, stored as " + Math.round(r.m) + " min ago"]; }],
  F29: ["The cost of the uptime gap and the value of a point do not agree", async () => {
    const v = await get("/reports/value"); const week = Math.abs(v.pointWeek * v.weeks - v.pointValue) < 1, gap = v.gap === null || Math.abs(v.gapCostWeek * v.weeks - v.gapCostYear) <= v.weeks; return [!(week && gap && v.gap !== undefined), "a week x " + v.weeks + " = " + Math.round(v.pointWeek * v.weeks) + ", a year " + Math.round(v.pointValue)]; }],
  F30: ["Pages count different machines", async () => {
    const v = await get("/reports/value"), l = await get("/reports/lost-time"); const n = Number((await one("SELECT count(*) AS n FROM ax_machines WHERE in_rate AND active")).n); return [v.machines !== n || v.counted !== l.counted, "value: " + v.counted + ", lost time: " + l.counted + ", ticked: " + n]; }],
  F32: ["One roll has different weights a metre on different screens", async () => {
    const p = nextProduct(); await q("UPDATE ax_products SET piece_weight_gpm = 10 WHERE code = $1", [p]); const j = await job({ product: p, qty: 3000, made: 1000 });
    await call("PUT", "/orders/lines/" + j.line, { pieceWeightGpm: 12 });
    const see = async () => { const card = (await get("/plan/jobs/" + j.id + "/card")).pieceWeightGpm; const line = (await get("/packing/ready?line=" + j.line)).lines[0]; const r = await call("POST", "/floor/rejects", { jobId: j.id, kg: 1.2, reason: "Wavey", operator: op }); const m = Number((await one("SELECT metres FROM ax_rejects WHERE job_id = $1 ORDER BY id DESC LIMIT 1", [j.id])).metres); return [card, line && line.pieceWeightGpm, Math.round(1200 / m)]; };
    const before = await see(); await call("POST", "/floor/jobs/" + j.id + "/setup", { operator: op, values: {}, sampleG: 75, sampleM: 5 }); const after = await see();
    return [!(before.every((x) => x === 12) && after.every((x) => x === 15)), "line weight 12: " + before.join("/") + ", after a 15 g sample: " + after.join("/")]; }],
  F35: ["A job with no yarn issued shows yarn cost R0 and a margin on it", async () => {
    const p = (await one("SELECT code FROM ax_products p WHERE dept = 'knitting' AND NOT EXISTS (SELECT 1 FROM ax_bom b WHERE b.product_code = p.code) AND NOT EXISTS (SELECT 1 FROM ax_jobs j WHERE j.product_code = p.code) ORDER BY code DESC LIMIT 1")).code;
    await q("UPDATE ax_products SET price_per_m = 5 WHERE code = $1", [p]); const j = await job({ product: p, qty: 100, made: 100 }); const c = await get("/costing/jobs/" + j.id);
    return [c.yarnCost === 0 || c.marginPct !== null, "yarn " + c.yarnCost + ", margin " + c.marginPct + ", " + c.cannot]; }],
  F17: ["Day and night shift reports show the same figures", async () => {
    const day = new Date(Date.now() - 2 * 864e5).toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" }); const see = async (s) => (await get("/shift/auto?dept=knitting&date=" + day + (s ? "&shift=" + s : ""))).outputM;
    const before = [await see("day"), await see("night"), await see("")]; const j = await job({ qty: 1000 });
    for (const [at, m] of [["09:00", 70], ["23:00", 30]]) await q("INSERT INTO ax_output (job_id, machine, metres, operator, at) VALUES ($1, $2, $3, 'x', $4)", [j.id, j.machine, m, day + "T" + at + ":00+02:00"]);
    const [d, n, all] = [await see("day") - before[0], await see("night") - before[1], await see("") - before[2]]; return [!(d === 70 && n === 30 && all === 100), "day " + d + ", night " + n + ", whole " + all]; }],
  F18: ["The shift report cannot count calls for help", async () => {
    const day = new Date(Date.now() - 3 * 864e5).toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" }); const before = (await get("/shift/auto?dept=knitting&date=" + day + "&shift=day")).calls;
    await q("INSERT INTO ax_calls (kind, dept, raised_at, closed_at) VALUES ('supervisor', 'knitting', $1, now())", [day + "T09:00:00+02:00"]); const after = (await get("/shift/auto?dept=knitting&date=" + day + "&shift=day")).calls;
    return [!(after === before + 1), "calls " + before + " to " + after]; }],
  F21: ["The time between two jobs is not recorded as a changeover", async () => { const a = await job({ qty: 100, made: 100 }); const next = await job({ qty: 100 }); await call("POST", "/plan/jobs/" + next.id + "/assign", { machine: a.machine }); await call("POST", "/floor/jobs/" + a.id + "/finish", { operator: op }); await q("UPDATE ax_runs SET started_at = now() - interval '90 min', ended_at = now() - interval '40 min' WHERE job_id = $1", [a.id]); const t = await one("SELECT to_regclass('ax_changeovers') AS t"); const c = t.t ? Number((await one("SELECT count(*) AS n FROM ax_changeovers WHERE machine = $1", [a.machine])).n) : 0; return [c === 0, c + " changeovers recorded"]; }],
};
const want = process.argv.slice(2).filter((x) => /^F\d\d$/.test(x)); let still = 0;
for (const [id, [title, fn]] of Object.entries(F)) {
  if (want.length && !want.includes(id)) continue;
  let r; try { r = await fn(); } catch (e) { r = [null, "could not run: " + String(e.message || e).slice(0, 160)]; }
  if (r[0]) still++; console.log((r[0] === null ? "CANNOT SAY " : r[0] ? "STILL THERE" : "GONE       ") + " " + id + "  " + title + ". " + r[1]);
}
console.log("\n" + still + " still there."); await db.end();
