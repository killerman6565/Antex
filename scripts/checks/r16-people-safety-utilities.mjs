// R16: critical skills, training plan, induction, where the minutes went, team bonus, incidents, needle log, utilities, waste, carbon.  API=http://localhost:8091 node scripts/checks/r16-people-safety-utilities.mjs  (after the workforce, safety and utilities seeds)
const API = (process.env.API || "http://localhost:8080").replace(/\/$/, "") + "/api";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const j = async (p, o) => { const r = await fetch(API + p, o); return { s: r.status, b: await r.json().catch(() => null) }; };
const send = (m, body) => ({ method: m, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const today = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);

// critical skills
const cs = (await j("/workforce/critical-skills")).b;
ok(cs.operations > 10 && cs.rows.length === cs.operations, "every operation is listed");
ok(cs.rows.every((r, i, a) => i === 0 || a[i - 1].capable < r.capable || (a[i - 1].capable === r.capable && a[i - 1].openJobs >= r.openJobs)), "fewest capable first, then the most open work");
ok(cs.atRisk >= 3 && cs.rows.filter((r) => r.capable < 2).length === cs.atRisk, "operations with fewer than two capable people are counted (" + cs.atRisk + ")");
ok(cs.none >= 1 && cs.rows[0].capable === 0, "an operation nobody can run is at the top");
ok(cs.rows.every((r) => r.risk === (r.capable === 0 ? "none" : r.capable === 1 ? "one" : "ok")), "the risk label matches the count");
// training plan
const tr = (await j("/workforce/training")).b;
ok(tr.plan.length >= 2 && tr.done.length >= 1, "the plan has open and finished items");
const done = tr.done[0]; ok(done.newLevel >= 3 && done.status === "done", "a finished item records the level reached");
const ref = (await j("/ref")).b; ok(Number((ref.skills.levels[done.operatorId] || {})[done.operationId]) >= 3, "finishing it raised the skills matrix");
const crit2 = (await j("/workforce/critical-skills")).b; ok(crit2.rows.find((r) => r.operationId === done.operationId).capable >= 1, "and the cover count");
const sug = tr.suggestions.find((s) => !s.planned && s.candidates.length);
if (sug) {
  const c = sug.candidates[0];
  ok((await j("/workforce/training", send("POST", { operatorId: "nobody", operationId: sug.operationId }))).s === 400, "an unknown operator is refused");
  ok((await j("/workforce/training", send("POST", { operatorId: c.id, operationId: sug.operationId, targetLevel: 9 }))).s === 400, "a target level of 9 is refused");
  const m = await j("/workforce/training", send("POST", { operatorId: c.id, operationId: sug.operationId, targetLevel: 3, due: "2027-01-31", source: "gap" })); ok(m.s === 201, "a plan item is made from a suggestion");
  ok((await j("/workforce/training", send("POST", { operatorId: c.id, operationId: sug.operationId }))).s === 400, "the same person and operation is not planned twice");
  ok((await j("/workforce/training/" + m.b.id + "/done", send("POST", { newLevel: 0 }))).s === 400, "finishing needs a level from 1 to 4");
  ok((await j("/workforce/training/" + m.b.id + "/cancel", send("POST", {}))).s === 200 && !(await j("/workforce/training")).b.plan.some((p) => p.id === m.b.id), "an item can be cancelled");
} else ok(false, "there is a suggestion with candidates");
// induction
const ind = (await j("/workforce/induction")).b; ok(ind.newStarters >= 3, "recent starters have a checklist (" + ind.newStarters + ")");
const p0 = ind.people[0]; ok(p0.items.length === ind.template.filter((t) => t.active).length, "one item per template step"); ok(p0.items.every((i, k, a) => k === 0 || a[k - 1].due <= i.due), "items are in date order");
ok(ind.people.every((p, i, a) => i === 0 || a[i - 1].overdue >= p.overdue), "people with the most overdue items first");
const open = ind.people.flatMap((p) => p.items.filter((i) => !i.done).map((i) => ({ op: p.operatorId, tid: i.templateId })))[0];
ok((await j("/workforce/induction/" + open.op + "/" + open.tid + "/tick", send("POST", { by: "Check" }))).s === 200, "an item can be ticked");
const after = (await j("/workforce/induction")).b.people.find((p) => p.operatorId === open.op).items.find((i) => i.templateId === open.tid); ok(after.done && after.doneBy === "Check", "who ticked it is kept");
ok((await j("/workforce/induction/" + open.op + "/" + open.tid + "/tick", send("POST", { undo: true }))).s === 200 && !(await j("/workforce/induction")).b.people.find((p) => p.operatorId === open.op).items.find((i) => i.templateId === open.tid).done, "and it can be unticked");
ok((await j("/workforce/induction/" + open.op + "/9999/tick", send("POST", {}))).s === 404, "an unknown step is not found");
// minutes
const mn = (await j("/workforce/minutes")).b; const t = mn.total;
ok(t.paid > 0 && Math.abs(t.paid - (t.producing + t.outside + t.absent + t.leave + t.training + t.unaccounted)) <= 6, "every paid minute is in exactly one bucket (" + t.paid + ")");
ok(mn.rows.every((r) => Math.abs(r.paid - (r.producing + r.outside + r.absent + r.leave + r.training + r.unaccounted)) <= 3), "and so is every line's");
ok(t.producing > 0 && t.unaccounted >= 0, "producing is more than nothing, unaccounted is not negative");
ok((await j("/workforce/minutes?from=2020-01-01&to=2020-01-07")).b.total.paid === 0, "an empty period is zero");
// bonus
const b0 = (await j("/workforce/bonus")).b; ok(b0.enabled === false && b0.rows === undefined, "the bonus calculator is off by default and shows nothing");
await j("/app-settings", send("PUT", { "bonus.enabled": "on", "bonus.basePct": 40, "bonus.randPerPoint": 10, "bonus.capRand": 100 }));
const b1 = (await j("/workforce/bonus")).b; ok(b1.enabled && b1.rows.length > 0 && b1.rows.every((r) => r.perOperator <= 100 && r.perOperator >= 0), "switched on it calculates, with the cap kept");
ok(b1.rows.every((r) => r.efficiencyPct <= 40 ? r.perOperator === 0 : r.perOperator > 0), "nothing is paid at or below the start");
await j("/app-settings", send("PUT", { "bonus.enabled": "off" })); ok((await j("/workforce/bonus")).b.enabled === false, "and off again");
// incidents
const sm = (await j("/safety/summary")).b; ok(sm.daysSinceLastIncident > 0 && sm.daysSinceLastLostTime > sm.daysSinceLastIncident, "days since the last incident and the last lost-time incident (" + sm.daysSinceLastIncident + ", " + sm.daysSinceLastLostTime + ")");
ok(sm.yearNearMisses >= 9 && sm.nearMissPerIncident > 1, "near misses are counted beside incidents");
ok((await j("/safety/incidents", send("POST", { kind: "incident", description: "" }))).s === 400, "an incident needs a description");
ok((await j("/safety/incidents", send("POST", { kind: "near_miss", description: "x", occurredOn: "2099-01-01" }))).s === 400, "a future date is refused");
const nm = await j("/safety/incidents", send("POST", { kind: "near_miss", severity: "lost_time", description: "Check near miss", area: "Check area", by: "Check" })); ok(nm.s === 201 && nm.b.severity === "none" && /^INC-/.test(nm.b.number), "a near miss never carries a severity, and gets a number");
const bef = (await j("/safety/summary")).b.daysSinceLastIncident; ok(bef > 0, "a near miss does not reset the days since the last incident");
const calls0 = (await j("/calls?status=open")).b; const n0 = (calls0.calls || calls0).filter((c) => c.type === "safety_report").length;
const lt = await j("/safety/incidents", send("POST", { kind: "incident", severity: "medical", description: "Check medical case", area: "Sewing hall", by: "Check" })); ok(lt.s === 201, "a medical case is recorded");
const calls1 = (await j("/calls?status=open")).b; ok((calls1.calls || calls1).filter((c) => c.type === "safety_report").length === n0 + 1, "a medical case raises a call");
ok((await j("/safety/summary")).b.daysSinceLastIncident === 0, "and resets the days since the last incident to zero");
ok((await j("/safety/incidents/" + lt.b.id, send("PUT", { status: "closed" }))).s === 400, "closing needs the root cause and the action");
const inv = await j("/safety/incidents/" + lt.b.id, send("PUT", { status: "actioned", rootCause: "Check cause", action: "Check action", owner: "Check owner", due: "2027-02-01" })); ok(inv.s === 200 && inv.b.improvementId, "an action and owner put an item on the improvement register");
const reg = (await j("/improve/register")).b; ok(reg.items.some((x) => x.id === inv.b.improvementId && /Check action/.test(x.title)), "it shows on the register");
ok((await j("/safety/incidents/" + lt.b.id, send("PUT", { status: "closed" }))).s === 200, "now it can be closed");
ok((await j("/improve/register?status=all")).b.items.find((x) => x.id === inv.b.improvementId).status === "done", "closing the incident closes the register item");
ok((await j("/safety/incidents?status=closed")).b.every((x) => x.status === "closed"), "the list filters by status");
// needle log
const nl = (await j("/safety/needles?days=30")).b; ok(nl.issued > 100 && nl.brokenMissing >= 1, "the needle log adds up (" + nl.issued + " issued)");
ok(nl.notBack === Math.max(0, nl.issued - nl.returnedWhole - nl.brokenFound - nl.brokenMissing), "needles not back are worked out");
const inc0 = (await j("/safety/incidents?kind=near_miss")).b.length;
const bm = await j("/safety/needles", send("POST", { action: "broken_missing", qty: 1, note: "Check needle", by: "Check" })); ok(bm.s === 201 && /^INC-/.test(bm.b.incident), "a broken needle not found opens a near miss");
ok((await j("/safety/incidents?kind=near_miss")).b.length === inc0 + 1, "and it is on the incident list");
ok((await j("/safety/needles", send("POST", { action: "bogus" }))).s === 400, "an unknown needle action is refused");
// utilities
const mt = (await j("/utilities/meters")).b; ok(mt.length === 5 && mt.filter((m) => !m.main).length === 2, "five meters, two of them sub-meters");
const el = mt.find((m) => m.main && m.utility === "electricity");
ok((await j("/utilities/meters", send("POST", { name: "Bad", utility: "water", unit: "kl", parentId: el.id }))).s === 400, "a sub-meter must measure the same utility as its main meter");
ok((await j("/utilities/meters", send("POST", { name: "Bad", utility: "plasma", unit: "x" }))).s === 400, "an unknown utility is refused");
const um = (await j("/utilities/summary")).b; ok(um.months.length === 13 && um.utilities.includes("electricity"), "13 months for each utility");
const lastFull = um.months[um.months.length - 2]; const e1 = lastFull.byUtility.find((x) => x.utility === "electricity"); ok(e1.usage > 30000 && e1.cost > 50000, "usage and cost come from the readings (" + e1.usage + " kWh, R" + e1.cost + ")");
ok(e1.lastYearUsage !== null && e1.changePct !== null, "the same month last year is shown");
ok(lastFull.carbonKg === Math.round(lastFull.byUtility.reduce((a, x) => a + (x.carbonKg || 0), 0)), "carbon is the sum over utilities");
ok(e1.carbonKg === Math.round(e1.usage * 1.0), "electricity carbon is usage times the factor");
ok(um.factorsUnchecked.length >= 3 && /placeholders/.test(um.factorsNote) && /utilities only/.test(um.carbonLabel), "unchecked factors are flagged and the carbon figure says what it covers");
const sew = um.byArea.filter((a) => a.utility === "electricity"); ok(sew.length === 3 && Math.abs(sew.reduce((a, x) => a + x.sharePct, 0) - 100) < 1.5, "by area adds to the whole with the unmetered rest");
ok(um.months.some((m) => m.costPerUnit !== null || m.units === 0), "cost per unit made is worked out where units exist");
ok((await j("/utilities/readings", send("POST", { meterId: el.id, periodEnd: today, reading: 100 }))).s === 201, "an opening reading is accepted");
const r2 = await j("/utilities/readings", send("POST", { meterId: el.id, periodEnd: today, reading: 50 })); ok(r2.s === 400 && /replaced/.test(r2.b.error), "a reading lower than the last asks if the meter was replaced");
ok((await j("/utilities/readings", send("POST", { meterId: el.id, periodEnd: today, reading: 50, replaced: true }))).s === 201, "and is accepted when it was");
ok((await j("/utilities/readings", send("POST", { meterId: el.id, periodStart: "2026-01-01", periodEnd: "2026-01-31", usage: 10 }))).s === 400, "usage that overlaps a period already entered is refused");
ok((await j("/utilities/readings", send("POST", { meterId: el.id, periodEnd: "2099-01-01", reading: 1 }))).s === 400, "a future date is refused");
ok((await j("/utilities/readings", send("POST", { meterId: el.id }))).s === 400, "a reading or usage is required");
ok((await j("/utilities/factors/electricity", send("PUT", { kgPerUnit: 0.95, source: "x", checked: true }))).s === 400, "a factor cannot be marked checked without a date");
ok((await j("/utilities/factors/electricity", send("PUT", { kgPerUnit: 0.95, source: "Check source", asOf: "2026-06-01", checked: true }))).s === 200 && !(await j("/utilities/summary")).b.factorsUnchecked.includes("electricity"), "a checked factor stops being flagged");
// waste
const ws = (await j("/utilities/waste")).b; ok(ws.streams.length === 4 && ws.byMonth.length === 12, "four streams over twelve months");
ok(ws.divertedPct > 50 && ws.divertedPct < 100, "the share kept out of the dump is worked out (" + ws.divertedPct + "%)"); ok(ws.netRand > 0, "waste nets to income here");
ok(ws.streams.every((s) => Math.abs(s.kg - (s.sold + s.recycled + s.dumped)) <= 3), "each stream's kg splits into sold, recycled and dumped");
ok((await j("/utilities/waste", send("POST", { month: "2026-13", stream: "x", kg: 5 }))).s === 400 && (await j("/utilities/waste", send("POST", { month: "2026-05", stream: "x", kg: 0 }))).s === 400, "a bad month or weight is refused");
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
