// Targets come from Settings, Targets: change one once and the report, the tablet and the screens' lookups all show it; an earlier period keeps the earlier target.
// Run against a throwaway API with sample data: AX_API=http://127.0.0.1:PORT node scripts/antex/check-targets.mjs
const B = (process.env.AX_API || "http://127.0.0.1:8091") + "/api/ax";
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j }; };
const check = (name, good, seen = "") => { console.log((good ? "ok   " : "FAIL ") + name + (seen ? " (" + seen + ")" : "")); };
const get = async (p) => (await call("GET", p)).j;
const put = (body) => call("PUT", "/targets", body);

const page = await get("/targets");
const today = page.today;
check("the starting targets are there and marked est.", ["uptime_pct", "waste_pct", "reject_kg_week", "first_pass_pct"].every((k) => page.now[""][k]?.est), JSON.stringify(Object.keys(page.now[""])));
check("yarn waste has a target without Advanced mode", page.now[""].waste_pct?.value > 0);
const knit = page.now.knitting.reject_pct;
check("knitting has its own reject target", knit?.scope === "dept", JSON.stringify(knit));

const lastMonth = async () => (await get("/reports/rejects?from=" + today.slice(0, 4) + "-01-01&to=" + today.slice(0, 4) + "-01-31")).byDept.find((d) => d.dept === "knitting");
const newValue = 0.8;
check("a new target is saved", (await put({ kind: "reject_pct", scope: "dept", key: "knitting", value: newValue })).s === 200);
const rej = await get("/reports/rejects?from=" + today + "&to=" + today);
const row = rej.byDept.find((d) => d.dept === "knitting");
check("the rejects report shows it", !row || row.target === newValue, JSON.stringify(row?.target));
const lk = await get("/lookups");
check("Home and the dashboards read it (lookups)", lk.targets.knitting.reject_pct.value === newValue);
check("a saved target is no longer an estimate", lk.targets.knitting.reject_pct.est === false);
const km = (await get("/lookups")).machines.find((m) => m.dept === "knitting" && m.kind === "production") || (await get("/floor/machines?dept=knitting"))[0];
const tile = await get("/floor/machines/" + encodeURIComponent(km.code));
check("the tablet shows it", tile.rejects?.targetPct === newValue, JSON.stringify(tile.rejects));
const old = await lastMonth();
check("an earlier period keeps the earlier target", !old || old.target === knit.value, JSON.stringify(old?.target));

check("a weekly kg target reaches the tablet", (await put({ kind: "reject_kg_week", scope: "machine", key: km.code, value: 4 })).s === 200 && (await get("/floor/machines/" + encodeURIComponent(km.code))).rejects.capKg === 4);
check("taking it away goes back to the factory figure", (await put({ kind: "reject_kg_week", scope: "machine", key: km.code, value: null })).s === 200 && (await get("/floor/machines/" + encodeURIComponent(km.code))).rejects.capKg === page.now[""].reject_kg_week.value);
check("an uptime target changes the report and the chart line", (await put({ kind: "uptime_pct", scope: "factory", value: 70, warn: 60 })).s === 200 && (await get("/reports/uptime?from=" + today + "&to=" + today)).total.target === 70);
check("the wall screen uses the factory uptime target", (await get("/tv")).kpis.target === 70);

check("a kind that does not exist is refused", (await put({ kind: "nonsense", value: 1 })).s === 400);
check("a machine that does not exist is refused", (await put({ kind: "reject_kg_week", scope: "machine", key: "ZZ9", value: 4 })).s === 400);
check("a negative target is refused", (await put({ kind: "waste_pct", value: -1 })).s === 400);
check("a percent over 100 is refused", (await put({ kind: "uptime_pct", value: 120 })).s === 400);
check("an amber line on the wrong side is refused", (await put({ kind: "uptime_pct", value: 80, warn: 90 })).s === 400);

const act = await get("/targets/actuals");
check("the record has 12 weeks for every department", act.weeks.length === 12 && Object.values(act.actual.uptime_pct).every((v) => v.length === 12));
check("a week with no waste weighed is not 0%", Object.values(act.actual.waste_pct).every((v) => v.every((x) => x === null || (x > 0 && x <= 100))));
