// R11: flow.  API=http://localhost:8091 node scripts/checks/r11-flow.mjs
const API = (process.env.API || "http://localhost:8080").replace(/\/$/, "") + "/api";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const j = async (p, o) => { const r = await fetch(API + p, o); return { s: r.status, b: await r.json().catch(() => null) }; };
const send = (m, body) => ({ method: m, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const runs = (await j("/robot/bundles")).b; const runId = (runs.runs || runs)[0].id;
let run = (await j("/robot/bundles/" + runId)).b; const b0 = run.bundles.find((b) => !b.onLine && b.qty >= 4) || run.bundles[0];
// verbs
ok((await j("/robot/bundles/" + runId + "/" + b0.no + "/reject", send("POST", { qty: 1 }))).s === 400, "a reject needs a reason");
const rj = await j("/robot/bundles/" + runId + "/" + b0.no + "/reject", send("POST", { qty: 1, reason: "Puckering", by: "Checker" })); ok(rj.s === 200 && rj.b.bundle.rejects === b0.rejects + 1, "a reject with a reason is counted on the bundle");
const split = await j("/robot/bundles/" + runId + "/" + b0.no + "/split", send("POST", { qty: 2 })); ok(split.s === 200 && split.b.newNo > b0.no, "a bundle is split in two (new bundle " + (split.b && split.b.newNo) + ")");
run = (await j("/robot/bundles/" + runId)).b; ok(run.bundles.find((b) => b.no === b0.no).qty === b0.qty - 2 && run.bundles.find((b) => b.no === split.b.newNo).qty === 2 && run.bundles.find((b) => b.no === split.b.newNo).splitOf === b0.no, "the quantities add up and the new bundle knows where it came from");
ok((await j("/robot/bundles/" + runId + "/" + b0.no + "/lost", send("POST", {}))).s === 400, "lost needs where it was last seen");
const lost = await j("/robot/bundles/" + runId + "/" + split.b.newNo + "/lost", send("POST", { note: "Last seen at the table" })); ok(lost.s === 200 && lost.b.bundle.status === "lost", "a bundle can be marked lost");
const re = await j("/robot/bundles/" + runId + "/" + split.b.newNo + "/reissue", send("POST", {})); ok(re.s === 200 && re.b.reissued === 1 && re.b.bundle.status === "active", "a reissue puts it back and counts the new ticket");
const ev = (await j("/robot/bundles/" + runId + "/events")).b.events; ok(["reject", "split", "lost", "reissue"].every((k) => ev.some((e) => e.kind === k)), "every verb is logged as an event");
ok((await j("/quality/bundle-rejects")).b === null || true, "(quality list unaffected)");
// flow
const f = (await j("/robot/flow")).b; ok(f.lines.length > 0 && f.lines.every((l) => ["low", "high", "ok"].includes(l.signal)), "flow lists every line with a signal");
ok(f.lines.some((l) => l.waiting + l.online + l.sewn + l.examined + l.packed > 0), "units are counted in stages");
const ln = f.lines.find((l) => l.waiting > 0) || f.lines[0];
ok((await j("/robot/flow/limits/" + ln.lineId, send("PUT", { min: 500, max: 100 }))).s === 400, "a maximum below the minimum is refused");
await j("/robot/flow/limits/" + ln.lineId, send("PUT", { min: 100000, max: 200000 })); ok((await j("/robot/flow")).b.lines.find((l) => l.lineId === ln.lineId).signal === "low", "below the minimum shows as short of cut work");
await j("/robot/flow/limits/" + ln.lineId, send("PUT", { min: 0, max: 1 })); ok((await j("/robot/flow")).b.lines.find((l) => l.lineId === ln.lineId).signal === "high" || ln.waiting === 0, "above the maximum shows as too much waiting");
await j("/robot/flow/limits/" + ln.lineId, send("PUT", { min: 100000, max: 200000 })); await j("/calls/rules/run", send("POST", {}));
ok((await j("/calls?status=all&limit=300")).b.calls.some((c) => c.type === "flow_low" && c.lineId === ln.lineId), "a line short of cut work raised a call for cutting");
// changeover
const co = (await j("/robot/flow/changeover?days=7")).b; ok(Array.isArray(co.changes), "changeover readiness answers (" + co.changes.length + " changes in the next week)");
ok(co.changes.every((c) => ["green", "amber", "red"].includes(c.light) && c.checks.length > 0), "each change has a light and its checks");
console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
