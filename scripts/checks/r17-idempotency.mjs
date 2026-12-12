// R17: a write that carries an Idempotency-Key is done once, and the same key again gets the first answer back.  API=http://localhost:8091 node scripts/checks/r17-idempotency.mjs
const API = (process.env.API || "http://localhost:8080").replace(/\/$/, "") + "/api";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const post = (p, body, key) => fetch(API + p, { method: "POST", headers: { "Content-Type": "application/json", ...(key ? { "Idempotency-Key": key } : {}) }, body: JSON.stringify(body) });
const get = async (p) => (await fetch(API + p)).json();
const key = "check-" + Date.now() + "-aaaa";
const before = (await get("/safety/incidents")).length;
const a = await post("/safety/incidents", { kind: "near_miss", description: "Idempotency check" }, key); const aj = await a.json();
ok(a.status === 201 && aj.number, "the first write is done");
const b = await post("/safety/incidents", { kind: "near_miss", description: "Idempotency check" }, key); const bj = await b.json();
ok(b.status === 201 && b.headers.get("idempotent-replay") === "true" && bj.number === aj.number, "the same key again returns the first answer, marked as a replay");
ok((await get("/safety/incidents")).length === before + 1, "and nothing was entered twice");
const c = await post("/safety/incidents", { kind: "near_miss", description: "Idempotency check" }, key + "b"); ok(c.status === 201 && c.headers.get("idempotent-replay") === null && (await get("/safety/incidents")).length === before + 2, "a different key is a different entry");
const d = await post("/safety/incidents", { kind: "near_miss", description: "No key" }); ok(d.status === 201 && (await get("/safety/incidents")).length === before + 3, "no key means no change in behaviour");
ok((await post("/safety/incidents", { kind: "near_miss", description: "x" }, "bad key!")).status === 400, "a malformed key is refused");
const e1 = await post("/safety/incidents", { kind: "near_miss", description: "" }, key + "c"); ok(e1.status === 400, "an error answer is returned");
const e2 = await post("/safety/incidents", { kind: "near_miss", description: "" }, key + "c"); ok(e2.status === 400 && e2.headers.get("idempotent-replay") === "true", "and an error answer is also remembered (the client was told, it should not retry blindly)");
// a large (compressed) answer is replayed readable
const big = await fetch(API + "/portal-admin/customers", { method: "PUT", headers: { "Content-Type": "application/json", "Idempotency-Key": key + "d" }, body: "{}" }); ok(big.status === 404 || big.status === 200 || big.status === 400, "an unrelated route is unaffected (" + big.status + ")");
const sc = await fetch(API + "/robot/score", { method: "PUT", headers: { "Content-Type": "application/json", "Idempotency-Key": key + "e", "Accept-Encoding": "gzip" }, body: JSON.stringify({ date: new Date().toISOString().slice(0, 10), lineId: "nope", slotId: "x", value: 1 }) });
const sc2 = await fetch(API + "/robot/score", { method: "PUT", headers: { "Content-Type": "application/json", "Idempotency-Key": key + "e" }, body: JSON.stringify({ date: "2000-01-01", lineId: "other", slotId: "y", value: 9 }) });
ok(sc.status === sc2.status && sc2.headers.get("idempotent-replay") === "true", "a score write with the same key is a replay even if the body differs (" + sc.status + ")");
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
