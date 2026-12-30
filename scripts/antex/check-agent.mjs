// The agent's despatch note, typed by quantity: stock at Cape Town goes down by exactly that, the order closes, the same
// number is refused, below nothing asks first, returns and cancel put it back. AX_API=http://127.0.0.1:PORT node scripts/antex/check-agent.mjs
const B = (process.env.AX_API || "http://127.0.0.1:8091") + "/api/ax";
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j }; };
const check = (name, good, seen = "") => { console.log((good ? "ok   " : "FAIL ") + name + (seen ? " (" + seen + ")" : "")); };
const get = async (p) => (await call("GET", p)).j;
const run = Date.now().toString(36);
const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });
const customer = "Sample customer D";

const lk = await get("/lookups");
const pk = lk.packaging.find((x) => !x.canHold).key, boxPk = lk.packaging.find((x) => x.canHold).key;
const codes = (await get("/products?dept=knitting&limit=60")).rows.map((p) => p.code);
const [a, b, other] = [codes.at(-3), codes.at(-4), codes.at(-5)];
for (const c of [a, b]) await call("PUT", "/products/" + encodeURIComponent(c), { pieceWeightGpm: 10, pricePerM: 2 });
const mkOrder = async (lines) => (await call("POST", "/orders", { customer, po: "AG" + run + Math.random().toString(36).slice(2, 6), due: "2027-06-30", lines })).j;
const order = await mkOrder([{ productCode: a, qty: 300 }, { productCode: b, qty: 200 }]);
const lines = (await get("/orders/" + order.id)).lines;
const boxed = async (lineId, metres) => { const u = (await call("POST", "/packing/units", { lineId, packaging: pk, metres, packer: "T Tester", force: true, confirm: true })).j; return (await call("POST", "/packing/box", { unitIds: [(u.unit || u.units?.[0] || u).id], packaging: boxPk, packer: "T Tester" })).j.box; };
const boxes = [await boxed(lines[0].id, 300), await boxed(lines[1].id, 200), await boxed(lines[0].id, 100)];
const cape = async (code) => Math.round(((await get("/finished/summary")).byProduct.find((x) => x.code === code)?.away || {}).capetown || 0);
const startA = await cape(a), startB = await cape(b);
const sent = await call("POST", "/dispatch", { to: "capetown", unitIds: boxes.map((x) => x.id) });
check("boxes are sent to Cape Town", sent.s === 201 && (await cape(a)) === startA + 400 && (await cape(b)) === startB + 200, JSON.stringify(sent.j));

const ref = "AGT-" + run;
const note = (over) => call("POST", "/places/capetown/notes", { customer, theirRef: ref, leftOn: today, orderId: order.id, lines: [{ productCode: a, qty: 300 }, { productCode: b, qty: 200 }], ...over });
check("a future day is refused", (await note({ leftOn: "2099-01-01" })).s === 400);
check("a product that is not on the list is refused", (await note({ lines: [{ productCode: "NOPE-1", qty: 5 }] })).s === 400);
check("a product that is not on the order is refused", (await note({ lines: [{ productCode: other, qty: 5 }] })).s === 400);
check("a line with no quantity is refused", (await note({ lines: [{ productCode: a, qty: 0 }] })).s === 400);
const made = await note({});
check("the note is saved", made.s === 201, JSON.stringify(made.j));
check("Cape Town is down by exactly that", (await cape(a)) === startA + 100 && (await cape(b)) === startB, (await cape(a)) + " / " + (await cape(b)));
const o1 = await get("/orders/" + order.id);
check("the order it was for closes", !!o1.closedAt && o1.lines.every((l) => l.stage === "dispatched"), o1.lines.map((l) => l.dispatchedM + " " + l.stage).join(", "));
const again = await note({ theirRef: ref.toLowerCase() });
check("the same note number is refused, pointing at the first", again.s === 409 && again.j.existingId === made.j.id, JSON.stringify(again.j));
const detail = await get("/dispatch/" + made.j.id);
check("the note shows its lines and the order's figures", detail.kind === "agent" && detail.noteLines.length === 2 && detail.lines.reduce((s, l) => s + l.loadedM, 0) === 500, JSON.stringify(detail.lines.map((l) => [l.loadedM, l.shortM])));
const listed = (await get("/dispatch?limit=20")).find((d) => d.id === made.j.id);
check("the list counts it on the day the goods left", listed.day === today && listed.metres === 500 && listed.kind === "agent", JSON.stringify([listed.day, listed.metres]));

const low = await note({ theirRef: ref + "-LOW", orderId: undefined, lines: [{ productCode: a, qty: startA + 500 }] });
check("below nothing asks first", low.s === 409 && low.j.needsConfirm && /Below zero/.test(low.j.error), JSON.stringify(low.j));
const lowYes = await note({ theirRef: ref + "-LOW", orderId: undefined, confirm: true, lines: [{ productCode: a, qty: startA + 500 }] });
const summary = await get("/finished/summary");
check("and is saved when confirmed, shown as below nothing", lowYes.s === 201 && (await cape(a)) === -400 && summary.places.find((p) => p.key === "capetown").below >= 1, String(await cape(a)));
await call("POST", "/dispatch/" + lowYes.j.id + "/cancel", { reason: "Check: typed wrong" });
check("cancelling that note puts it back", (await cape(a)) === startA + 100, String(await cape(a)));

const back = await call("POST", "/dispatch/" + made.j.id + "/return", { reason: "Check: wrong colour", lines: [{ id: detail.noteLines[0].id, qty: 50 }] });
const o2 = await get("/orders/" + order.id);
check("goods brought back to the agent go on the balance and open the order again", back.s === 200 && (await cape(a)) === startA + 150 && !o2.closedAt && o2.lines[0].dispatchedM === 250, o2.lines[0].dispatchedM + " m, cape " + (await cape(a)));
const tooMany = await call("POST", "/dispatch/" + made.j.id + "/return", { reason: "Check", lines: [{ id: detail.noteLines[0].id, qty: 9999 }] });
check("more cannot come back than went", tooMany.s === 400, JSON.stringify(tooMany.j));
const trace = await get("/quality/trace/" + encodeURIComponent(boxes[0].label));
check("tracing a box says which agent notes have taken that product since", (trace.away || []).filter((x) => x.no === made.j.no).length === 1 && trace.away.every((x) => x.productCode === a), JSON.stringify((trace.away || []).map((x) => x.no)));

await call("POST", "/dispatch/" + made.j.id + "/cancel", { reason: "Check: made by mistake" });
const o3 = await get("/orders/" + order.id);
check("cancelling the note puts everything back", (await cape(a)) === startA + 400 && (await cape(b)) === startB + 200 && o3.lines.every((l) => l.dispatchedM === 0) && !o3.closedAt, (await cape(a)) + " / " + (await cape(b)));
const reuse = await note({});
check("after cancelling, the number can be typed again", reuse.s === 201, JSON.stringify(reuse.j));

await call("POST", "/quality/holds", { code: order.no || (await get("/orders/" + order.id)).no, reason: "Check: account on hold" });
const held = await note({ theirRef: ref + "-H" });
check("an order on hold cannot be sent from the agent either", held.s === 409 && /hold/i.test(held.j.error || ""), JSON.stringify(held.j));

// ---- the agent's count: the balance equals the count, and the history says who and why
const was = await cape(a);
const none = await call("POST", "/places/capetown/counts", { lines: [{ productCode: a, qty: 10 }] });
check("a count with no reason is refused", none.s === 400, JSON.stringify(none.j));
const dup = await call("POST", "/places/capetown/counts", { reason: "Check", lines: [{ productCode: a, qty: 1 }, { productCode: a, qty: 2 }] });
check("the same product twice is refused", dup.s === 400, JSON.stringify(dup.j));
const counted = await call("POST", "/places/capetown/counts", { reason: "Check: agent's month-end count", lines: [{ productCode: a, qty: 120 }, { productCode: b, qty: 0 }] });
check("the count is posted", counted.s === 201 && counted.j.differences.find((x) => x.productCode === a).diff === 120 - was, JSON.stringify(counted.j));
check("the balance equals the count", (await cape(a)) === 120 && (await cape(b)) === 0, (await cape(a)) + " / " + (await cape(b)));
const hist = (await get("/places/capetown/count")).history;
check("the history says who posted it and why", hist.some((h) => h.productCode === a && h.who && h.reason === "Check: agent's month-end count"), JSON.stringify(hist[0]));
