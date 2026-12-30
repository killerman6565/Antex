// Products sold by the piece: order 1 000 laces of 145 cm; the yarn need is for 1 450 m, packs and stock say pieces, rand use the price per piece.
// AX_API=http://127.0.0.1:PORT AX_THROWAWAY=1 node scripts/antex/check-pieces.mjs   (a throwaway database)
const B = (process.env.AX_API || "http://127.0.0.1:8091") + "/api/ax";
if (!process.env.AX_THROWAWAY) { console.log("FAIL run this only against a throwaway database (AX_THROWAWAY=1)"); process.exit(1); }
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j }; };
const check = (name, good, seen = "") => { console.log((good ? "ok   " : "FAIL ") + name + (seen ? " (" + seen + ")" : "")); };
const get = async (p) => (await call("GET", p)).j;
const enc = encodeURIComponent;

const sug = await get("/products/piece-suggestions");
check("products with a cut length in the code are offered", Array.isArray(sug) && sug.length > 250, String(sug.length));
const pick = sug.find((p) => p.lenCm === 145) || sug[0]; const code = pick.code;
check("sold by the piece needs a length", (await call("PUT", "/products/" + enc(code), { unit: "each", pieceLenCm: null })).s === 400);
await call("PUT", "/products/" + enc(code), { unit: "each", pieceLenCm: 145, pieceWeightGpm: 5, pricePerM: 2, packaging: (await get("/lookups")).packaging.find((k) => !k.canHold).key });
const mat = (await get("/materials?limit=5")).rows[0].code;
await call("PUT", "/materials/recipes/" + enc(code), { lines: [{ code: mat, kgPer100m: 1 }] });

const made = await call("POST", "/orders", { customer: "Sample customer B", po: "PIECE-1", due: "2027-06-30", lines: [{ productCode: code, qty: 1000 }] });
const order = await get("/orders/" + made.j.id); const line = order.lines[0];
check("1 000 laces are kept as 1 450 m of cord", line.qty === 1450 && line.pieceLenCm === 145 && order.jobs.find((j) => j.kind === "main").metres === 1450, line.qty + " m, job " + order.jobs.find((j) => j.kind === "main").metres);
const jobId = order.jobs.find((j) => j.kind === "main").id;
const need = (await get("/materials/job/" + jobId)).lines?.find((l) => l.code === mat)?.needKg;
check("the yarn need is for 1 450 m plus the allowance", need !== undefined && Math.abs(need - 14.5 * 1.05) < 0.02, String(need));
const changed = await call("PUT", "/orders/lines/" + line.id, { qty: 1200 });
check("changing the quantity is typed in pieces", changed.s === 200 && (await get("/orders/" + made.j.id)).lines[0].qty === 1740, JSON.stringify(changed.j));

const packed = await call("POST", "/packing/units", { lineId: line.id, packaging: (await get("/products/" + enc(code))).packaging, metres: 145, packer: "T Tester", force: true, confirm: true });
check("a pack of 100 knows it is pieces", packed.j.units?.[0]?.pieceLenCm === 145 && packed.j.units[0].metres === 145, JSON.stringify(packed.j).slice(0, 200));
const sum = await get("/finished/summary");
const prod = sum.byProduct.find((p) => p.code === code);
check("stock is shown per piece", prod.pieceLenCm === 145 && prod.onHandM === 145, JSON.stringify([prod.pieceLenCm, prod.onHandM]));
check("100 pieces at R2 are worth R200", Math.abs(prod.price * prod.onHandM - 200) < 0.5, (prod.price * prod.onHandM).toFixed(2));

const box = (await call("POST", "/packing/box", { packaging: (await get("/lookups")).packaging.find((k) => k.canHold).key, unitIds: [packed.j.units[0].id], packer: "T Tester" })).j.box;
const sent = await call("POST", "/dispatch", { to: "capetown", unitIds: [box.id] });
check("the box goes to Cape Town", sent.s === 201, JSON.stringify(sent.j).slice(0, 200));
const cape = async () => (await get("/places/capetown/count")).rows.find((r) => r.productCode === code);
const at = await cape();
const note = await call("POST", "/places/capetown/notes", { customer: "Sample customer B", theirRef: "PIECES-" + Date.now(), leftOn: new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" }), lines: [{ productCode: code, qty: 40 }] });
const after = await cape();
check("the agent's 40 pieces take 58 m off", note.s === 201 && Math.abs(at.qty - after.qty - 58) < 0.01 && after.pieceLenCm === 145, JSON.stringify([note.s, at?.qty, after?.qty, note.j]));
const counted = await call("POST", "/places/capetown/counts", { reason: "Sample count", lines: [{ productCode: code, qty: 50 }] });
check("a count is typed in pieces", counted.s === 201 || counted.s === 200, JSON.stringify(counted.j).slice(0, 200));
check("and 50 pieces are 72.5 m", Math.abs((await cape()).qty - 72.5) < 0.01, String((await cape()).qty));
const back = await call("POST", "/dispatch/" + note.j.id + "/return", { lines: [{ id: (await get("/dispatch/" + note.j.id)).noteLines[0].id, qty: 10 }], reason: "Sample return" });
check("a return is typed in pieces", back.s === 200 && Math.abs((await cape()).qty - 87) < 0.01, JSON.stringify([back.s, back.j, (await cape()).qty]));
const cost = await get("/costing/product/" + enc(code));
check("costing compares per metre with per metre", Math.abs(cost.pricePerM - 2 / 1.45) < 0.001, String(cost.pricePerM));
