// Job flow: the board and the critical path in step, moving a card, dates from records, cutting flow, the job money card. Run against a seeded API (API=http://localhost:8091).
const API = process.env.API || "http://localhost:8091";
let bad = 0; const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) bad++; };
const call = async (m, p, b) => { const r = await fetch(API + "/api" + p, { method: m, headers: { "content-type": "application/json" }, body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j }; };
const today = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);
const flags = (await call("GET", "/chain/cp-flags")).j; ok(flags && Object.keys(flags).length > 0, "every open job has critical path flags (" + Object.keys(flags).length + " jobs)");
let map = (await call("GET", "/chain/map")).j; const stages = map.stages; const find = (key) => { const st = stages.find((s) => s.key === key); return st && st.jobs[0]; };
const keys = stages.map((s) => s.key); const pick = keys.slice(0, -1).find((k) => find(k) && keys.indexOf(k) >= 1); ok(!!pick, "there is a card to move (in " + pick + ")");
const card = find(pick); const next = keys[keys.indexOf(pick) + 1];
let plan = await call("GET", "/chain/move-plan?orderId=" + card.id + "&to=" + next); ok(plan.s === 200 && plan.j.from.key === pick && plan.j.to.key === next && Array.isArray(plan.j.handover.items), "the move plan says what moving " + pick + " to " + next + " needs (" + plan.j.steps.length + " step(s))");
ok((await call("GET", "/chain/move-plan?orderId=" + card.id + "&to=" + pick)).s === 400, "a card cannot move to the stage it is in or back");
const stepsBody = (extra = {}) => plan.j.steps.map((s) => ({ key: s.key, date: today, outcome: s.needsOutcome ? "pass" : undefined, lateReason: s.late && s.needsLateReason ? plan.j.lateReasons[0] : undefined, ...extra }));
if (plan.j.steps.length) { ok((await call("POST", "/chain/move", { orderId: card.id, to: next, steps: stepsBody({ date: "2999-01-01" }) })).s === 400, "a date in the future is refused"); ok((await call("POST", "/chain/move", { orderId: card.id, to: next, steps: [] })).s === 400, "a move with no dates is refused"); }
const mv = await call("POST", "/chain/move", { orderId: card.id, to: next, by: "Test", dispatchedQty: 100, overrideReason: "test override", steps: stepsBody() });
ok(mv.s === 200 && mv.j.handover, "the move is accepted and returns the handover slip contents" + (mv.s !== 200 ? " (" + JSON.stringify(mv.j) + ")" : ""));
if (plan.j.steps.length && mv.s === 200) {
  const acts = (await call("GET", "/om/critical-path")).j; const a = acts.find((x) => String(x.orderId) === String(card.id) && x.stepKey === plan.j.steps[0].key); ok(a && a.actualDate === today, "the critical path step is dated by the move");
  map = (await call("GET", "/chain/map")).j; const where = map.stages.find((s) => s.jobs.some((j) => j.id === card.id)); ok(where && keys.indexOf(where.key) >= keys.indexOf(next), "the card is now in " + (where && where.key) + " (the board follows the critical path)");
}
const before = (await call("GET", "/om/critical-path")).j.length; const n = (await call("POST", "/chain/sync-from-records", {})).j; ok(typeof n.added === "number", "dates from records: " + n.added + " added"); const after = (await call("GET", "/om/critical-path")).j; ok(after.length >= before, "no date was removed by the sync");
const typed = after.find((x) => x.stepKey === "fabpo"); if (typed) { await call("POST", "/chain/sync-from-records", {}); const again = (await call("GET", "/om/critical-path")).j.find((x) => x.orderId === typed.orderId && x.stepKey === "fabpo"); ok(again.actualDate === typed.actualDate, "a date already there is never overwritten"); }
// cutting flow: a start ends the previous job at the same table
const sheets = (await call("GET", "/cutting/sheets")).j.filter((s) => s.status === "ISSUED" && !s.started); if (sheets.length >= 2) {
  const [a, b] = sheets; const st = "tabletest" + Date.now();
  const s1 = await call("POST", "/cutting/sheets/" + a.id + "/start", { cutter: "Tester", stationId: st }); ok(s1.s === 200 && s1.j.expectedMinutes > 0, "start gives the expected minutes (" + s1.j.expectedMinutes + ")");
  const s2 = await call("POST", "/cutting/sheets/" + b.id + "/start", { cutter: "Tester", stationId: st }); ok(s2.j.endedPrevious === 1, "starting the next job ends the one running at that table");
  const f = (await call("GET", "/cutting/flow?days=1")).j; ok(f.summary.impliedEnds >= 1 && f.jobs.some((j) => j.id === a.id && j.finishKind === "implied" && j.finished), "the first job is shown as ended by the next start");
  const fin = await call("POST", "/cutting/sheets/" + b.id + "/finish", {}); ok(fin.s === 200 && typeof fin.j.minutes === "number" && Array.isArray(fin.j.reasons), "finishing by hand reports the minutes and whether it ran over");
  ok((await call("POST", "/cutting/sheets/" + b.id + "/reason", { reason: "Waiting for fabric" })).s === 200 && (await call("POST", "/cutting/sheets/" + b.id + "/reason", { reason: "nonsense" })).s === 400, "a reason from the list is accepted, anything else refused");
} else console.log("skip cutting flow (needs two issued, unstarted cut sheets)");
const jm = (await call("GET", "/finance/job-money?orderIds=" + card.id + ",4")).j; ok(jm.length === 2 && jm.every((x) => x.available), "the money thread answers for several jobs at once"); ok(jm[1].factoryRate > 0 && jm[1].standardMinutes > 0, "it carries the factory minute rate and the job's standard minutes");
ok((await call("GET", "/finance/job-money")).s === 400, "no job numbers is a plain 400");
const withProg = map.stages.flatMap((st) => st.jobs).filter((j) => j.progress); ok(withProg.length >= 1 && withProg.every((j) => j.progress.total > 0 && j.progress.done >= 0 && j.progress.done <= j.progress.total), "cards show real progress where the records have it (" + withProg.length + " cards)");
const jl = (await call("GET", "/finance/job-money-list")).j; ok(Array.isArray(jl) && jl.length > 0 && jl.every((x) => typeof x.outstanding === "number"), "the finance list of jobs and money (" + jl.length + " jobs)");
console.log(bad ? bad + " FAILED" : "all passed"); process.exit(bad ? 1 : 0);
