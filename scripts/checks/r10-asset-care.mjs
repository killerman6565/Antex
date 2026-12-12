// R10: asset care.  API=http://localhost:8091 node scripts/checks/r10-asset-care.mjs   (after the assetcare seed)
const API = (process.env.API || "http://localhost:8080").replace(/\/$/, "") + "/api";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const j = async (p, o) => { const r = await fetch(API + p, o); return { s: r.status, b: await r.json().catch(() => null) }; };
const send = (m, body) => ({ method: m, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const modes = (await j("/maintenance/failure-modes")).b; ok(modes.length >= 8, "failure modes exist (" + modes.length + ")");
const ranked0 = (await j("/maintenance/failure-modes/ranked")).b; ok(ranked0.rows.length > 0 && ranked0.rows.every((r, i, a) => i === 0 || a[i - 1].rpn >= r.rpn), "ranked by risk, highest first");
const machines = (await j("/maintenance/machines")).b.filter((m) => m.status === "in_service" && m.lineId); const m = machines[0];
const mode = modes.find((x) => x.machineTypeId === m.machineTypeId) || modes[0];
const ops = (await j("/ref")).b.operators; const reasons = (await j("/reasons?kind=downtime")).b.reasons;
const bd = await j("/maintenance/breakdowns", send("POST", { machineId: m.id, reasonId: reasons[0].id, operatorId: ops[0].id, operatorsAffected: 1 }));
ok(bd.s === 201 && bd.b.operator === ops[0].name, "the operator comes from the operators list (" + (bd.b && bd.b.operator) + ")");
const spares = (await j("/maintenance/spares")).b; const sp = spares.find((s) => s.onHand >= 1);
const before = sp.onHand; const cost0 = (await j("/maintenance/budget")).b.parts;
const part = await j("/maintenance/breakdowns/" + bd.b.id + "/parts", send("POST", { itemId: sp.id, qty: 1, by: "Mech" })); ok(part.s === 201, "a part is issued to the fault");
ok((await j("/maintenance/spares")).b.find((s) => s.id === sp.id).onHand === before - 1, "the spare came off the stock ledger");
ok((await j("/maintenance/budget")).b.parts > cost0, "the cost shows against the maintenance budget");
ok((await j("/maintenance/breakdowns/" + bd.b.id + "/parts", send("POST", { itemId: sp.id, qty: 9999 }))).s === 400, "more than is in stock is refused");
const cl = await j("/maintenance/breakdowns/" + bd.b.id + "/close", send("POST", { mechanic: "Mech", comment: "Fixed", signature: "Mech", failureModeId: mode.id })); ok(cl.s === 200, "closed with a failure mode");
ok((await j("/maintenance/failure-modes")).b.find((x) => x.id === mode.id).breakdowns >= 1, "the failure mode's count comes from the breakdowns");
ok((await j("/maintenance/breakdowns/" + bd.b.id + "/close", send("POST", { mechanic: "M", comment: "x", signature: "M", failureModeId: "nope" }))).s === 400, "an unknown failure mode is refused");
// checks
const line = m.lineId; const chk = (await j("/maintenance/checks?lineId=" + line)).b; ok(chk.types.length > 0 && chk.types[0].items.length >= 3, "the line's check has items per machine type");
const first = chk.types[0].items; const results = first.map((i, k) => ({ typeId: chk.types[0].machineTypeId, itemId: i.id, ok: k !== 1 }));
const post = await j("/maintenance/checks", send("POST", { lineId: line, by: "Op", results })); ok(post.s === 200 && post.b.failed === 1, "a failed tick is counted");
ok((await j("/calls?role=mechanic")).b.calls.some((c) => c.type === "machine_check_failed" && c.lineId === line), "a failed tick raised a call for the mechanic");
const chk2 = (await j("/maintenance/checks?lineId=" + line)).b; ok(chk2.types[0].items.every((i) => i.ok !== null), "the card remembers what was ticked today");
// repeat and kpis, budget, spares below minimum raise stock_low
const k = (await j("/maintenance/kpis")).b; ok(k.breakdowns > 0 && k.mttrMinutes > 0 && k.plannedToBreakdownRatio !== null, "kpis: breakdowns, repair time, planned to breakdown ratio");
ok(Array.isArray((await j("/maintenance/repeat")).b.machines), "repeat offenders list answers");
await j("/calls/rules/run", send("POST", {})); ok((await j("/calls?status=all&limit=300")).b.calls.some((c) => c.type === "stock_low" && /Rotary hook|SP-HOOK/.test(c.note)), "a spare below its minimum raised a stock-low call");
const due = (await j("/maintenance/services/due?days=3650")).b; ok(due.rows.some((r) => r.intervalHours), "a service on running hours is in the schedule (hours " + (due.rows.find((r) => r.intervalHours) || {}).runningHours + ")");
console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
