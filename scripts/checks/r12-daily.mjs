// R12: daily management and improvement.  API=http://localhost:8091 node scripts/checks/r12-daily.mjs  (after the daily seed)
const API = (process.env.API || "http://localhost:8080").replace(/\/$/, "") + "/api";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const j = async (p, o) => { const r = await fetch(API + p, o); return { s: r.status, b: await r.json().catch(() => null) }; };
const send = (m, body) => ({ method: m, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const lines = (await j("/robot/config")).b.lines;
// boards
const l1 = (await j("/improve/boards/line/" + lines[0].id)).b; ok(l1.lineName && l1.quality && l1.people && Array.isArray(l1.calls) && Array.isArray(l1.actions), "the line board has quality, cost, delivery, people, calls and actions");
ok(l1.delivery === null || l1.delivery.units >= 0, "the line board reads yesterday's units");
const l2 = (await j("/improve/boards/floor")).b; ok(Array.isArray(l2.behind) && Array.isArray(l2.breakdowns) && l2.qualityHolds && Array.isArray(l2.lateSteps), "the floor board lists exceptions");
ok(l2.behind.length <= 8, "the floor board never lists more than eight lines behind (" + l2.behind.length + ")");
const l3 = (await j("/improve/boards/site")).b; ok(l3.jobsAtRisk && l3.topProblems.length <= 3 && l3.counts, "the site board has jobs at risk and at most three problems");
// register and A3 from data
const reg0 = (await j("/improve/register")).b; ok(reg0.items.length >= 4, "the register has items (" + reg0.items.length + ")");
const a3 = await j("/improve/from-data", send("POST", { title: "Check A3 from a Pareto bar", source: "pareto", sourceRef: "defect:check-" + Date.now(), current: "50 units in 30 days", metric: "jobs.late", baseline: 5, target: 1, unit: "jobs" }));
ok(a3.s === 201 && a3.b.a3Id, "an A3 is started from the data");
const doc = (await j("/robot/ext/a3/" + a3.b.a3Id)).b; ok(doc && doc.data.problem.includes("Check A3") && doc.data.kpiBaseline === "5" && doc.data.readings.length === 1, "the A3 opens with the numbers filled in");
const again = await j("/improve/from-data", send("POST", { title: "Check A3 from a Pareto bar", source: "pareto", sourceRef: "defect:dup", current: "x" })); const again2 = await j("/improve/from-data", send("POST", { title: "Check A3 from a Pareto bar", source: "pareto", sourceRef: "defect:dup", current: "x" })); ok(again2.b.existing === true, "asking twice for the same source does not start a second A3");
await j("/mgmt/facts/refresh", send("POST", {}));
const item = (await j("/improve/register")).b.items.find((x) => x.a3Id === a3.b.a3Id); ok(item && item.baseline === 5 && item.current !== null, "the register shows where the number started and where it is now (" + (item && item.baseline) + " to " + (item && item.current) + ")");
// escalate
const lvl = item.level; const esc = await j("/improve/escalate", send("POST", { key: "imp:" + item.id })); ok(esc.b.level === lvl + 1, "an action can be raised a level");
// close
await j("/improve/register/" + item.id, send("PUT", { status: "done", title: item.title })); ok(!(await j("/improve/register")).b.items.some((x) => x.id === item.id), "a finished item leaves the open list");
// ideas
const idea = await j("/improve/ideas", send("POST", { title: "Check idea", by: "Test" })); ok(idea.s === 201 && idea.b.answerWithinHours === 48, "an idea is submitted");
const sm0 = (await j("/improve/ideas/summary")).b; await j("/improve/register/" + idea.b.id, send("PUT", { title: "Check idea", status: "trying", by: "Sup" }));
const sm1 = (await j("/improve/ideas/summary")).b; ok(sm1.answered === sm0.answered + 1 && sm1.medianResponseHours !== null, "answering an idea is measured (median " + sm1.medianResponseHours + " h)");
// standard work
const std = (await j("/improve/standard?role=planner")).b; ok(std.items.length >= 3 && std.items.some((i) => i.frequency === "weekly"), "the planner has a daily and weekly checklist");
const it = std.items[0]; await j("/improve/standard/" + it.id + "/tick", send("POST", { by: "Planner" })); ok((await j("/improve/standard?role=planner")).b.items.find((x) => x.id === it.id).done === true, "a tick is remembered");
await j("/improve/standard/" + it.id + "/tick", send("POST", { undo: true })); ok((await j("/improve/standard?role=planner")).b.items.find((x) => x.id === it.id).done === false, "a tick can be taken back");
ok((await j("/improve/standard/history?role=supervisor")).b.rows.length > 0, "the tick history is kept");
// floor walk feeds the register
const w = await j("/improve/walks", send("POST", { area: "Test", obs1: "Saw one", action: "Check walk action", owner: "Me", by: "Walker" })); ok(w.s === 201 && w.b.improvementId, "a walk with an action creates a register item");
ok((await j("/improve/walks", send("POST", { area: "x" }))).s === 400, "a walk needs at least one observation");
// one actions list includes the register
ok((await j("/calls/actions")).b.items.some((x) => x.source === "register" || x.source === "a3"), "the one actions list includes the register");
// waste
const ws = (await j("/improve/waste")).b; ok(ws.rows.length === 6 && ws.rows.filter((r) => r.rand !== null && r.rand >= 0).length >= 3, "the waste view gives rand figures (" + ws.rows.map((r) => r.label + ":" + r.rand).join(", ") + ")");
// idea rule
console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
