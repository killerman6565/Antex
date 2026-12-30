// Stock places: boxes sent to Cape Town leave Durban and arrive there, the total and its value stay the same, and the
// note can be cancelled. Run against a throwaway API: AX_API=http://127.0.0.1:PORT node scripts/antex/check-places.mjs
const B = (process.env.AX_API || "http://127.0.0.1:8091") + "/api/ax";
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j }; };
const check = (name, good, seen = "") => { console.log((good ? "ok   " : "FAIL ") + name + (seen ? " (" + seen + ")" : "")); };
const get = async (p) => (await call("GET", p)).j;
const run = Date.now().toString(36);

const lk = await get("/lookups");
const pk = lk.packaging.find((x) => !x.canHold).key, boxPk = lk.packaging.find((x) => x.canHold).key;
const product = (await get("/products?dept=knitting&limit=60")).rows.map((p) => p.code).at(-2);
await call("PUT", "/products/" + encodeURIComponent(product), { pieceWeightGpm: 10, pricePerM: 2 });

const order = (await call("POST", "/orders", { customer: "Sample customer F", po: "PL" + run, due: "2027-06-30", lines: [{ productCode: product, qty: 300 }] })).j;
const detail = await get("/orders/" + order.id); const line = detail.lines[0];
const units = [];
for (let i = 0; i < 4; i++) units.push((await call("POST", "/packing/units", { lineId: line.id, packaging: pk, metres: 100, packer: "T Tester", force: true, confirm: true })).j);
const unitId = (u) => (u.unit || u.units?.[0] || u).id;
const boxes = [];
for (const u of units) boxes.push((await call("POST", "/packing/box", { unitIds: [unitId(u)], packaging: boxPk, packer: "T Tester" })).j.box);
check("four boxes of 100 m are packed for the order", boxes.length === 4 && boxes.every(Boolean), JSON.stringify(boxes[0]).slice(0, 100));

const mine = async () => { const s = await get("/finished/summary"); const p = s.byProduct.find((x) => x.code === product) || { onHandM: 0, away: {} }; return { durban: Math.round(p.onHandM || 0), cape: Math.round(p.away?.capetown || 0), totals: s.totals, places: s.places }; };
const before = await mine();
check("the starting figures can be read", before.durban >= 400, "durban " + before.durban + ", cape " + before.cape);
const valueOf = (s) => Math.round(s.totals.value + s.places.reduce((a, p) => a + p.value, 0));

const held = await call("POST", "/quality/holds", { code: boxes[3].label, reason: "Check: looks damaged" });
check("a box is put on hold", held.s === 201 || held.s === 200, JSON.stringify(held.j).slice(0, 80));
const refused = await call("POST", "/dispatch", { to: "capetown", unitIds: [boxes[3].id] });
check("a held box cannot be sent to Cape Town", refused.s === 409 && /hold/i.test(refused.j.error || ""), refused.j.error);

const sent = await call("POST", "/dispatch", { to: "capetown", unitIds: boxes.slice(0, 3).map((b) => b.id), courier: "Check courier" });
check("three boxes are sent on a transfer note", sent.s === 201, JSON.stringify(sent.j));
const after = await mine();
check("Durban is down by 300 m", before.durban - after.durban === 300, before.durban + " to " + after.durban);
check("Cape Town is up by 300 m", after.cape - before.cape === 300, before.cape + " to " + after.cape);
check("the total is the same", before.durban + before.cape === after.durban + after.cape);
check("and so is the value", valueOf(before) === valueOf(after), valueOf(before) + " and " + valueOf(after));
const note = await get("/dispatch/" + sent.j.id);
check("the note says it is a transfer to Cape Town with 300 m on it", note.kind === "transfer" && note.customer === "Cape Town" && note.noteLines.reduce((a, l) => a + l.qty, 0) === 300 && note.units.length === 3, JSON.stringify({ k: note.kind, c: note.customer, n: note.units.length }));
const o1 = await get("/orders/" + order.id);
check("a transfer is not a delivery: the order shows nothing sent", o1.lines[0].dispatchedM === 0 && o1.lines[0].stage === "packed", o1.lines[0].dispatchedM + " m, " + o1.lines[0].stage);
const again = await call("POST", "/dispatch", { to: "capetown", unitIds: [boxes[0].id] });
check("a box already sent cannot be sent again", again.s === 400, JSON.stringify(again.j));
const toCustomer = await call("POST", "/dispatch", { unitIds: [boxes[0].id] });
check("nor loaded on a Durban delivery note", toCustomer.s === 400, JSON.stringify(toCustomer.j));

const backOne = await call("POST", "/dispatch/" + sent.j.id + "/return", { unitIds: [boxes[0].id], reason: "Check: not wanted there" });
const afterBack = await mine();
check("a box brought back is Durban's again and leaves Cape Town", backOne.s === 200 && afterBack.durban === after.durban + 100 && afterBack.cape === before.cape + 200, afterBack.durban + " / " + afterBack.cape);

const cancel = await call("POST", "/dispatch/" + sent.j.id + "/cancel", { reason: "Check: made by mistake" });
const afterCancel = await mine();
check("cancelling the note puts it all back", cancel.s === 200 && afterCancel.durban === before.durban && afterCancel.cape === before.cape, JSON.stringify([cancel.j, afterCancel.durban, afterCancel.cape]));
const o2 = await get("/orders/" + order.id);
check("the order is as it was", o2.lines[0].dispatchedM === 0 && o2.lines[0].packedM === 400, o2.lines[0].packedM + " m packed");

// a place with stock cannot be switched off; a new place can be added
await call("POST", "/dispatch", { to: "capetown", unitIds: [boxes[0].id] });
const off = await call("PUT", "/places/capetown", { active: false });
check("a place that holds stock cannot be switched off", off.s === 400, JSON.stringify(off.j));
const added = await call("POST", "/places", { name: "Sample store " + run });
check("a new place can be added under Settings", added.s === 201, JSON.stringify(added.j));
const dup = await call("POST", "/places", { name: "Sample store " + run });
check("the same name twice is refused", dup.s === 400, JSON.stringify(dup.j));
await call("PUT", "/places/" + added.j.key, { active: false });
check("Durban cannot be switched off", (await call("PUT", "/places/durban", { active: false })).s === 400);
const stockCheck = await get("/orders/stock-check?product=" + encodeURIComponent(product) + "&metres=500");
check("the promise check says what is in Cape Town", (stockCheck.away || []).some((a) => a.place === "Cape Town" && a.metres >= 100), JSON.stringify(stockCheck.away));
