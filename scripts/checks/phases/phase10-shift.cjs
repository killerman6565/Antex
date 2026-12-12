const A = process.env.API || "http://localhost:8091"; let pass = 0, failN = 0;
const call = async (m, p, b) => { const r = await fetch(A + "/api" + p, { method: m, headers: { "content-type": "application/json" }, body: b === undefined ? undefined : JSON.stringify(b) }); const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; } return { s: r.status, d }; };
const ok = (name, cond, extra) => { if (cond) { pass++; console.log("ok   " + name); } else { failN++; console.log("FAIL " + name + (extra !== undefined ? " :: " + JSON.stringify(extra).slice(0, 400) : "")); } };
(async () => {
  const orig = (await call("GET", "/robot/shift")).d.shift;
  const lines = (await call("GET", "/robot/config")).d.lines; const l1 = lines[0].id, l2 = lines[1].id;
  const night = { id: "t-night", name: "Test night", breaks: [{ label: "Meal", start: "01:00", end: "01:30" }], slots: [
    { id: "s1", label: "22:00", start: "22:00", end: "23:00" }, { id: "s2", label: "23:00", start: "23:00", end: "00:00" }, { id: "s3", label: "00:00", start: "00:00", end: "01:00" }, { id: "s4", label: "01:00", start: "01:00", end: "02:00", shift: "Night" }, { id: "s5", label: "02:00", start: "02:00", end: "06:00" }] };
  const sat = { id: "t-sat", name: "Test Saturday", breaks: [], slots: [{ id: "s1", label: "07:00", start: "07:00", end: "12:00" }] };
  const base = { ...orig, patterns: [...orig.patterns, night, sat] };
  // weekends and one-off days
  const wk = { ...base, week: { ...base.week, sat: "t-sat" }, dayOverrides: { "2026-12-27": "t-sat" } };
  const r1 = await call("PUT", "/robot/shift", { shift: wk }); ok("a calendar with a Saturday pattern and a one-off Sunday saves", r1.s === 200, r1.d);
  const g = (await call("GET", "/robot/shift")).d.shift; ok("the night pattern keeps its minutes: 7.5 hours less the half-hour meal", g.patterns.find((p) => p.id === "t-night").slots.reduce((a, s) => a + s.minutes, 0) === 450);
  const d1 = (await call("GET", "/robot/shift/day?date=2026-11-21")).d; ok("Saturday 21 Nov works the Saturday pattern for 300 minutes", d1.working && d1.shiftMinutes === 300 && d1.pattern.id === "t-sat", d1);
  const d2 = (await call("GET", "/robot/shift/day?date=2026-12-27")).d; ok("the one-off Sunday works", d2.working && d2.shiftMinutes === 300);
  const d3 = (await call("GET", "/robot/shift/day?date=2026-11-22")).d; ok("a normal Sunday is closed", !d3.working && d3.reason === "weekend");
  // rotation for the factory and a line's own rotation
  const rot = { ...base, cycle: { name: "Crew A", anchor: "2026-11-16", days: ["standard", "standard", "standard", "standard", "", "", "", ""] }, lineOverrides: { [l2]: { cycle: { name: "Crew B", anchor: "2026-11-20", days: ["t-night", "t-night", "", ""] } } } };
  const r2 = await call("PUT", "/robot/shift", { shift: rot }); ok("a 4 on 4 off factory and a night line on 2 on 2 off save", r2.s === 200, r2.d);
  const f = async (day, line) => (await call("GET", "/robot/shift/day?date=" + day + (line ? "&lineId=" + line : ""))).d;
  ok("the factory works the 4th day of its block and rests the 5th", (await f("2026-11-19")).working && !(await f("2026-11-20")).working);
  ok("the factory works again on the 9th day", (await f("2026-11-24")).working);
  const n = await f("2026-11-20", l2); ok("the night line works its first rotation day with the night pattern, running to 06:00 the next day", n.working && n.pattern.id === "t-night" && n.startMinute === 1320 && n.endMinute === 1800, n);
  ok("the night line rests on days 3 and 4 of its rotation", !(await f("2026-11-22", l2)).working && !(await f("2026-11-23", l2)).working);
  ok("a line with no timetable of its own follows the factory", (await f("2026-11-20", l1)).working === false);
  const cfg = (await call("GET", "/robot/config")).d; ok("the old flat slot list still comes with the config (s1 to s9 at least)", cfg.slots.length >= 9 && cfg.shift.cycle && cfg.shift.cycle.days.length === 8);
  // bad input
  const bad1 = await call("PUT", "/robot/shift", { shift: { ...base, cycle: { anchor: "no", days: ["standard", ""] } } }); ok("a rotation without a proper start date is refused", bad1.s === 400 && /start date/.test(bad1.d.message), bad1.d);
  const bad2 = await call("PUT", "/robot/shift", { shift: { ...base, cycle: { anchor: "2026-11-16", days: ["ghost", ""] } } }); ok("a rotation using a pattern that does not exist is refused", bad2.s === 400);
  const bad3 = await call("PUT", "/robot/shift", { shift: { ...base, patterns: [{ ...night, slots: [{ id: "s1", start: "06:00", end: "06:00" }] }, ...orig.patterns] } }); ok("a slot that starts and ends at the same time is refused", bad3.s === 400);
  const bad4 = await call("PUT", "/robot/shift", { shift: { ...base, lineOverrides: { [l1]: { cycle: { anchor: "2026-11-16", days: ["", ""] } } } } }); ok("a rotation with no working day is refused", bad4.s === 400);
  // targets and efficiency use the night line's minutes
  const day = "2026-11-20"; const mins = (await call("GET", "/robot/minutes?date=" + day)); ok("the minutes endpoint still answers for a rotation day", mins.s === 200);
  const rb = await call("POST", "/robot/ext/rebuild", { from: "2026-11-16", to: "2026-11-25" }); ok("rebuilding days under a rotation and a night pattern works", rb.s === 200, rb.d);
  // restore
  const back = await call("PUT", "/robot/shift", { shift: orig }); ok("the original calendar is restored", back.s === 200);
  const rb2 = await call("POST", "/robot/ext/rebuild", { from: "2026-11-16", to: "2026-11-25" }); ok("and rebuilds", rb2.s === 200);
  console.log(`${pass} passed, ${failN} failed`); process.exit(failN ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
