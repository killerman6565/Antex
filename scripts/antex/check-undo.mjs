// Undoing things: voids, cancelled delivery notes, goods returned, substitutes, cancelling work that is on a machine and a repeated customer order number.
// Run against a throwaway API with sample data: AX_API=http://127.0.0.1:PORT node scripts/antex/check-undo.mjs
const B = (process.env.AX_API || "http://127.0.0.1:8091") + "/api/ax";
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j }; };
const check = (name, good, seen = "") => { console.log((good ? "ok   " : "FAIL ") + name + (seen ? " (" + seen + ")" : "")); };
const op = "T Tester", run = Date.now().toString(36); let n = 0;
const get = async (p) => (await call("GET", p)).j;

const pk = (await get("/lookups")).packaging.find((x) => !x.canHold).key;
const [pa, pb] = (await get("/products?dept=knitting&limit=40")).rows.map((p) => p.code);
for (const c of [pa, pb]) await call("PUT", "/products/" + c, { pieceWeightGpm: 10 });
const freeMachine = async () => { const b = await get("/plan/board?dept=knitting"); const busy = new Set(b.jobs.filter((j) => j.status !== "done").map((j) => j.machine)); return b.machines.find((m) => m.kind === "production" && !busy.has(m.code) && m.status !== "down").code; };
/** An order with a running job that has made `made` metres. */
async function running(product, qty, made) {
  const o = (await call("POST", "/orders", { customer: "Sample customer D", po: "UD" + run + ++n, due: "2027-06-30", lines: [{ productCode: product, qty }] })).j;
  const detail = await get("/orders/" + o.id); const line = detail.lines[0]; const job = detail.jobs.find((j) => j.kind === "main"); const machine = await freeMachine();
  await call("POST", "/plan/jobs/" + job.id + "/assign", { machine }); await call("POST", "/floor/jobs/" + job.id + "/start", { operator: op, machine });
  if (made) await call("POST", "/floor/jobs/" + job.id + "/output", { operator: op, metres: made });
  return { id: o.id, no: o.no, line: line.id, job: job.id, machine };
}
const ready = async (lineId) => ((await get("/packing/ready?all=1")).lines.find((l) => l.lineId === lineId) || { availableM: 0 }).availableM;
const pack = async (lineId, metres, copies = 1) => (await call("POST", "/packing/units", { lineId, packaging: pk, metres, packer: op, copies, force: true })).j.units;
const sent = async (orderId) => (await get("/orders/" + orderId)).lines[0].dispatchedM;

// voids: what happened decides where the metres go
const a = await running(pa, 1000, 1000);
const units = await pack(a.line, 500, 2);
check("a void without saying what happened is refused", (await call("POST", "/units/" + units[0].id + "/void", { reason: "test" })).s === 400);
await call("POST", "/units/" + units[0].id + "/void", { reason: "printed the wrong sticker", outcome: "wrong_label" });
check("wrong label: the metres are ready to pack again", (await ready(a.line)) === 500, (await ready(a.line)) + " m");
check("a voided pack cannot be voided again", (await call("POST", "/units/" + units[0].id + "/void", { reason: "again", outcome: "scrapped" })).s === 400);
const again = await pack(a.line, 500);
const rejected = async () => (await get("/packing/ready?all=1")).lines.find((l) => l.lineId === a.line).rejectedM;
await call("POST", "/units/" + again[0].id + "/void", { reason: "fell in the oil", outcome: "scrapped" });
check("scrapped: not ready to pack again", (await ready(a.line)) === 0, (await ready(a.line)) + " m ready");
check("scrapped: booked as a packing reject", (await rejected()) === 500, (await rejected()) + " m rejected");

// delivery notes: cancel, send again, cancel again
const send = async () => (await call("POST", "/dispatch", { orderId: a.id, unitIds: [units[1].id] })).j;
let dn = await send();
check("sent", (await sent(a.id)) === 500);
check("cancel needs a reason", (await call("POST", "/dispatch/" + dn.id + "/cancel", {})).s === 400);
await call("POST", "/dispatch/" + dn.id + "/cancel", { reason: "truck did not leave" });
const doc = await get("/dispatch/" + dn.id);
check("cancelled: number kept, what was on it still listed", doc.no === dn.no && !!doc.cancelledAt && doc.units.length === 1, doc.no + ", " + doc.units.length + " on it");
check("cancelled: not counted as sent", (await sent(a.id)) === 0);
check("a cancelled note cannot be cancelled twice", (await call("POST", "/dispatch/" + dn.id + "/cancel", { reason: "again" })).s === 400);
dn = await send();
check("sent again on a new number", !!dn.no && (await sent(a.id)) === 500, dn.no);

// goods returned
const back = await call("POST", "/dispatch/" + dn.id + "/return", { unitIds: [units[1].id], reason: "wrong width" });
check("goods came back", back.s === 200 && (await sent(a.id)) === 0, "sent " + (await sent(a.id)) + " m");
const held = await call("POST", "/dispatch", { orderId: a.id, unitIds: [units[1].id] });
check("returned goods are on quality hold", held.s === 409, held.j.error || held.j.message);
check("the note they left on still shows them", (await get("/dispatch/" + dn.id)).units.some((u) => u.id === units[1].id && u.returned));
check("a note with returns cannot be cancelled", (await call("POST", "/dispatch/" + dn.id + "/cancel", { reason: "x" })).s === 400);

// substitutes
const stockOrder = (await call("POST", "/orders", { stockOrder: true, lines: [{ productCode: pa, qty: 200 }] })).j;
const so = await get("/orders/" + stockOrder.id); const sj = so.jobs.find((j) => j.kind === "main"); const sm = await freeMachine();
await call("POST", "/plan/jobs/" + sj.id + "/assign", { machine: sm }); await call("POST", "/floor/jobs/" + sj.id + "/start", { operator: op, machine: sm }); await call("POST", "/floor/jobs/" + sj.id + "/output", { operator: op, metres: 200 });
const loose = (await pack(so.lines[0].id, 200))[0];
const other = (await call("POST", "/orders", { customer: "Sample customer E", po: "UD" + run + ++n, lines: [{ productCode: pb, qty: 200 }] })).j;
const otherLine = (await get("/orders/" + other.id)).lines[0].id;
const wrong = await call("POST", "/units/" + loose.id + "/allocate", { orderId: other.id, lineId: otherLine });
check("another product is not allocated by accident", wrong.s === 409 && wrong.j.needsSubstitute === true);
check("a substitute needs a reason", (await call("POST", "/units/" + loose.id + "/allocate", { orderId: other.id, lineId: otherLine, substitute: true })).s === 400);
check("a supervisor can send a substitute", (await call("POST", "/units/" + loose.id + "/allocate", { orderId: other.id, lineId: otherLine, substitute: true, reason: "customer agreed on the phone" })).s === 200);

// cancelling what is on a machine
const c = await running(pa, 1000, 100);
const ask = await call("PUT", "/orders/" + c.id, { cancel: true });
check("cancelling a running order asks first", ask.s === 409 && ask.j.needsRunning === true, ask.j.message);
check("stop the job", (await call("PUT", "/orders/" + c.id, { cancel: true, running: "stop" })).s === 200);
const cj = (await get("/orders/" + c.id)).jobs.find((j) => j.id === c.job);
check("stopped job is closed with what it made", cj.status === "done", cj.status);
const k = await running(pb, 1000, 100);
const kept = await call("PUT", "/orders/" + k.id, { cancel: true, running: "keep" });
const board = await get("/plan/board?dept=knitting"); const kj = board.jobs.find((j) => j.id === k.job);
check("keep it running: still on the machine, now for stock", kept.s === 200 && kj && kj.status === "running" && kj.orderId !== k.id, kj && kj.status + " for " + kj.customer);
const kline = (await get("/orders/" + kj.orderId)).lines[0].id;
check("what it made can be packed", (await ready(kline)) === 100, (await ready(kline)) + " m");

// the same order number twice
const body = { customer: "Sample customer F", po: "TWICE" + run, lines: [{ productCode: pa, qty: 10 }] };
await call("POST", "/orders", body);
const twice = await call("POST", "/orders", body);
check("a repeated order number is asked about", twice.s === 409 && twice.j.needsConfirm === true, twice.j.message);
check("and saved when confirmed", (await call("POST", "/orders", { ...body, confirmDuplicatePo: true })).s === 201);
