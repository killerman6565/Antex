// R8 and R9: the operation bulletin drives the style's SMV; load against capacity by week.  API=http://localhost:8091 node scripts/checks/r8-r9-bulletin-load.mjs
const API = (process.env.API || "http://localhost:8080").replace(/\/$/, "") + "/api";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const j = async (p, o) => { const r = await fetch(API + p, o); return { s: r.status, b: await r.json().catch(() => null) }; };
const send = (m, body) => ({ method: m, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const styles = (await j("/plm/styles")).b; const st = styles[0];
let bul = (await j("/plm/styles/" + st.id + "/operations")).b;
ok(bul.operations.length > 0, "the seeded style has operations (" + bul.operations.length + ")");
ok(Math.abs(bul.smvFromBulletin - bul.operations.reduce((a, o) => a + o.seconds, 0) / 60) < 0.01, "SMV from the list is the sum of its seconds");
const sty = (await j("/plm/styles/" + st.id)).b; ok(Math.abs(Number(sty.smv) - bul.smvFromBulletin) < 0.011 && sty.smvSource === "bulletin", "the style's SMV equals the bulletin (" + sty.smv + ")");
// edit: change one operation's time, add one
const ops = bul.operations.map((o) => ({ name: o.name, operationId: o.operationId, machineTypeId: o.machineTypeId, seconds: o.seconds, skillLevel: o.skillLevel, instruction: o.instruction }));
ops[0].seconds = ops[0].seconds + 60; ops.push({ name: "Check test op", operationId: "", machineTypeId: "", seconds: 30, skillLevel: 2, instruction: "Check the label" });
const put = await j("/plm/styles/" + st.id + "/operations", send("PUT", { operations: ops }));
ok(put.s === 200 && Math.abs(put.b.smvFromBulletin - bul.smvFromBulletin - 1.5) < 0.02, "saving changes the SMV by the added 90 seconds (" + bul.smvFromBulletin + " to " + put.b.smvFromBulletin + ")");
ok(Math.abs(Number((await j("/plm/styles/" + st.id)).b.smv) - put.b.smvFromBulletin) < 0.011, "the style carries the new SMV");
ok((await j("/plm/styles/" + st.id + "/operations", send("PUT", { operations: [{ name: "", seconds: 5 }] }))).s === 400, "an operation with no name is refused");
ok((await j("/plm/styles/" + st.id + "/operations/from-benchmark", send("POST", {}))).s === 400, "copying over an existing list needs replace");
ok(put.b.machinesNeeded.length > 0 && put.b.machinesNeeded.every((m) => typeof m.usable === "number"), "machines needed are checked against the asset register");
ok(put.b.operations.some((o) => o.operatorsAbleToDoIt !== null), "skills cover is checked against the skills matrix");
// by order
const job = (await j("/om/orders")).b.find((o) => o.styleId === st.id); if (job) { const bo = (await j("/plm/bulletin/by-order/" + job.id)).b; ok(bo.operations.length === ops.length && bo.operations[0].instruction !== undefined, "the balance screens read the style's list by job"); }
// planning efficiency / costing follow SMV? orders plan uses style smv
// load
const L = (await j("/robot/planning/load?weeks=8")).b;
ok(L.weeks.length === 8 && L.lines.length > 0, "load by week has 8 weeks and " + L.lines.length + " lines");
ok(L.lines.every((l) => l.weeks.length === 8 && l.weeks.every((w) => w.capacity >= 0 && w.load >= 0)), "every line has capacity and load for every week");
ok(L.total.every((t, i) => t.capacity === L.lines.reduce((a, l) => a + l.weeks[i].capacity, 0)), "factory capacity is the sum of the lines");
ok(L.total.some((t) => t.load > 0), "the plan puts some load on the weeks");
ok(typeof L.unplanned.jobs === "number" && L.unplanned.rows.length <= 60, "work not on the board is listed (" + L.unplanned.jobs + ")");
console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
