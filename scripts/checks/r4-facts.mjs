// R4: the stored daily facts equal the live calculation. Run against a seeded API:  API=http://localhost:8091 node scripts/checks/r4-facts.mjs
const API = (process.env.API || "http://localhost:8080").replace(/\/$/, "") + "/api";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const j = async (p, o) => { const r = await fetch(API + p, o); return { s: r.status, b: await r.json().catch(() => null) }; };
const ref = await j("/mgmt/facts/refresh", { method: "POST" });
ok(ref.s === 200 && ref.b.jobs > 0, "the refresh worked out " + (ref.b && ref.b.jobs) + " jobs");
const f = (await j("/mgmt/facts/jobs?open=1")).b.rows; const risk = (await j("/om/jobs-at-risk")).b;
ok(f.length > 0, "job_facts has open jobs (" + f.length + ")");
const late = f.filter((r) => r.daysLate > 0).length;
ok(late === risk.late, "jobs predicted late: stored " + late + " = live " + risk.late);
for (const r of risk.rows.slice(0, 12)) { const s = f.find((x) => String(x.orderId) === String(r.orderId)); ok(s && s.daysLate === r.daysLate && s.cause === r.cause && s.predicted === r.predicted, "job " + r.orderNo + ": stored days late " + (s && s.daysLate) + " = live " + r.daysLate); }
const open = (await j("/om/orders?scope=open")).b.length;
ok(Math.abs(f.length - open) <= 1, "open jobs stored " + f.length + " vs open orders " + open);
const k = (await j("/mgmt/kpi?metric=jobs.open&days=5")).b; ok(k.points.length >= 1 && k.points[k.points.length - 1].value === f.length, "kpi_daily jobs.open = " + f.length);
const facts = (await j("/mgmt/facts")).b; ok(facts.bundleDay.rows >= 0 && facts.snapshots.length >= 2, "snapshots are listed with their times (" + facts.snapshots.length + ")");
const today = await j("/mgmt/today?role=planner"); ok(today.s === 200 && !!today.b.computedAt, "Today says when it was worked out");
console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
