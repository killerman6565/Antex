// End-to-end check against a running API with sample data loaded. Run: node scripts/antex/check-flow.mjs (set AX_API to point elsewhere). It creates a few Sample-customer records.
const B = (process.env.AX_API || "http://127.0.0.1:8091") + "/api/ax";
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t.slice(0, 200); } return { s: r.status, j }; };
let fails = 0;
const step = (n, r, f) => { const bad = r.s >= 400; if (bad) fails++; console.log((bad ? "FAIL " : "ok   ") + r.s + " " + n + " " + (bad ? JSON.stringify(r.j).slice(0, 300) : f ? f(r.j) : "")); return r.j; };
const expectFail = (n, r, code) => { const good = r.s === code; if (!good) fails++; console.log((good ? "ok   " : "FAIL ") + r.s + " (expected " + code + ") " + n + " " + (r.j && r.j.message || "").slice(0, 160)); };
// 1 order for a real woven product, with a repeat-order lookup
const prods = step("find woven product", await call("GET", "/products?dept=weaving&q=webbing&limit=2"), (j) => j.rows.map((p) => p.code).join(","));
const code = prods.rows[0].code;
step("set rate+weight on product", await call("PUT", "/products/" + code, { pieceWeightGpm: 4.2, runRateMpm: 3.5 }));
const due = new Date(Date.now() + 9 * 864e5).toISOString().slice(0, 10);
const parse = step("parse pasted email", await call("POST", "/orders/parse", { text: "Hi, please order for Sample customer B\nPO No: AB-4471\n" + code + " 2 500 m\nDelivery by " + due }), (j) => JSON.stringify({ c: j.customer, po: j.po, due: j.due, l: j.lines.map((l) => l.productCode + ":" + l.qty) }));
const ord = step("create order", await call("POST", "/orders", { customer: "Sample customer B", po: "AB-4471", due, source: "pasted", lines: [{ productCode: code, qty: 2500 }, { productCode: code, qty: 400 }] }), (j) => j.no + " " + j.jobs.join(","));
const od = step("order detail", await call("GET", "/orders/" + ord.id), (j) => j.stage + " " + j.risk + " lines " + j.lines.length);
step("last order for customer", await call("GET", "/orders/last?customer=" + encodeURIComponent("Sample customer B")), (j) => j.order && j.order.no + " lines " + j.lines.length);
// draft plan
const dr = step("draft plan weaving", await call("POST", "/plan/draft", { dept: "weaving" }), (j) => JSON.stringify(j));
let b = step("board weaving", await call("GET", "/plan/board?dept=weaving"), (j) => j.jobs.length + " jobs, " + j.counts.draft + " drafts, queue " + j.queue.length);
const mine = b.jobs.filter((j) => j.orderId === ord.id);
console.log("   my draft jobs:", mine.map((j) => j.no + " " + j.kind + " " + j.machine + " " + j.status + " " + (j.plannedStart || "").slice(5, 16) + "->" + (j.plannedEnd || "").slice(5, 16) + " " + j.risk).join(" | "));
step("approve drafts", await call("POST", "/plan/approve", { dept: "weaving" }), (j) => JSON.stringify(j));
b = (await call("GET", "/plan/board?dept=weaving")).j;
const main = b.jobs.find((j) => j.orderId === ord.id && j.kind === "main");
step("job card", await call("GET", "/plan/jobs/" + main.id + "/card"), (j) => j.job.no + " setup fields " + j.setup.fields.length + " prep " + j.prep.length);
// tablet
step("people", await call("GET", "/floor/people?dept=weaving"), (j) => j.length + " people");
await call("PUT", "/people/10", { resetPin: true });
const login = step("login first time", await call("POST", "/floor/login", { clock: "10" }), (j) => JSON.stringify(j));
await call("PUT", "/people/10", { resetPin: true }); step("set pin", await call("POST", "/floor/pin", { clock: "10", pin: "1234" }));
expectFail("wrong pin", await call("POST", "/floor/login", { clock: "10", pin: "0000" }), 400);
const me = step("login", await call("POST", "/floor/login", { clock: "10", pin: "1234" }), (j) => j.label);
const op = me.label;
step("setup + stopwatch", await call("POST", "/floor/jobs/" + main.id + "/setup", { operator: op, values: { weftGearA: "34", pickGearA: "28" }, sampleG: 21, sampleM: 5, stopwatchSec: 170 }), (j) => JSON.stringify(j));
step("start job", await call("POST", "/floor/jobs/" + main.id + "/start", { operator: op }));
expectFail("start again", await call("POST", "/floor/jobs/" + main.id + "/start", { operator: op }), 400);
step("output", await call("POST", "/floor/jobs/" + main.id + "/output", { operator: op, metres: 600 }), (j) => JSON.stringify(j));
const reasons = (await call("GET", "/reasons")).j.filter((r) => r.kind === "stop");
const stop = step("stop machine", await call("POST", "/floor/machines/" + main.machine + "/stop", { operator: op, reasonId: reasons[0].id }), (j) => JSON.stringify(j));
expectFail("start while stopped", await call("POST", "/floor/jobs/" + main.id + "/start", { operator: op }), 400);
step("tile while stopped", await call("GET", "/floor/machines/" + main.machine), (j) => j.state + " stops " + j.stops.length);
step("resume", await call("POST", "/floor/stops/" + stop.id + "/resume", { operator: op }), (j) => JSON.stringify(j));
step("reject", await call("POST", "/floor/rejects", { operator: op, jobId: main.id, kg: 2.4, reason: "Broken ends" }), (j) => JSON.stringify(j));
step("output total", await call("POST", "/floor/jobs/" + main.id + "/output", { operator: op, total: 2520, confirm: true }), (j) => JSON.stringify(j)); // booked straight after the last one, so it is confirmed
step("finish", await call("POST", "/floor/jobs/" + main.id + "/finish", { operator: op, total: 2520, confirm: true }));
// packing
const ready = step("packing ready", await call("GET", "/packing/ready?q=" + od.no), (j) => j.lines.map((l) => l.lineNo + ":" + l.availableM).join(","));
const line = ready.lines.find((l) => l.lineNo === od.lines[0].lineNo);
step("calc target", await call("POST", "/packing/calc", { metres: 500, pieceWeightGpm: line.pieceWeightGpm, tareG: 45 }), (j) => JSON.stringify(j));
expectFail("weight out of tolerance", await call("POST", "/packing/units", { lineId: line.lineId, packaging: "spool", metres: 500, grossG: 9000, packer: op }), 409);
const pk = step("pack 4 spools", await call("POST", "/packing/units", { lineId: line.lineId, packaging: "spool", metres: 500, copies: 4, packer: op }), (j) => j.units.map((u) => u.label).join(",") + " left " + j.availableM);
expectFail("pack too much", await call("POST", "/packing/units", { lineId: line.lineId, packaging: "spool", metres: 5000, packer: op }), 409);
const box = step("box", await call("POST", "/packing/box", { unitIds: pk.units.slice(0, 2).map((u) => u.id), packaging: "big_box", packer: op }), (j) => j.box.label + " " + j.box.metres + "m");
step("scan box", await call("GET", "/units/scan/" + box.box.label), (j) => j.type + " children " + j.children.length);
step("dispatch", await call("POST", "/dispatch", { labels: [box.box.label, pk.units[2].label], courier: "Test", waybill: "W1" }), (j) => j.no);
const od2 = step("order after", await call("GET", "/orders/" + ord.id), (j) => j.stage + " produced " + j.lines[0].producedM + " packed " + j.lines[0].packedM + " dispatched " + j.lines[0].dispatchedM + " over " + j.lines[0].overM);
// raw materials
const m = (await call("GET", "/materials?q=yarn&limit=1")).j.rows[0];
const rc = step("receive", await call("POST", "/materials/receive", { code: m.code, qty: 500, lot: "T1", supplier: "Test" }), (j) => j.label);
step("issue", await call("POST", "/materials/issue", { code: m.code, qty: 120, jobId: main.id }), (j) => JSON.stringify(j.lots));
expectFail("issue too much", await call("POST", "/materials/issue", { code: m.code, qty: 99999 }), 400);
step("count", await call("POST", "/materials/count", { counts: [{ lotId: rc.id, qty: 370 }] }), (j) => JSON.stringify(j));
// quote + cancel
step("quote", await call("GET", "/plan/quote?product=" + code + "&metres=1000"), (j) => JSON.stringify(j));
const o3 = step("order 3 (to cancel)", await call("POST", "/orders", { customer: "Sample customer C", lines: [{ productCode: code, qty: 100 }] }), (j) => j.no);
step("change qty before start", await call("PUT", "/orders/lines/" + (await call("GET", "/orders/" + o3.id)).j.lines[0].id, { qty: 150 }));
step("cancel order", await call("PUT", "/orders/" + o3.id, { cancel: true }));
console.log(fails ? "\n" + fails + " FAILED" : "\nALL OK");
