// R15: the customer portal. Mostly about what must NOT be visible.  API=http://localhost:8091 node scripts/checks/r15-portal-security.mjs  (after the portal seed)
const API = (process.env.API || "http://localhost:8080").replace(/\/$/, "") + "/api";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const j = async (p, o) => { const r = await fetch(API + p, o); const t = await r.text(); let b = null; try { b = JSON.parse(t); } catch { b = t; } return { s: r.status, b, h: r.headers }; };
const send = (m, body) => ({ method: m, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

const custs = (await j("/portal-admin/customers")).b; const on = custs.filter((c) => c.enabled); const off = custs.find((c) => !c.enabled);
ok(on.length >= 2 && off, "two customers are switched on and one is not");
const [A, B] = on; const as = (c) => "?as=" + encodeURIComponent(c.id);
const listA = (await j("/portal/orders" + as(A))).b.orders, listB = (await j("/portal/orders" + as(B))).b.orders;
ok(listA.length > 0 && listB.length > 0, "each customer sees orders");
ok(!listA.some((o) => listB.some((p) => p.id === o.id)), "no order appears for both customers");

// the allow-list: these are the only keys that may ever appear on an order
const allowed = new Set(["id", "orderNo", "customerPo", "style", "colour", "quantity", "deliveryDate", "stage", "stageIndex", "stages", "status", "expectedDate", "reason", "publishedAt", "waitingOnYou"]);
ok(listA.every((o) => Object.keys(o).every((k) => allowed.has(k))), "list rows carry only allowed keys");
const detail = (await j("/portal/orders/" + listA[0].id + as(A))).b; const detailAllowed = new Set([...allowed, "imagePath", "quantities", "shipments", "approvals", "messages"]);
ok(Object.keys(detail).every((k) => detailAllowed.has(k)), "the order page carries only allowed keys");
const banned = /cost|margin|price|smv|minutes|efficiency|line_id|lineId|operator|internal|predict|supplier|vendor|rand|\bzar\b/i;
ok(!banned.test(JSON.stringify(Object.keys(detail).concat(...detail.stages.map(Object.keys)))), "no cost, minute, line or prediction field names");
ok(!/R\s?\d{3,}/.test(JSON.stringify(detail)), "no money amounts in the order page");

// another customer's order, approval and shipment answer "not found", not "forbidden"
ok((await j("/portal/orders/" + listB[0].id + as(A))).s === 404, "another customer's order is not found");
ok((await j("/portal/orders/abc" + as(A))).s === 404 && (await j("/portal/orders/-1" + as(A))).s === 404 && (await j("/portal/orders/1%20OR%201=1" + as(A))).s === 404, "bad ids are not found");
const waitB = (await j("/portal/waiting" + as(B))).b.approvals; const waitA = (await j("/portal/waiting" + as(A))).b.approvals;
const other = waitB[0] || waitA[0]; const intruder = waitB[0] ? A : B;
if (other) ok((await j("/portal/approvals/" + other.id + "/decide" + as(intruder), send("POST", { decision: "approve" }))).s === 404, "a customer cannot decide another customer's approval");
ok((await j("/portal/orders/" + listA[0].id + "/messages" + as(B), send("POST", { body: "hello" }))).s === 404, "a customer cannot message on another customer's order");
ok((await j("/portal/shipments/999999/packing-list" + as(A))).s === 404, "an unknown shipment is not found");

// switched-off customer and missing identity
ok((await j("/portal/orders" + as(off))).s === 403, "a customer who is not switched on gets 403");
ok((await j("/portal/orders")).s === 401, "no identity gets 401");
ok((await j("/portal/orders?as=nobody")).s === 403, "an unknown customer gets 403");
ok((await j("/portal/orders" + as(A))).h.get("cache-control") === "no-store", "portal answers are marked no-store");

// approvals: approve one, see it leave the waiting list; a comment raises a call
if (waitA[0]) {
  const n0 = (await j("/calls?status=open")).b; const before = (Array.isArray(n0) ? n0 : n0.calls || []).length;
  const bad = await j("/portal/approvals/" + waitA[0].id + "/decide" + as(A), send("POST", { decision: "comment", comment: "" })); ok(bad.s === 400, "a comment needs words");
  const d = await j("/portal/approvals/" + waitA[0].id + "/decide" + as(A), send("POST", { decision: "approve" })); ok(d.s === 200 && d.b.status === "approved", "an approval is recorded");
  ok(!(await j("/portal/waiting" + as(A))).b.approvals.some((x) => x.id === waitA[0].id), "an approved item leaves the waiting list");
  ok((await j("/portal/approvals/" + waitA[0].id + "/decide" + as(A), send("POST", { decision: "approve" }))).s === 404, "it cannot be decided twice");
}
if (waitB[0]) {
  const d = await j("/portal/approvals/" + waitB[0].id + "/decide" + as(B), send("POST", { decision: "comment", comment: "Please change the collar" })); ok(d.s === 200 && d.b.status === "comment", "a comment is recorded");
  const calls = (await j("/calls")).b; const list = Array.isArray(calls) ? calls : calls.calls || calls.rows || [];
  ok(list.some((c) => c.type === "customer_question" && /collar/.test(c.note || "")), "a customer comment raises a call for the merchandiser");
}
// messages
const m = await j("/portal/orders/" + listA[0].id + "/messages" + as(A), send("POST", { body: "Check message" })); ok(m.s === 201, "a question is sent");
ok((await j("/portal/orders/" + listA[0].id + as(A))).b.messages.some((x) => x.from === "You" && x.body === "Check message"), "the question shows in the conversation");
ok((await j("/portal/orders/" + listA[0].id + "/messages" + as(A), send("POST", { body: "" }))).s === 400, "an empty question is refused");
// publishing: reasons come from the short list; internal prediction does not leak
const o = listA[0];
ok((await j("/portal-admin/orders/" + o.id + "/publish", send("PUT", { status: "late", reason: "Because the cutter was drunk", expectedDate: "2027-01-10" }))).s === 400, "a late status needs a reason from the short list");
ok((await j("/portal-admin/orders/" + o.id + "/publish", send("PUT", { status: "late", reason: "Production delay", expectedDate: "2027-01-10" }))).s === 200, "a late status with a listed reason is published");
const after = (await j("/portal/orders/" + o.id + as(A))).b; ok(after.status === "late" && after.expectedDate === "2027-01-10" && after.reason === "Production delay", "the customer sees exactly what was published");
await j("/portal-admin/orders/" + o.id + "/publish", send("PUT", { status: "on_track", expectedDate: o.deliveryDate }));
// hidden orders
await j("/portal-admin/orders/" + o.id + "/publish", send("PUT", { status: "on_track", hidden: true }));
ok((await j("/portal/orders/" + o.id + as(A))).s === 404, "a hidden order is not found for the customer");
await j("/portal-admin/orders/" + o.id + "/publish", send("PUT", { status: "on_track", hidden: false }));
// share links
const sl = await j("/portal-admin/share-links", send("POST", { customerId: A.id, orderId: Number(o.id), days: 3 })); ok(sl.s === 201 && sl.b.token && sl.b.token.length >= 30, "a share link is made with a long random token");
const via = await j("/portal/shared/" + sl.b.token + "/orders"); ok(via.s === 200 && via.b.orders.length === 1 && via.b.orders[0].id === Number(o.id), "the link shows only its one order");
ok((await j("/portal/shared/" + sl.b.token + "/orders/" + listA[1].id)).s === 404, "the link cannot reach another order");
ok((await j("/portal/shared/" + sl.b.token + "/orders/" + o.id + "/messages", send("POST", { body: "x" }))).s === 403, "a link is read only (no messages)");
ok((await j("/portal/shared/" + sl.b.token + "/approvals/1/decide", send("POST", { decision: "approve" }))).s === 403, "a link is read only (no approvals)");
ok((await j("/portal/shared/not-a-real-token/orders")).s === 404, "a wrong token is not found");
const links = (await j("/portal-admin/share-links")).b; ok(!JSON.stringify(links).includes(sl.b.token) && links.length > 0, "the token itself is never stored or listed");
const mine = links.find((l) => l.customerId === A.id && !l.revoked); ok((await j("/portal-admin/share-links/" + mine.handle + "/revoke", send("POST", {}))).s === 200, "a link can be revoked");
ok((await j("/portal/shared/" + sl.b.token + "/orders")).s === 404, "a revoked link is not found");
// audit and admin side
const au = (await j("/portal-admin/audit?customerId=" + A.id)).b; ok(au.length > 0 && au.some((a) => a.action === "view") && au.every((a) => a.customerId === A.id), "views are logged against the customer");
const adm = (await j("/portal-admin/orders/" + o.id)).b; ok(adm.internal && "daysLate" in adm.internal && Array.isArray(adm.messages), "the factory side shows the internal view next to what was published");
ok((await j("/portal-admin/orders/" + o.id + "/reply", send("POST", { body: "" }))).s === 400, "an empty reply is refused");
// switch the portal off: everything closes
await j("/app-settings", send("PUT", { "portal.enabled": "off" }));
ok((await j("/portal/orders" + as(A))).s === 403, "with the portal off, nothing is served");
await j("/app-settings", send("PUT", { "portal.enabled": "on" }));
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
