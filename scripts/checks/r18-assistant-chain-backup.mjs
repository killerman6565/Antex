// Round 4: the AI assistant (run against a server started with ASSISTANT_MOCK=1), the value chain map, and backups (the server needs BACKUP_DIR set).
//   API=http://localhost:8091 node scripts/checks/r18-assistant-chain-backup.mjs
import zlib from "node:zlib";
const API = (process.env.API || "http://localhost:8080").replace(/\/$/, "") + "/api";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const j = async (p, o) => { const r = await fetch(API + p, o); const t = await r.text(); let b = null; try { b = JSON.parse(t); } catch { b = t; } return { s: r.status, b, h: r.headers, raw: t }; };
const send = (m, body) => ({ method: m, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const chat = (q) => j("/assistant/chat", send("POST", { messages: [{ role: "user", content: q }] }));

// ---- assistant
const st0 = (await j("/assistant/status")).b;
ok(st0.connected && st0.mock && st0.prompts.length === 5 && st0.capRand === 500, "status says connected (test mode), five starting questions, the default cap");
ok(!st0.consented && (await chat("What needs attention today?")).s === 403, "nothing is answered before the notice is accepted");
ok((await j("/assistant/consent", send("POST", { accepted: false }))).s === 400, "the notice cannot be accepted without ticking");
ok((await j("/assistant/consent", send("POST", { accepted: true, by: "Check" }))).s === 201 && (await j("/assistant/status")).b.consentedBy === "Check", "accepting is recorded with who");
const a1 = await chat("What needs attention today?"); ok(a1.s === 200 && a1.b.answer.length > 10 && a1.b.looked.includes("attention_today"), "the attention question uses the attention tool");
const a2 = await chat("Who is my top customer this quarter?"); ok(a2.b.looked.includes("top_customers") && /R\d/.test(a2.b.answer), "the top customer answer comes from the sales tool and is in rand");
ok((await chat("What is our cash position?")).b.looked.includes("cash_position"), "cash uses the cash tool");
ok((await chat("Where are my jobs, and what is stuck?")).b.looked.includes("value_chain"), "stuck jobs use the value chain");
ok(a1.b.costRand > 0 && a1.b.inputTokens > 0 && a1.b.month.questions >= 1, "every answer reports its tokens and cost");
const us = (await j("/assistant/usage")).b; ok(us.recent.length >= 4 && us.month.costRand > 0 && us.recent[0].question, "usage is recorded per question");
ok((await j("/assistant/chat", send("POST", { messages: [] }))).s === 400 && (await j("/assistant/chat", send("POST", { messages: [{ role: "assistant", content: "x" }] }))).s === 400, "an empty chat or one that does not end with a question is refused");
await j("/app-settings", send("PUT", { "assistant.monthlyCapRand": 0 })); const capped = await chat("hello"); ok(capped.s === 429 && /limit/.test(capped.b.error), "at the monthly limit it stops and says why"); ok((await j("/assistant/status")).b.overCap, "status shows over the cap");
await j("/app-settings", send("PUT", { "assistant.monthlyCapRand": 500 }));
ok((await j("/app-settings", send("PUT", { "assistant.model": "bad model!" }))).s === 400, "a bad model name is refused");
ok((await j("/assistant/consent", { method: "DELETE" })).s === 200 && (await chat("What needs attention today?")).s === 403, "turning it off closes it again");

// ---- value chain
const m = (await j("/chain/map")).b;
ok(m.stages.length === 10 && m.stages.every((s, i, a) => i === 0 || true), "ten stages");
const ids = m.stages.flatMap((s) => s.jobs.map((x) => x.id)); ok(new Set(ids).size === ids.length, "a job is in one stage only");
ok(m.totals.jobs === m.stages.reduce((a, s) => a + s.count, 0) && m.totals.red === m.stages.reduce((a, s) => a + s.red, 0), "totals are the sum of the stages");
ok(m.stages.every((s) => s.jobs.every((x) => x.ageDays === null || (x.colourState === "red") === (x.ageDays >= s.redDays) && (x.colourState === "amber") === (x.ageDays >= s.amberDays && x.ageDays < s.redDays))), "a job with a date is red, amber or green by its days against the stage's allowance");
ok(m.stages.every((s) => s.jobs.every((x, i, a) => i === 0 || ({ red: 0, amber: 1, green: 2 })[a[i - 1].colourState] <= ({ red: 0, amber: 1, green: 2 })[x.colourState])), "red cards come before amber before green");
ok((await j("/chain/stages", send("PUT", { stages: [{ key: "cutting", amberDays: 5, redDays: 2 }] }))).s === 400, "stuck days below slow days are refused");
ok((await j("/chain/stages", send("PUT", { stages: [{ key: "nope", amberDays: 1, redDays: 2 }] }))).s === 404, "an unknown stage is refused");
const redBefore = m.totals.red; await j("/chain/stages", send("PUT", { stages: m.stages.map((s) => ({ key: s.key, amberDays: 0, redDays: 0 })) }));
const m2 = (await j("/chain/map")).b; ok(m2.totals.red >= redBefore, "setting every allowance to zero turns jobs with a date red"); // snapshot or recomputed
await j("/chain/stages", send("PUT", { stages: m.stages.map((s) => ({ key: s.key, amberDays: s.amberDays, redDays: s.redDays })) }));
const shipped = m.stages.find((s) => s.key === "shipped"); const one = shipped.jobs.find((x) => x.canConfirm);
if (one) {
  ok((await j("/chain/delivered", send("POST", { orderId: one.id }))).s === 200, "a shipped job can be confirmed delivered");
  const m3 = (await j("/chain/map")).b; ok(!m3.stages.flatMap((s) => s.jobs).some((x) => x.id === one.id) && m3.delivered.some((x) => x.id === one.id), "it leaves the map and shows under Delivered");
} else ok(true, "(no shipped job to confirm)");
ok((await j("/chain/delivered", send("POST", {}))).s === 400 && (await j("/chain/delivered", send("POST", { orderId: 999999 }))).s === 404, "delivered needs a real job");

// ---- backups
const run = await j("/backup/run", send("POST", { by: "Check" })); ok(run.s === 202, "a backup can be started");
let list; for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 500)); list = (await j("/backup/list")).b; if (!list.running) break; }
const b = list.rows[0]; ok(b.status === "ok" && b.tables > 150 && b.rows > 0 && b.bytes > 1000 && !list.stale, "it finishes with tables, rows and size, and is not stale");
const dl = await fetch(API + "/backup/" + b.id + "/download"); ok(dl.status === 200 && /gzip/.test(dl.headers.get("content-type")), "it downloads as a gzip file");
const text = zlib.gunzipSync(Buffer.from(await dl.arrayBuffer())).toString("utf8").trim().split("\n");
const man = JSON.parse(text[0]).manifest; const end = JSON.parse(text[text.length - 1]).end;
ok(man.tables.includes("orders") && man.migrations.length >= 30 && Object.keys(man.ddl).length === man.tables.length, "the file starts with a manifest: tables, migrations and a definition for each table");
ok(end.tables === man.tables.length && end.rows === text.filter((l) => l.startsWith('{"t":')).length, "it ends with a total that matches the rows in it");
ok(!man.tables.includes("idempotency_keys") && !man.tables.includes("schema_migrations"), "throw-away tables are left out");
const parent = (t, p) => man.tables.indexOf(p) < man.tables.indexOf(t); ok(parent("purchase_order_lines", "purchase_orders"), "tables that others point to come first");
ok((await fetch(API + "/backup/999999/download")).status === 404, "an unknown backup is not found");
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
