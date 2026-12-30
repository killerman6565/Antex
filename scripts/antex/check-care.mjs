// End-to-end check of machine care, planned stops, calls for help, shift assignments and the offline-retry key, against a running API with sample data loaded.
// Run: AX_API=http://127.0.0.1:8102 node scripts/antex/check-care.mjs. It uses machines WM1, WM2 and KM1 and leaves them working.
const B = (process.env.AX_API || "http://127.0.0.1:8091") + "/api/ax";
const call = async (m, p, body, headers = {}) => { const r = await fetch(B + p, { method: m, headers: { "content-type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j, h: r.headers }; };
let fails = 0;
const ok = (name, cond, extra = "") => { if (!cond) fails++; console.log((cond ? "ok   " : "FAIL ") + name + (extra ? " " + extra : "")); };
const need = (name, r, code = 200) => { const good = r.s === code || (code === 200 && r.s === 201); if (!good) fails++; console.log((good ? "ok   " : "FAIL ") + r.s + " " + name + (good ? "" : " " + JSON.stringify(r.j).slice(0, 250))); return r.j; };
const refuse = (name, r, code = 400) => { const good = r.s === code; if (!good) fails++; console.log((good ? "ok   " : "FAIL ") + r.s + " (refused) " + name + " " + (r.j && r.j.error ? r.j.error : "")); };
const day = (d = 0) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);

// ---- stop reasons carry a planned tag
const reasons = need("reasons", await call("GET", "/care/reasons"));
ok("Changeover is planned, Break down is not", reasons.find((r) => r.name === "Changeover")?.planned === true && reasons.find((r) => r.name === "Break down")?.planned === false);
ok("Planned maintenance reason exists", !!reasons.find((r) => r.name === "Planned maintenance" && r.planned));

// ---- failure modes by machine type
const wm = need("failure modes for a loom", await call("GET", "/care/failure-modes?machine=WM1"));
ok("loom list has weaving and any-machine modes, no knitting ones", wm.some((m) => m.name === "Broken weft") && wm.some((m) => m.name === "Electrical fault") && !wm.some((m) => m.name === "Needle broken"));
ok("knitting list differs", (await call("GET", "/care/failure-modes?machine=KM1")).j.some((m) => m.name === "Needle broken"));

// leave nothing open from an earlier run
for (const b of (await call("GET", "/care/breakdowns?machine=WM1&open=1")).j) await call("POST", "/care/breakdowns/" + b.id + "/close", {});
// ---- breakdown from the tablet: marks the machine down, refuses bad input
refuse("breakdown with no failure", await call("POST", "/care/breakdowns", { machine: "WM1" }));
refuse("breakdown with a failure from another machine type", await call("POST", "/care/breakdowns", { machine: "WM1", failureMode: "Needle broken" }));
refuse("breakdown on an unknown machine", await call("POST", "/care/breakdowns", { machine: "NOPE", failureMode: "Other" }), 404);
refuse("breakdown start in the future", await call("POST", "/care/breakdowns", { machine: "WM1", failureMode: "Other", startedAt: new Date(Date.now() + 36e5).toISOString() }));
const bd = need("raise breakdown (tablet)", await call("POST", "/care/breakdowns", { machine: "WM1", failureMode: "Broken weft", description: "Check check", operator: "602 Alex" }));
let tile = need("tile after breakdown", await call("GET", "/floor/machines/WM1"));
ok("machine is marked down with the breakdown on its tile", tile.status === "down" && tile.state === "down" && tile.breakdown?.id === bd.id && !!tile.risk);
refuse("second open breakdown on the same machine", await call("POST", "/care/breakdowns", { machine: "WM1", failureMode: "Other" }));
ok("a down machine is in the planner as down", (await call("GET", "/plan/board?dept=weaving")).j.machines.find((m) => m.code === "WM1")?.status === "down");
ok("stop was created so the lost time counts", (await call("GET", "/floor/machines/WM1")).j.stops.length === 1);

// spares and parts
const CODE = "T-NEEDLE-" + Date.now();
const sp = need("add a spare", await call("POST", "/care/spares", { code: CODE, name: "Needle test", onHand: 10, minQty: 4, unitCost: 12.5 }));
refuse("duplicate spare code", await call("POST", "/care/spares", { code: CODE, name: "x" }));
refuse("negative stock", await call("POST", "/care/spares", { code: "T-BAD", name: "x", onHand: -1 }));
refuse("close with no quantity on a part", await call("POST", "/care/breakdowns/" + bd.id + "/close", { parts: [{ spareId: sp.id }] }));
need("close breakdown with a part and cost", await call("POST", "/care/breakdowns/" + bd.id + "/close", { fixedBy: "Mech 1", rootCause: "Worn weft finger", action: "Replaced", cost: 150, parts: [{ spareId: sp.id, qty: 7 }] }));
tile = (await call("GET", "/floor/machines/WM1")).j;
ok("machine is working again and the stop is closed", tile.status === "ok" && tile.stops.length === 0 && !tile.breakdown);
const spares = (await call("GET", "/care/spares")).j; const mine = spares.find((s) => s.code === CODE);
ok("part taken off the shelf, now below minimum", mine.onHand === 3 && mine.low === true);
refuse("take more than is on hand", await call("POST", "/care/spares/" + sp.id + "/adjust", { delta: -50 }));
need("receive stock", await call("POST", "/care/spares/" + sp.id + "/adjust", { delta: 10 }));
refuse("close twice", await call("POST", "/care/breakdowns/" + bd.id + "/close", {}));
const one = (await call("GET", "/care/breakdowns/" + bd.id)).j;
ok("breakdown shows minutes, parts cost and status", one.status === "closed" && one.partsCost === 87.5 && one.parts.length === 1, "partsCost " + one.partsCost);

// office log after the event, then a repeat on the same machine and mode
const t0 = Date.now();
for (const k of [1, 2]) need("log past breakdown " + k, await call("POST", "/care/breakdowns", { machine: "WM1", failureMode: "Broken weft", startedAt: new Date(t0 - k * 864e5).toISOString(), endedAt: new Date(t0 - k * 864e5 + 45 * 6e4).toISOString(), markDown: false, fixedBy: "Mech 2" }));
refuse("end before start", await call("POST", "/care/breakdowns", { machine: "WM1", failureMode: "Other", startedAt: new Date(t0 - 36e5).toISOString(), endedAt: new Date(t0 - 2 * 36e5).toISOString() }));
const rep = need("repeat offenders", await call("GET", "/care/repeat?days=30"));
ok("WM1 and Broken weft come back as repeat offenders", rep.machines.some((m) => m.machine === "WM1" && m.count >= 3) && rep.modes.some((m) => m.machine === "WM1" && m.failureMode === "Broken weft"));
const hist = need("machine history", await call("GET", "/care/machines/WM1/history"));
ok("history lists the breakdowns with a cost", hist.breakdowns.length >= 3 && hist.cost >= 237.5, "cost " + hist.cost);
const dt = need("downtime planned vs unplanned", await call("GET", "/care/downtime?from=" + day(-30) + "&to=" + new Date().toISOString()));
ok("downtime report adds up", dt.plannedMin + dt.unplannedMin === dt.byReason.reduce((a, r) => a + r.minutes, 0));

// ---- services by days and by running hours
refuse("service with no interval", await call("POST", "/care/services", { machine: "WM2", name: "Grease" }));
refuse("service on an unknown machine", await call("POST", "/care/services", { machine: "NOPE", name: "Grease", every: 30 }), 404);
const s1 = need("service by days (last done 40 days ago)", await call("POST", "/care/services", { machine: "WM2", name: "Grease and check", basis: "days", every: 30, lastDoneAt: new Date(Date.now() - 40 * 864e5).toISOString() }));
const s2 = need("service by running hours", await call("POST", "/care/services", { machines: ["WM2", "KM1"], name: "Full service", basis: "hours", every: 500 }));
const due = need("due list", await call("GET", "/care/services/due"));
ok("the 40-day service is overdue, the new hours ones are not due", due.some((s) => s.id === s1.ids[0] && s.state === "overdue") && !due.some((s) => s2.ids.includes(s.id)));
refuse("done with no name when none is signed in is allowed in demo, but a future date is not", await call("POST", "/care/services/" + s1.ids[0] + "/done", { by: "Mech 1", at: new Date(Date.now() + 864e5).toISOString() }));
need("done and signed", await call("POST", "/care/services/" + s1.ids[0] + "/done", { by: "Mech 1", note: "All good" }));
ok("no longer due, in the log", !(await call("GET", "/care/services/due")).j.some((s) => s.id === s1.ids[0]) && (await call("GET", "/care/services/log?machine=WM2")).j.some((l) => l.doneBy === "Mech 1"));

// ---- planned stops move the plan
const board = (await call("GET", "/plan/board?dept=weaving")).j;
const job = board.jobs.find((j) => j.machine && j.kind === "main" && ["planned", "ready", "running", "stopped", "draft"].includes(j.status) && j.plannedEnd && j.machine !== "WM1");
if (!job) { ok("found a planned job to test planned stops", false); } else {
  const before = new Date(job.plannedEnd).getTime();
  refuse("planned stop with the end before the start", await call("POST", "/care/blocks", { machine: job.machine, startsAt: new Date().toISOString(), endsAt: new Date(Date.now() - 6e4).toISOString() }));
  const blk = need("add a 3-day planned stop on " + job.machine, await call("POST", "/care/blocks", { machine: job.machine, startsAt: new Date(Date.now() - 36e5).toISOString(), endsAt: new Date(Date.now() + 3 * 864e5).toISOString(), kind: "service", note: "Check check" }));
  const b2 = (await call("GET", "/plan/board?dept=weaving")).j; const after = new Date(b2.jobs.find((j) => j.id === job.id).plannedEnd).getTime();
  ok("the job finishes later and the board carries the block", after > before && b2.blocks.some((x) => x.id === blk.id), "moved by " + Math.round((after - before) / 36e5) + " h");
  need("remove the planned stop", await call("DELETE", "/care/blocks/" + blk.id));
  // the plan is worked out from "now", so it comes back to within the time this check took, not to the millisecond
  const back = new Date((await call("GET", "/plan/board?dept=weaving")).j.jobs.find((j) => j.id === job.id).plannedEnd).getTime();
  ok("the plan goes back", Math.abs(back - before) < 120e3, "off by " + Math.round((back - before) / 1000) + " s");
}

// ---- calls for help
refuse("call with no type", await call("POST", "/calls", { machine: "WM2" }));
refuse("call for an unknown machine", await call("POST", "/calls", { kind: "stores", machine: "NOPE" }), 404);
need("lower the escalation limit to test the climb", await call("PUT", "/settings/callEscalateMin1", { value: 0.02 }));
await new Promise((r) => setTimeout(r, 5500)); // settings are cached for 5 seconds
const c = need("raise a maintenance call", await call("POST", "/calls", { kind: "maintenance", machine: "WM2", note: "Loud noise", operator: "602 Alex" }));
ok("the same call is not raised twice", (await call("POST", "/calls", { kind: "maintenance", machine: "WM2" })).j.duplicate === true);
await new Promise((r) => setTimeout(r, 1500));
let open = (await call("GET", "/calls/open")).j; let mc = open.calls.find((x) => x.id === c.id);
ok("an unanswered call climbs to level 2 and goes red", mc.level === 2 && open.red >= 1 && mc.with === "Supervisor", "with " + mc.with);
need("answer it", await call("POST", "/calls/" + c.id + "/ack", { by: "Mech 1" }));
refuse("answer it again", await call("POST", "/calls/" + c.id + "/ack", { by: "Mech 2" }));
mc = (await call("GET", "/calls/open")).j.calls.find((x) => x.id === c.id);
ok("answered calls stop climbing", mc.state === "answered" && mc.level === 1);
need("close with a note", await call("POST", "/calls/" + c.id + "/close", { by: "Mech 1", note: "Belt tightened" }));
ok("closed call leaves the bell", !(await call("GET", "/calls/open")).j.calls.some((x) => x.id === c.id));
const rp = need("response report", await call("GET", "/calls/report"));
ok("report counts the call and its escalation", rp.byKind.some((k) => k.kind === "maintenance" && k.calls >= 1 && k.answered >= 1 && k.escalated >= 1));
need("put the limit back", await call("PUT", "/settings/callEscalateMin1", { value: 5 }));

// ---- shift assignments feed "my machines"
refuse("assign on a bad date", await call("PUT", "/care/assignments", { day: "soon", machine: "WM2", operator: "602" }));
refuse("assign to a clock number that does not exist", await call("PUT", "/care/assignments", { day: day(), shift: "day", machine: "WM2", operator: "99999" }));
need("assign WM2 and KM1 to 602", await call("PUT", "/care/assignments", { day: day(), shift: "day", machine: "WM2", operator: "602" }));
need("assign KM1", await call("PUT", "/care/assignments", { day: day(), shift: "day", machine: "KM1", operator: "602" }));
const mine602 = (await call("GET", "/floor/operator/602")).j.assigned || [];
ok("the operator's assigned machines come back", mine602.includes("KM1") && mine602.includes("WM2"), mine602.join());
need("hand KM1 to another operator", await call("PUT", "/care/assignments", { day: day(), shift: "day", machine: "KM1", operator: "623" }));
ok("one operator per machine", (await call("GET", "/care/assignments?day=" + day())).j.rows.filter((r) => r.machine === "KM1").length === 1);
need("copy to tomorrow", await call("POST", "/care/assignments/copy", { from: day(), to: day(1), shift: "day" }));
for (const m of ["WM2", "KM1"]) await call("PUT", "/care/assignments", { day: day(), shift: "day", machine: m, operator: "" });
for (const m of ["WM2", "KM1"]) await call("PUT", "/care/assignments", { day: day(1), shift: "day", machine: m, operator: "" });

// ---- the floor write endpoints are safe to send twice (offline retry)
const key = "check-care-" + Date.now();
const w1 = await call("POST", "/floor/waste", { dept: "weaving", machine: "WM2", category: "Weft", kg: 0.5, operator: "602 Alex" }, { "Idempotency-Key": key });
const w2 = await call("POST", "/floor/waste", { dept: "weaving", machine: "WM2", category: "Weft", kg: 0.5, operator: "602 Alex" }, { "Idempotency-Key": key });
ok("a repeat with the same key gets the first answer and is not saved twice", w1.s === 201 && w2.s === 201 && w2.h.get("idempotent-replay") === "true");

const sum = need("care summary", await call("GET", "/care/summary"));
ok("summary has the four counts", ["openBreakdowns", "lowSpares", "servicesOverdue", "servicesSoon"].every((k) => typeof sum[k] === "number"));
console.log(fails ? "\n" + fails + " check(s) FAILED" : "\nAll care checks passed");
process.exit(fails ? 1 : 0);
