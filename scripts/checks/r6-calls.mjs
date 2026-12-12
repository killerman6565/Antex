// R6: the call spine. Run against a seeded API (DATABASE_URL optional, to backdate a call):
//   API=http://localhost:8091 DATABASE_URL=postgres://... node scripts/checks/r6-calls.mjs
const API = (process.env.API || "http://localhost:8080").replace(/\/$/, "") + "/api";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const j = async (p, o) => { const r = await fetch(API + p, o); return { s: r.status, b: await r.json().catch(() => null) }; };
const send = (m, body) => ({ method: m, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

const types = (await j("/calls/types")).b;
ok(types.length >= 14 && types.some((t) => t.key === "short_trims" && t.forRole === "trims"), "call types are seeded (" + types.length + ")");
const cfg = (await j("/robot/config")).b; const line = cfg.lines[0].id;
const orders = (await j("/om/orders?scope=open")).b; const job = orders[0];

// raise, role inbox, count
ok((await j("/calls", send("POST", { type: "nonsense" }))).s === 400, "an unknown type is refused");
const c1 = await j("/calls", send("POST", { type: "short_trims", orderId: Number(job.id), lineId: line, note: "Zips short for the order", by: "Test supervisor" }));
ok(c1.s === 201 && c1.b.forRole === "trims" && c1.b.status === "raised" && c1.b.orderNo === job.orderNo, "short of trims is raised for the trims role against the job");
const inbox = (await j("/calls?role=trims")).b; ok(inbox.calls.some((c) => c.id === c1.b.id), "it is in the trims inbox");
ok(!(await j("/calls?role=mechanic")).b.calls.some((c) => c.id === c1.b.id), "it is not in the mechanic inbox");
const cnt = (await j("/calls/count")).b; ok(cnt.open >= 1 && cnt.byRole.trims.open >= 1 && cnt.lines.some((l) => l.id === line), "the count (top bar) and the line strip include it");
const tv = await fetch(API + "/robot-public/calls?key=" + (process.env.ROBOT_TV_KEY || "testkey-0123456789abcdef")); const tvj = await tv.json(); ok(tv.status === 200 && tvj.calls.some((c) => c.lineId === line), "the TV feed carries the line's call (numbers only)");
// job bar marker
const pi = (await j("/om/plan-issues?orderIds=" + job.id)).b; ok((pi[String(job.id)] || []).some((x) => x.kind === "trims" && /floor/.test(x.text)), "the planning board shows the trims call on the job");
// Today tile
const tt = (await j("/mgmt/today?role=trims")).b; ok(tt.tiles.some((t) => t.key === "calls" && t.value >= 1), "Today for trims has a calls tile");
// ack and done
const a = await j("/calls/" + c1.b.id + "/ack", send("POST", { by: "Trims store" })); ok(a.b.status === "acknowledged" && a.b.minutesToAck !== null, "acknowledged with the time to answer");
ok((await j("/calls/" + c1.b.id + "/done", send("POST", { by: "Trims store" }))).s === 400, "closing needs a note of what was done");
const d = await j("/calls/" + c1.b.id + "/done", send("POST", { by: "Trims store", resolution: "Zips issued from the store" })); ok(d.b.status === "done" && d.b.minutesToResolve !== null, "closed with the time to fix");
ok(!(await j("/calls")).b.calls.some((c) => c.id === c1.b.id), "a closed call leaves the open list");

// breakdown chain
const ms = (await j("/maintenance/machines")).b.filter((m) => m.status === "in_service" && m.lineId); const m = ms[0];
const reasons = (await j("/reasons?kind=downtime")).b.reasons;
const bd = await j("/maintenance/breakdowns", send("POST", { machineId: m.id, reasonId: reasons[0].id, operator: "Op", operatorsAffected: 2 }));
ok(bd.s === 201, "a breakdown is reported (" + bd.s + ")");
const mech = (await j("/calls?role=mechanic")).b.calls.find((c) => c.type === "machine_down"); ok(!!mech && /breakdowns/.test(mech.link), "the breakdown raised a machine-down call for the mechanic");
await j("/maintenance/breakdowns/" + bd.b.id + "/close", send("POST", { mechanic: "Mech", comment: "Replaced belt", signature: "Mech" }));
const closed = (await j("/calls?status=all")).b.calls.find((c) => c.id === (mech && mech.id)); ok(closed && closed.status === "done" && /belt/i.test(closed.resolution), "closing the breakdown closed the call");

// quality hold chain
const qh = await j("/calls", send("POST", { type: "quality_hold", orderId: Number(job.id), note: "Wrong label sewn in", by: "Checker" }));
ok(qh.s === 201, "a quality hold is raised"); const qcall = (await j("/calls?role=quality")).b.calls.find((c) => c.id === qh.b.id); ok(!!qcall, "it is for quality");

// escalation: a type with a one-minute limit, backdated
if (process.env.DATABASE_URL) {
  const { createRequire } = await import("node:module"); const require = createRequire(new URL("../../artifacts/api-server/package.json", import.meta.url)); const { Client } = require("pg");
  const c = new Client({ connectionString: process.env.DATABASE_URL }); await c.connect();
  const e = await j("/calls", send("POST", { type: "need_supervisor", lineId: line, note: "Backdated test", by: "Op" }));
  await c.query("UPDATE calls SET raised_at = now() - interval '2 hours' WHERE id = $1", [e.b.id]); await c.end();
  const list = (await j("/calls")).b.calls.find((x) => x.id === e.b.id);
  ok(list.escalated && list.escalatedTo === "management", "a call not answered in time is escalated to management");
  ok((await j("/calls?role=management")).b.calls.some((x) => x.id === e.b.id), "and shows in the management inbox");
  ok((await j("/mgmt/today?role=management")).b.tiles.some((t) => t.key === "calls" && t.value >= 1), "management Today counts unanswered calls");
}

// rules from data
const run = await j("/calls/rules/run", send("POST", {})); ok(run.s === 200 && typeof run.b === "object", "the rules run");
const fromData = (await j("/calls?status=all&limit=300")).b.calls.filter((c) => c.source === "rule");
ok(fromData.length > 0, "calls were raised from the data (" + fromData.length + ": " + Array.from(new Set(fromData.map((c) => c.type))).join(", ") + ")");
const again = await j("/calls/rules/run", send("POST", {})); const n1 = (await j("/calls?status=all&limit=300")).b.calls.filter((c) => c.source === "rule").length;
ok(n1 === fromData.length, "running the rules again does not raise the same calls twice (" + n1 + ")");

// report and actions
const rp = (await j("/calls/report?days=30")).b; ok(rp.byType.length > 0 && rp.byDepartment.some((d) => d.role === "trims" && d.ackAvg !== null), "response times by type and department");
const ac = (await j("/calls/actions")).b; ok(ac.total > 0 && ac.items.every((i) => i.source && i.link), "one actions list (" + ac.total + " items from " + Array.from(new Set(ac.items.map((i) => i.source))).join(", ") + ")");
// types are editable by an administrator
ok((await j("/calls/types/short_trims", send("PUT", { ackMinutes: 20 }))).s === 200 && (await j("/calls/types")).b.find((t) => t.key === "short_trims").ackMinutes === 20, "a call type's limit can be changed");
console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
