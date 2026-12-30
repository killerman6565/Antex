// A check can record a number: stretch at Antex's own times, red outside its limits, kept with its trend, and the odd rows from Fusion put right.
// AX_API=http://127.0.0.1:PORT AX_THROWAWAY=1 node scripts/antex/check-numbers.mjs   (a throwaway database)
const B = (process.env.AX_API || "http://127.0.0.1:8091") + "/api/ax";
if (!process.env.AX_THROWAWAY) { console.log("FAIL run this only against a throwaway database (AX_THROWAWAY=1)"); process.exit(1); }
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j }; };
const check = (name, good, seen = "") => { console.log((good ? "ok   " : "FAIL ") + name + (seen ? " (" + seen + ")" : "")); };
const get = async (p) => (await call("GET", p)).j;

const lists = await get("/checklists");
check("the header row is not a check", !lists.some((c) => c.code === "Code"));
check("drawcord is checked in braiding, not knitting", lists.find((c) => /Drawcord/.test(c.code))?.dept === "braiding");
const specs = await get("/quality/specs");
check("recovery sits next to stretch for elastic", ["knitting", "weaving"].every((d) => specs.some((s) => s.name === "Recovery" && s.dept === d)));
const stretch = specs.find((s) => s.name === "Stretch" && s.dept === "knitting");
check("stretch limits can be set", (await call("PUT", "/quality/specs/" + stretch.id, { name: "Stretch", unit: "%", min: 80, max: 100, target: 90, dept: "knitting", productCode: "", freqMin: 120 })).s === 200);

const jobs = (await get("/plan/board?dept=knitting")).jobs || [];
const running = jobs.find((j) => j.status === "running" && j.machine);
check("a knitting job is running in the sample", !!running, String(jobs.length));
const due = async () => (await get("/floor/checklists/due?dept=knitting&machine=" + encodeURIComponent(running.machine))).due;
const list = await due();
const item = list.find((d) => d.code === "Machine stretch-Knitting");
check("the stretch check asks for a number with its limits", !!item?.measure && item.measure.min === 80 && item.measure.max === 100 && item.measure.jobId === running.id, JSON.stringify(item?.measure || list.map((d) => d.code)));
const before = (await get("/quality/checks/due?machine=" + encodeURIComponent(running.machine))).due.filter((d) => d.name === "Stretch");
const body = { specId: item?.measure?.id, jobId: running.id, machine: running.machine, value: 60, operator: "10 Tester", checklist: item?.code, slot: item?.slot, note: "First reading 61 %" };
check("60% against 80 to 100 is not accepted without a reason or a hold", (await call("POST", "/quality/readings", body)).s === 400);
const saved = await call("POST", "/quality/readings", { ...body, reason: "Sample reason" });
check("saved with a reason it is out of limits", saved.s === 201 && saved.j.inLimit === false, JSON.stringify(saved.j));
check("that answers the timed check", !(await due()).some((d) => d.code === "Machine stretch-Knitting" && d.slot === item?.slot));
check("and stretch is not asked twice", (await get("/quality/checks/due?machine=" + encodeURIComponent(running.machine))).due.filter((d) => d.name === "Stretch").length === 0, "listed before: " + before.length);
const trend = await get("/quality/trend?name=Stretch");
check("it shows in the trend with its limits", trend.points.some((p) => p.value === 60 && p.inLimit === false && p.min === 80), String(trend.points.length));
const ov = await get("/quality/overview");
check("and in the Quality overview", ov.checksOutOfLimitWeek >= 1 && ov.series.some((s) => s.name === "Stretch" && s.bad >= 1), String(ov.checksOutOfLimitWeek));
