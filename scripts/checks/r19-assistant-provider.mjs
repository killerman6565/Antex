// The assistant's real call path, against a stand-in for Replit's AI service (an OpenAI-style chat endpoint with tools) that this script runs itself.
// Start the API like this first (not in mock mode), then run the script:
//   ASSISTANT_BASE_URL=http://127.0.0.1:8099 ASSISTANT_API_KEY=test-key-1234 node artifacts/api-server/dist/index.mjs
//   API=http://localhost:8091 node scripts/checks/r19-assistant-provider.mjs
import http from "node:http";
const API = (process.env.API || "http://localhost:8080").replace(/\/$/, "") + "/api";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const seen = []; let mode = "ok";
const srv = http.createServer((req, res) => {
  let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => {
    const body = JSON.parse(b || "{}"); seen.push({ auth: req.headers.authorization, body });
    if (mode === "401") { res.writeHead(401, { "content-type": "application/json" }); res.end(JSON.stringify({ error: { message: "bad key" } })); return; }
    if (mode === "model") { res.writeHead(404, { "content-type": "application/json" }); res.end(JSON.stringify({ error: { message: "The model does not exist" } })); return; }
    const last = body.messages[body.messages.length - 1]; res.writeHead(200, { "content-type": "application/json" });
    if (last.role === "tool") res.end(JSON.stringify({ choices: [{ finish_reason: "stop", message: { role: "assistant", content: "Stand-in answer using: " + last.content.slice(0, 40) } }], usage: { prompt_tokens: 1500, completion_tokens: 80 } }));
    else res.end(JSON.stringify({ choices: [{ finish_reason: "tool_calls", message: { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "attention_today", arguments: "{}" } }] } }], usage: { prompt_tokens: 900, completion_tokens: 20 } }));
  });
});
await new Promise((r) => srv.listen(8099, "127.0.0.1", r));
const j = async (p, o) => { const r = await fetch(API + p, o); return { s: r.status, b: await r.json().catch(() => null) }; };
const send = (m, body) => ({ method: m, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const chat = (q) => j("/assistant/chat", send("POST", { messages: [{ role: "user", content: q }] }));
const st = (await j("/assistant/status")).b; ok(st.connected && !st.mock, "connected through the configured service, not the test stand-in");
await j("/assistant/consent", send("POST", { accepted: true, by: "Check" }));
const a = await chat("What needs attention today?");
ok(a.s === 200 && /Stand-in answer/.test(a.b.answer) && a.b.looked.includes("attention_today"), "a question goes out, the tool the model asked for is run, and its result goes back in for the answer");
ok(seen[0].auth === "Bearer test-key-1234" && seen[0].body.model === st.model && seen[0].body.tools.length === 7 && seen[0].body.messages[0].role === "system", "the key, the model, the seven tools and a system prompt are sent");
ok(seen[1].body.messages.some((m) => m.role === "assistant" && m.tool_calls) && seen[1].body.messages.some((m) => m.role === "tool" && m.tool_call_id === "call_1"), "the second call carries the model's tool call and the tool's result");
ok(a.b.inputTokens === 2400 && a.b.outputTokens === 100 && a.b.costRand > 0, "tokens from both calls are added and costed");
ok(!JSON.stringify(seen).includes("DROP") && seen.every((s) => JSON.stringify(s.body.tools).includes("attention_today")), "only the read-only tools are offered");
mode = "401"; const e1 = await chat("hello again"); ok(e1.s === 502 && /did not accept/.test(e1.b.error) && !/bad key/.test(e1.b.error), "a refused key gives a plain message");
mode = "model"; const e2 = await chat("hello again"); ok(e2.s === 502 && /does not offer the model/.test(e2.b.error), "an unknown model says so and says where to change it");
mode = "ok"; await j("/assistant/consent", { method: "DELETE" });
srv.close(); console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
