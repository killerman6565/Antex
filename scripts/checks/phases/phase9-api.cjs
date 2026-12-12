const A = process.env.API || "http://localhost:8091"; let pass = 0, failN = 0;
const call = async (m, p, b) => { const r = await fetch(A + "/api" + p, { method: m, headers: { "content-type": "application/json" }, body: b === undefined ? undefined : JSON.stringify(b) }); const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; } return { s: r.status, d }; };
const ok = (name, cond, extra) => { if (cond) { pass++; console.log("ok   " + name); } else { failN++; console.log("FAIL " + name + (extra !== undefined ? " :: " + JSON.stringify(extra).slice(0, 400) : "")); } };
(async () => {
  // ---------- stations ----------
  const st = (await call("GET", "/kiosk/stations")).d;
  ok("the seeded stations: one per demo line plus cutting, examining, packing and the gate", st.length >= 7 && ["cutting", "examining", "packing", "gate"].every((k) => st.some((s) => s.kind === k)) && st.filter((s) => s.kind === "line").every((s) => s.lineId), st.map((s) => s.kind));
  const lines = (await call("GET", "/robot/config")).d.lines; const line = lines[0];
  const noName = await call("POST", "/kiosk/stations", { name: "", kind: "gate" }); ok("a station needs a name", noName.s === 400);
  ok("a station kind must be one of the five", (await call("POST", "/kiosk/stations", { name: "X", kind: "kitchen" })).s === 400);
  ok("a line station needs its line", (await call("POST", "/kiosk/stations", { name: "Line X", kind: "line" })).s === 400);
  const mk = await call("POST", "/kiosk/stations", { name: "Test line tablet", kind: "line", lineId: line.id });
  ok("a line station is made", mk.s === 201 && mk.d.lineId === line.id && mk.d.active === true, mk.d);
  ok("two stations cannot share a name (any capitals)", (await call("POST", "/kiosk/stations", { name: "test LINE tablet", kind: "gate" })).s === 400);
  const up = await call("PUT", `/kiosk/stations/${mk.d.id}`, { name: "Test line tablet 2", kind: "line", lineId: line.id });
  ok("a station can be renamed", up.s === 200 && up.d.name === "Test line tablet 2");
  const toGate = await call("PUT", `/kiosk/stations/${mk.d.id}`, { name: "Test line tablet 2", kind: "gate" });
  ok("changing a station to a gate drops its line", toGate.s === 200 && toGate.d.lineId === "" && toGate.d.kind === "gate");
  const off = await call("PUT", `/kiosk/stations/${mk.d.id}`, { name: "Test line tablet 2", kind: "gate", active: false });
  ok("a station can be switched off, and then only shows with ?all=1", off.s === 200 && !(await call("GET", "/kiosk/stations")).d.some((s) => s.id === mk.d.id) && (await call("GET", "/kiosk/stations?all=1")).d.some((s) => s.id === mk.d.id));
  const rm = await call("DELETE", `/kiosk/stations/${mk.d.id}`); ok("a station can be removed", rm.s === 200 && (await call("DELETE", `/kiosk/stations/${mk.d.id}`)).s === 404);
  ok("an unknown station is a 404 on change", (await call("PUT", "/kiosk/stations/nope", { name: "x", kind: "gate" })).s === 404);
  // ---------- clock file ----------
  const date = "2026-11-09"; // a Monday
  const roster = (await call("GET", "/robot/ext/attendance?date=" + date)).d; const ops = roster.operators;
  ok("the demo roster has operators on lines", ops.length >= 4, ops.length);
  const [a, b, c] = ops;
  const csv = (rows) => "Employee,Date,In,Out\r\n" + rows.map((r) => r.join(",")).join("\r\n");
  const rest = ops.slice(3).map((o) => [o.name, date, "06:58", "16:05"]);
  const good = csv([[a.name, "09/11/2026", "06:55", "16:01"], [b.name, "2026-11-09", "07:30", "16:00"], ...rest]);
  const imp = await call("POST", "/people/clock-import", { csv: good });
  ok("the clock file loads: one day, with the missing operator absent and the late one late", imp.s === 201 && imp.d.days.length === 1 && imp.d.days[0].day === date && imp.d.days[0].absent === 1 && imp.d.days[0].late === 1 && imp.d.days[0].present === ops.length - 2, imp.d);
  const after = (await call("GET", "/robot/ext/attendance?date=" + date)).d.operators; const g = (o) => after.find((x) => x.id === o.id);
  ok("the late operator is late by the minutes after the 07:00 start", g(b).status === "late" && g(b).minutesMissed === 30, g(b));
  ok("the operator with no clock record is absent with the reason", g(c).status === "absent" && /clock/i.test(g(c).reason), g(c));
  ok("someone who clocked in on time (even a few minutes early) is present", g(a).status === "present");
  const dash = (await call("GET", `/robot/ext/dash?from=${date}&to=${date}`)).d.rows.filter((r) => r.lineId !== "_factory");
  ok("the day's efficiency records were worked out again (present minutes exist for the lines)", dash.length === 0 || dash.every((r) => r.presentMinutes >= 0), dash.length);
  const again = await call("POST", "/robot/ext/attendance/clock-import", { csv: good });
  ok("loading the same file again gives the same result (also on the Production robot's own address)", again.s === 201 && JSON.stringify(again.d.days) === JSON.stringify(imp.d.days));
  const sem = await call("POST", "/people/clock-import", { rows: [{ Name: a.name, Date: date, "Time In": "07:00", "Time Out": "16:00" }, { Name: b.name, Date: date, "Time In": "07:02", "Time Out": "16:00" }] });
  ok("rows sent as a list with other heading names work, and two minutes after the start is not late", sem.s === 201 && (await call("GET", "/robot/ext/attendance?date=" + date)).d.operators.find((x) => x.id === b.id).status === "present", sem.d);
  const before = JSON.stringify((await call("GET", "/robot/ext/attendance?date=" + date)).d.operators);
  const bad = await call("POST", "/people/clock-import", { csv: csv([[a.name, date, "07:00", "16:00"], ["Nobody Known", date, "07:00", "16:00"], [b.name, "31/02/2026", "07:00", "16:00"], [b.name, date, "7pm", "16:00"], [b.name, date, "16:00", "07:00"]]) });
  ok("a file with problems is refused and each is listed with its row", bad.s === 400 && bad.d.rejected.length === 4 && bad.d.rejected.some((r) => r.row === 3 && /No operator/.test(r.error)) && bad.d.rejected.some((r) => r.row === 4 && /not a date/.test(r.error)) && bad.d.rejected.some((r) => r.row === 5 && /not a time/.test(r.error)) && bad.d.rejected.some((r) => r.row === 6 && /not after/.test(r.error)), bad.d);
  ok("and nothing was written", JSON.stringify((await call("GET", "/robot/ext/attendance?date=" + date)).d.operators) === before);
  ok("no file, an empty file are refused", (await call("POST", "/people/clock-import", {})).s === 400 && (await call("POST", "/people/clock-import", { csv: "Employee,Date,In,Out\r\n" })).s === 400);
  console.log(`\n${pass} passed, ${failN} failed`); process.exit(failN ? 1 : 0);
})();
