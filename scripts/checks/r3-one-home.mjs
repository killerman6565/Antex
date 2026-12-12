// R3: each fact has one home and every reader agrees. Run against a seeded API:  API=http://localhost:8091 node scripts/checks/r3-one-home.mjs
const API = (process.env.API || "http://localhost:8080").replace(/\/$/, "") + "/api";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; } else { fail++; console.log("FAIL", m); } };
const j = async (p, o) => { const r = await fetch(API + p, o); let b = null; try { b = await r.json(); } catch { /* none */ } return { s: r.status, b }; };
const send = (m, body) => ({ method: m, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

// 1 Reason lists: one table, read by the four old places
const kinds = { lost_time: async () => (await j("/robot/config")).b.lostReasons.map((x) => x.reason), defect: async () => (await j("/robot/config")).b.defectTypes, late: async () => (await j("/om/config")).b.settings.lateReasons, absence: async () => (await j("/ref")).b.absenceReasons.map((x) => x.name) };
for (const [k, read] of Object.entries(kinds)) {
  const codes = (await j("/reasons?kind=" + k)).b.reasons.map((r) => r.name);
  const seen = await read();
  ok(codes.length > 0, k + " has reasons stored");
  ok(codes.every((n) => seen.includes(n)), k + ": every stored reason is offered where it is used (" + codes.length + " vs " + seen.length + ")");
}
const add = await j("/reasons", send("POST", { kind: "defect", name: "R3 check defect" }));
ok(add.s === 201, "a reason can be added");
ok((await kinds.defect()).includes("R3 check defect"), "a new defect type shows in the robot settings at once");
const off = await j("/reasons/" + add.b.id, send("PUT", { active: false }));
ok(off.s === 200 && !(await kinds.defect()).includes("R3 check defect"), "switching a reason off removes it from the pick list");
const lt = (await j("/reasons?kind=lost_time")).b.reasons[0];
await j("/reasons/" + lt.id, send("PUT", { flags: { offStandard: true } }));
ok((await j("/robot/config")).b.lostReasons.find((x) => x.reason === lt.name).offStandard === true, "the outside-the-line's-control flag is read by the robot");
await j("/reasons/" + lt.id, send("PUT", { flags: lt.flags }));
// the old editor writes to the same place
const cfg = (await j("/robot/config")).b;
await j("/robot/config", send("PUT", { ...cfg, defectTypes: [...cfg.defectTypes, "R3 old editor defect"] }));
ok((await j("/reasons?kind=defect")).b.reasons.some((r) => r.name === "R3 old editor defect"), "a save from the old robot settings lands in the reason lists");

// 2 Planning efficiency per line
const pl = (await j("/robot/planning")).b;
ok(pl.lines.length > 0, "planning efficiency lists the lines");
const line = pl.lines[0];
ok((await j("/robot/planning/" + line.id, send("PUT", { efficiency: 70 }))).s === 400, "a change needs a reason");
const set = await j("/robot/planning/" + line.id, send("PUT", { efficiency: 71, reason: "R3 check", review: "2027-03-01" }));
ok(set.s === 200, "a change with a reason is saved");
const after = (await j("/robot/planning")).b.lines.find((l) => l.id === line.id);
ok(after.planned === 71 && after.reason === "R3 check" && after.history.length >= 1 && !!after.setAt, "who, when, why and the review date are kept");
const refLine = (await j("/ref")).b.lines.find((l) => String(l.id) === line.id);
ok(Number(refLine.efficiency) === 71, "the lines in Settings data show the same efficiency");
ok(refLine.minutesFromTimetable === true && Number(refLine.minutesPerDay) > 0, "line minutes per day come from the shift timetable (" + refLine.minutesPerDay + ")");

// 3 Costing capacity from the timetable, operators and planning efficiency
const cs = (await j("/costing/settings")).b;
ok(Array.isArray(cs.derivedKeys) && cs.derivedKeys.includes("hoursPerDay") && cs.derivedKeys.includes("operators") && cs.derivedKeys.includes("efficiency"), "costing derives hours, operators and efficiency");
ok(Number(cs.hoursPerDay) > 0 && Number(cs.hoursPerDay) <= 24, "hours per day is a real number (" + cs.hoursPerDay + ")");
const opsActive = (await j("/ref")).b.operators.filter((o) => o.active !== false).length;
ok(Number(cs.operators) === opsActive, "costing operators = active operators (" + opsActive + ")");
const lines = (await j("/ref")).b.lines.filter((l) => l.active !== false && l.robotLineId && Number(l.efficiency) > 0);
const w = lines.reduce((a, l) => a + (Number(l.operators) || 1), 0), eff = lines.reduce((a, l) => a + Number(l.efficiency) * (Number(l.operators) || 1), 0) / w;
ok(Math.abs(Number(cs.efficiency) - eff) < 0.15, "costing efficiency = crew-weighted planning efficiency (" + cs.efficiency + " vs " + eff.toFixed(1) + ")");
const typed = await j("/costing/settings", send("PUT", { ...cs, hoursPerDay: "7", manualKeys: ["hoursPerDay"] }));
ok(typed.s === 200 && (await j("/costing/settings")).b.hoursPerDay === "7", "a typed number is used when 'type my own' is ticked");
await j("/costing/settings", send("PUT", { ...cs, manualKeys: [] }));
ok((await j("/costing/settings")).b.hoursPerDay === cs.hoursPerDay, "unticking it goes back to the timetable");

// 4 Customers: one record
const nm = "R3 Customer " + Date.now() % 100000;
const sc = await j("/sales/customers", send("POST", { name: nm, paymentTermsDays: 45, currency: "ZAR" }));
ok(sc.s === 201, "a customer can be added in Sales");
ok((await j("/ref")).b.customers.some((c) => c.name === nm), "it is in the Settings customer list");
const rc = (await j("/ref")).b.customers; rc.push({ id: "r3x" + Date.now() % 100000, name: nm + " B", active: true });
await j("/ref/customers", send("PUT", rc));
ok((await j("/sales/customers")).b.some((c) => c.name === nm + " B"), "a customer added in Settings has terms in the customers table");

// 5 Machines come from the asset register
const reg = (await j("/ref")).b.machineRegister; const ms = (await j("/maintenance/machines")).b;
const owned = reg.reduce((a, r) => a + r.owned, 0), assets = ms.filter((m) => m.status !== "scrapped").length;
ok(reg.length > 0 && reg.every((r) => r.fromAssets), "the machine counts are read from the asset register");
ok(owned === assets, "owned machines " + owned + " = assets " + assets);

console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
