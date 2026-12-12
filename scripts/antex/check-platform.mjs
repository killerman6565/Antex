// Platform check: finder, shift report, huddle, skills, attendance, roster, backups and audit. Run against a sandbox API with sample data:
//   AX_API=http://127.0.0.1:8105 node scripts/antex/check-platform.mjs
// It writes a few rows (a shift report, an action, one skill, attendance marks) and one backup file; use a sandbox, not live data.
const B = (process.env.AX_API || "http://127.0.0.1:8091") + "/api/ax";
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j, r }; };
let fails = 0;
const ok = (n, c, extra = "") => { if (!c) fails++; console.log((c ? "ok   " : "FAIL ") + n + (extra ? " " + extra : "")); };
const status = (n, r, code) => ok(n, r.s === code, "(" + r.s + (r.s !== code ? " " + JSON.stringify(r.j).slice(0, 200) : "") + ")");
const today = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);

// finder
const orders = (await call("GET", "/orders?limit=1")).j; const someOrder = (orders.rows || orders)[0];
let f = await call("GET", "/shift/find?q=" + encodeURIComponent(someOrder ? someOrder.no : "Sample")); status("find orders", f, 200); ok("find returns hits", Array.isArray(f.j) && f.j.length > 0);
f = await call("GET", "/shift/find?q=a"); ok("find ignores one letter", Array.isArray(f.j) && f.j.length === 0);
f = await call("GET", "/shift/find?q=" + encodeURIComponent("100%_\\")); status("find survives wildcard characters", f, 200);

// shift report
const auto = await call("GET", "/shift/auto?dept=knitting"); status("auto figures", auto, 200); ok("auto has output and stops", typeof auto.j.outputM === "number" && Array.isArray(auto.j.stops));
status("auto needs a department", await call("GET", "/shift/auto"), 400);
status("report refuses a future day", await call("POST", "/shift/reports", { dept: "knitting", day: "2999-01-01", supervisor: "Test" }), 400);
status("report refuses unknown department", await call("POST", "/shift/reports", { dept: "nope", supervisor: "Test" }), 400);
const rep = await call("POST", "/shift/reports", { dept: "decor", day: "2026-01-05", shift: "night", note: "Check run", supervisor: "Test supervisor" });
ok("report saved and signed", rep.s === 201 || rep.s === 409, "(" + rep.s + ")");
status("same report twice is refused", await call("POST", "/shift/reports", { dept: "decor", day: "2026-01-05", shift: "night", supervisor: "Test supervisor" }), 409);
const list = await call("GET", "/shift/reports?dept=decor"); ok("reports listed", Array.isArray(list.j) && list.j.some((r) => r.note === "Check run"));

// huddle
const h = await call("GET", "/shift/huddle"); status("huddle", h, 200); ok("huddle parts", h.j.yesterday && h.j.plan && Array.isArray(h.j.blockers) && Array.isArray(h.j.actions));
status("action needs text", await call("POST", "/shift/actions", { owner: "x" }), 400);
const act = await call("POST", "/shift/actions", { text: "Check platform script", owner: "Test", due: today }); status("action added", act, 201);
status("action done", await call("POST", "/shift/actions/" + act.j.id + "/done", {}), 200);
status("unknown action", await call("POST", "/shift/actions/999999/done", {}), 404);

// skills, attendance, roster
// people arrive with no department: put two into knitting so the matrix has someone in it
const everyone = (await call("GET", "/people")).j; const all = everyone.rows || everyone;
for (const x of all.filter((x) => !x.dept && x.role === "operator").slice(0, 2)) await call("PUT", "/people/" + x.clock, { dept: "knitting" });
const sk = await call("POST", "/hr/skills/from-machines", { dept: "knitting" }); status("skills from machines", sk, 200);
const skills = (await call("GET", "/hr/skills?dept=knitting")).j; ok("skills matrix", skills.skills.length > 0 && skills.people.length >= 0, skills.skills.length + " skills, " + skills.people.length + " people");
const person = (await call("GET", "/people?dept=knitting")).j; const people = person.rows || person; const p = people.find((x) => x.role === "operator") || people[0];
if (p && skills.skills[0]) {
  status("set skill level", await call("PUT", "/hr/skills-level", { clock: p.clock, skillId: skills.skills[0].id, level: 3 }), 200);
  status("skill level above 4 refused", await call("PUT", "/hr/skills-level", { clock: p.clock, skillId: skills.skills[0].id, level: 9 }), 400);
  const m = (await call("GET", "/lookups")).j.machines.find((x) => x.dept === "knitting" && x.kind === "production");
  const chk = await call("GET", "/hr/skills/check?clock=" + encodeURIComponent(p.clock) + "&machine=" + encodeURIComponent(m.code)); status("skill check", chk, 200);
  status("skill check unknown machine", await call("GET", "/hr/skills/check?clock=" + p.clock + "&machine=NOPE"), 400);
  status("attendance saved", await call("PUT", "/hr/attendance", { day: today, marks: [{ clock: p.clock, status: "late" }] }), 200);
  status("attendance bad status", await call("PUT", "/hr/attendance", { day: today, marks: [{ clock: p.clock, status: "drunk" }] }), 400);
  const att = (await call("GET", "/hr/attendance?day=" + today + "&dept=knitting")).j; ok("attendance reads back", att.people.find((x) => x.clock === p.clock)?.status === "late");
  status("roster set", await call("PUT", "/hr/roster", { day: today, clock: p.clock, shift: "Night" }), 200);
  status("roster bad shift", await call("PUT", "/hr/roster", { day: today, clock: p.clock, shift: "Whenever" }), 400);
  await call("PUT", "/hr/roster", { day: today, clock: p.clock, shift: "" }); await call("PUT", "/hr/attendance", { day: today, marks: [{ clock: p.clock, status: "" }] });
}

// backups and audit
const run = await call("POST", "/admin/backups/run", {}); status("backup run", run, 201); ok("backup has tables", run.j.tables > 20, run.j.tables + " tables, " + run.j.rows + " rows");
const bl = (await call("GET", "/admin/backups")).j; ok("backup listed", bl.rows.some((r) => r.name === run.j.name));
const dl = await fetch(B + "/admin/backups/" + run.j.name); ok("backup downloads", dl.status === 200 && (await dl.arrayBuffer()).byteLength === run.j.bytes);
status("backup name is checked", await call("GET", "/admin/backups/..%2f..%2fpackage.json"), 400);
const au = await call("GET", "/admin/audit?kind=shift_report"); status("audit by kind", au, 200); ok("audit shows the report", au.j.rows.some((r) => /Shift report/.test(r.text)));
status("audit by person and page", await call("GET", "/admin/audit?person=Test&page=0"), 200);

console.log(fails ? "\n" + fails + " check(s) FAILED" : "\nAll platform checks passed");
process.exit(fails ? 1 : 0);
