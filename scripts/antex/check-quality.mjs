// Quality and traceability check against a running API with sample data loaded. Run: node scripts/antex/check-quality.mjs (AX_API points elsewhere).
// It places and releases holds, files readings, a non-conformance and a complaint on sample records.
const B = (process.env.AX_API || "http://127.0.0.1:8101") + "/api/ax";
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j }; };
let fails = 0;
const ok = (n, c, extra = "") => { if (!c) fails++; console.log((c ? "ok   " : "FAIL ") + n + (extra ? " " + extra : "")); };
const want = (n, r, s) => ok(n + " -> " + s, r.s === s, r.s === s ? "" : "got " + r.s + " " + JSON.stringify(r.j).slice(0, 200));

// --- trace
const units = (await call("GET", "/units?limit=200")).j;
const u = units.find((x) => x.kind === "unit" && x.jobNo && x.status !== "dispatched" && x.status !== "void");
let t = await call("GET", "/quality/trace/" + u.label); want("trace a spool", t, 200);
ok("spool trace has job, order, machine", t.j.jobs.length > 0 && t.j.orders.length > 0 && t.j.machines.length > 0, t.j.jobs.map((j) => j.no).join(","));
const lc = (await call("GET", "/quality/trace/" + u.label.toLowerCase())).s; ok("label is not case sensitive", lc === 200);
want("trace a job", await call("GET", "/quality/trace/" + t.j.jobs[0].no), 200);
want("trace an order", await call("GET", "/quality/trace/" + t.j.orders[0].no), 200);
want("trace nothing", await call("GET", "/quality/trace/NOPE-123"), 404);
want("trace empty", await call("GET", "/quality/trace/%20"), 400);
const run0 = (await call("GET", "/floor/machines?dept=knitting")).j.find((m) => m.running.some((j) => j.status === "running")).running.find((j) => j.status === "running");
const mat = (await call("GET", "/materials?show=stocked&limit=1")).j.rows[0].code;
const lot = (await call("GET", "/materials/" + encodeURIComponent(mat))).j.lots.find((l) => l.status === "in_stock" && l.qty > 2);
want("issue yarn to a running job", await call("POST", "/materials/issue", { code: mat, lotId: lot.id, qty: 1, jobId: run0.id }), 200);
const rev = await call("GET", "/quality/trace/" + lot.label); want("reverse trace from a yarn lot", rev, 200);
ok("lot trace lists the job, spools and customers", rev.j.resolvedAs === "lot" && rev.j.jobs.some((j) => j.id === run0.id), rev.j.jobs.length + " jobs, " + rev.j.units.length + " units, customers " + rev.j.customers.join("|"));
const fwd = (await call("GET", "/quality/trace/" + run0.no)).j; ok("forward trace of that job shows the lot", fwd.yarn.some((y) => y.label === lot.label), fwd.yarn.map((y) => y.label + " " + y.kg + "kg").join(","));

// --- holds
want("hold needs a reason", await call("POST", "/quality/holds", { code: u.label, reason: "" }), 400);
want("hold on unknown label", await call("POST", "/quality/holds", { code: "AX-NOPE", reason: "x" }), 404);
const h = await call("POST", "/quality/holds", { code: u.label, reason: "Width looks narrow" }); want("place hold on a spool", h, 201);
want("second hold refused", await call("POST", "/quality/holds", { code: u.label, reason: "again" }), 409);
ok("state says held", (await call("GET", "/quality/holds/state?kind=unit&id=" + u.id)).j.held === true);
ok("trace shows the hold", (await call("GET", "/quality/trace/" + u.label)).j.holds.some((x) => x.status === "held"));
want("release needs a note", await call("POST", "/quality/holds/" + h.j.id + "/release", { note: "" }), 400);
want("release", await call("POST", "/quality/holds/" + h.j.id + "/release", { note: "Re-measured, fine" }), 200);
want("release twice refused", await call("POST", "/quality/holds/" + h.j.id + "/release", { note: "again" }), 409);
ok("state says not held", (await call("GET", "/quality/holds/state?kind=unit&id=" + u.id)).j.held === false);
const box = units.find((x) => x.kind === "box" && x.status !== "dispatched" && x.status !== "void");
if (box) { const hb = await call("POST", "/quality/holds", { code: box.label, reason: "Box check" }); want("hold a box", hb, 201); const kids = units.filter((x) => x.parentId === box.id); if (kids[0]) ok("units inside are held too", (await call("GET", "/quality/holds/state?kind=unit&id=" + kids[0].id)).j.held === true, hb.j.inside + " inside"); await call("POST", "/quality/holds/" + hb.j.id + "/release", { note: "ok" }); if (kids[0]) ok("and released with the box", (await call("GET", "/quality/holds/state?kind=unit&id=" + kids[0].id)).j.held === false); }
const hl = await call("POST", "/quality/holds", { kind: "lot", code: lot.label, reason: "Shade differs" }); want("hold a yarn lot", hl, 201);
const lotNow = (await call("GET", "/quality/trace/" + lot.label)).j; ok("held lot is quarantined", lotNow.subject.status === "quarantine");
want("issue from a held lot refused", await call("POST", "/materials/issue", { code: lotNow.subject.materialCode, lotId: lot.id, qty: 1 }), 409);
want("release the lot", await call("POST", "/quality/holds/" + hl.j.id + "/release", { note: "Shade ok" }), 200);
ok("lot back in stock", (await call("GET", "/quality/trace/" + lot.label)).j.subject.status === "in_stock");

// --- numeric checks
const specs = (await call("GET", "/quality/specs")).j; ok("starter plan is there", specs.length >= 10 && specs.some((s) => s.est), specs.length + " checks");
want("check needs a limit", await call("POST", "/quality/specs", { name: "X", unit: "mm" }), 400);
want("check min above max", await call("POST", "/quality/specs", { name: "X", min: 5, max: 1 }), 400);
const mine = await call("POST", "/quality/specs", { name: "Check width", unit: "mm", target: 20, min: 18, max: 22, freqMin: 30, est: true, dept: "knitting", productCode: "" }); want("add a check", mine, 201);
const run = (await call("GET", "/floor/machines?dept=knitting")).j.find((m) => m.running.some((j) => j.status === "running"));
const rj = run.running.find((j) => j.status === "running");
const due = await call("GET", "/quality/checks/due?machine=" + run.code); want("checks due on a running machine", due, 200);
const mineDue = due.j.due.find((d) => d.id === mine.j.id); ok("new check is due for the running job", !!mineDue);
want("pass reading", await call("POST", "/quality/readings", { specId: mine.j.id, jobId: rj.id, machine: run.code, value: 20.1, operator: "t test" }), 201);
ok("no longer due after a reading", !(await call("GET", "/quality/checks/due?machine=" + run.code)).j.due.some((d) => d.id === mine.j.id && d.jobId === rj.id));
want("out of limit needs reason or hold", await call("POST", "/quality/readings", { specId: mine.j.id, jobId: rj.id, value: 25 }), 400);
want("not a number", await call("POST", "/quality/readings", { specId: mine.j.id, jobId: rj.id, value: "abc" }), 400);
const bad = await call("POST", "/quality/readings", { specId: mine.j.id, jobId: rj.id, machine: run.code, value: 25, reason: "Edge pulled in" }); want("out of limit with a reason", bad, 201);
ok("an out-of-limit reading opens a non-conformance", bad.j.inLimit === false && (await call("GET", "/quality/ncrs")).j.some((n) => n.source === "check" && n.description.includes("Check width")));
const bad2 = await call("POST", "/quality/readings", { specId: mine.j.id, jobId: rj.id, machine: run.code, value: 15, holdJob: true }); want("out of limit with a hold", bad2, 201);
ok("job is on hold", (await call("GET", "/quality/holds/state?kind=job&id=" + rj.id)).j.held === true);
await call("POST", "/quality/holds/" + bad2.j.holdId + "/release", { note: "Checked" });
ok("trend has points", (await call("GET", "/quality/trend?name=Check%20width")).j.points.length >= 3);
await call("PUT", "/quality/specs/" + mine.j.id, { name: "Check width", unit: "mm", min: 18, max: 22, active: false });

// --- non-conformance
want("ncr needs a description", await call("POST", "/quality/ncrs", { description: "" }), 400);
want("ncr bad root cause", await call("POST", "/quality/ncrs", { description: "x", rootCause: "gremlins" }), 400);
const nc = await call("POST", "/quality/ncrs", { description: "Wavy edge on spools", where: "KM25", rootCause: "machine", owner: "Supervisor", due: "2026-01-01", severity: "minor" }); want("raise non-conformance", nc, 201);
ok("shows as overdue", (await call("GET", "/quality/ncrs")).j.find((n) => n.id === nc.j.id)?.overdue === true);
want("close needs verification", await call("PUT", "/quality/ncrs/" + nc.j.id, { status: "closed", action: "Re-set tension" }), 400);
want("in progress", await call("PUT", "/quality/ncrs/" + nc.j.id, { status: "action", action: "Re-set tension", preventive: "Add tension to set-up sheet" }), 200);
want("close with verification", await call("PUT", "/quality/ncrs/" + nc.j.id, { status: "closed", closeNote: "Ran 2 h, edges straight" }), 200);
want("closed cannot change", await call("PUT", "/quality/ncrs/" + nc.j.id, { owner: "x" }), 409);

// --- complaints
const sold = units.find((x) => x.status === "dispatched") || u;
want("complaint needs an issue", await call("POST", "/quality/complaints", { customer: "Sample customer A", description: "" }), 400);
const cc = await call("POST", "/quality/complaints", { unitLabel: sold.label, description: "Narrower than ordered" }); want("log complaint from a label", cc, 201);
want("close without outcome refused", await call("PUT", "/quality/complaints/" + cc.j.id, { status: "closed" }), 400);
want("bad outcome", await call("PUT", "/quality/complaints/" + cc.j.id, { outcome: "free beer" }), 400);
want("close with outcome", await call("PUT", "/quality/complaints/" + cc.j.id, { outcome: "credit", status: "closed" }), 200);
const ov = await call("GET", "/quality/overview"); want("overview", ov, 200);
ok("overview numbers", typeof ov.j.openHolds === "number" && typeof ov.j.checksOutOfLimitWeek === "number" && ov.j.checksOutOfLimitWeek >= 2, JSON.stringify({ holds: ov.j.openHolds, ncrs: ov.j.openNcrs, fpq: ov.j.firstPassPct, bad: ov.j.checksOutOfLimitWeek, comp: ov.j.complaintsThisMonth }));
console.log(fails ? "\n" + fails + " FAILED" : "\nAll checks passed"); process.exit(fails ? 1 : 0);
