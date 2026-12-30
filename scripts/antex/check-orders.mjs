// Order to dispatch check against a running API with sample data loaded. Run: AX_API=http://127.0.0.1:8103 node scripts/antex/check-orders.mjs
// It creates Sample-customer records (orders, a status link, a count) and leaves them; run it against a throwaway database.
const ROOT = process.env.AX_API || "http://127.0.0.1:8091";
const B = ROOT + "/api/ax";
const call = async (m, p, body, base = B) => { const r = await fetch(base + p, { method: m, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t.slice(0, 200); } return { s: r.status, j }; };
let fails = 0;
const ok = (n, cond, extra = "") => { if (!cond) fails++; console.log((cond ? "ok   " : "FAIL ") + n + (extra ? " " + extra : "")); return cond; };
const step = (n, r, f) => { const bad = r.s >= 400; if (bad) fails++; console.log((bad ? "FAIL " : "ok   ") + r.s + " " + n + " " + (bad ? JSON.stringify(r.j).slice(0, 300) : f ? f(r.j) : "")); return r.j; };
const expectFail = (n, r, code, word) => { const good = r.s === code && (!word || JSON.stringify(r.j).toLowerCase().includes(word)); if (!good) fails++; console.log((good ? "ok   " : "FAIL ") + r.s + " (expected " + code + ") " + n + " " + ((r.j && (r.j.message || r.j.error)) || "").slice(0, 110)); return r.j; };
const tag = String(Date.now()).slice(-6);
const CUST = "Sample customer C";

// ---- customer codes, order with two lines of one product, group tag
const prods = step("find product", await call("GET", "/products?dept=weaving&q=webbing&limit=2"), (j) => j.rows.map((p) => p.code).join(","));
const code = prods.rows[0].code;
const alias = "SC-" + tag;
step("save customer code", await call("POST", "/orders/aliases", { customer: CUST, productCode: code, alias }));
expectFail("customer code for a missing product", await call("POST", "/orders/aliases", { customer: CUST, productCode: "NOPE", alias: "X" }), 400);
const found = step("search by customer code", await call("GET", "/orders/aliases/search?customer=" + encodeURIComponent(CUST) + "&q=SC-" + tag.slice(0, 3)), (j) => j.map((a) => a.alias + "->" + a.code).join(","));
ok("alias search finds the product", found.some((a) => a.alias === alias && a.code === code));
const due = new Date(Date.now() + 6 * 864e5).toISOString().slice(0, 10), po = "CHK-" + tag;
const ord = step("order using their code and a group tag", await call("POST", "/orders", { customer: CUST, po, due, lines: [{ customerCode: alias, qty: 1000, groupTag: "G-" + tag }, { productCode: code, qty: 500, groupTag: "G-" + tag }] }), (j) => j.no);
const det = step("order detail", await call("GET", "/orders/" + ord.id), (j) => j.stage + ", steps " + j.steps.length);
ok("line took our product code from their code", det.lines[0].productCode === code && det.lines[0].customerCode === alias);
ok("group tag kept on both lines", det.lines.every((l) => l.groupTag === "G-" + tag));
ok("six steps, in order", det.steps.map((s) => s.key).join() === "prep,setup,main,finishing,packing,dispatch");
ok("the machine step carries the department's name", !["Main run", "Machines", "Main"].includes(det.steps.find((s) => s.key === "main").name), det.steps.find((s) => s.key === "main").name);
const groups = step("job groups", await call("GET", "/orders/groups"), (j) => JSON.stringify(j.filter((g) => g.groupTag === "G-" + tag)));
ok("planner can list the group", groups.some((g) => g.groupTag === "G-" + tag && g.jobs === 2));
const dup = step("duplicate PO check", await call("GET", "/orders/duplicate?customer=" + encodeURIComponent(CUST) + "&po=" + po), (j) => j.length + " found");
ok("duplicate found", dup.length === 1);

// ---- step tracker: an order due yesterday with nothing done is late and stuck at the first step that should have finished
const past = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10);
const lateOrd = step("order already past its due date", await call("POST", "/orders", { customer: CUST, due: past, lines: [{ productCode: code, qty: 300 }] }), (j) => j.no);
const ld = (await call("GET", "/orders/" + lateOrd.id)).j;
ok("late step is marked", ld.steps.some((s) => s.late), ld.steps.map((s) => s.key + ":" + s.state + (s.late ? "!" : "")).join(" "));
const stuck = step("list filtered by late step", await call("GET", "/orders?lateStep=main&limit=400"), (j) => j.length + " orders");
ok("filter returns the late order", stuck.some((o) => o.id === lateOrd.id) && stuck.every((o) => o.lateStep === "main"));
step("list filtered by department", await call("GET", "/orders?dept=weaving&lateStep=packing"), (j) => j.length + " orders");
const lst = (await call("GET", "/orders?limit=5")).j; ok("list rows carry steps", lst.length > 0 && lst[0].steps.length === 6);

// ---- quote that nets finished stock
const stockProd = (await call("GET", "/finished/summary")).j.byProduct.find((p) => p.freeM > 0);
if (stockProd) { const q = step("stock check", await call("GET", "/orders/stock-check?product=" + stockProd.code + "&metres=" + (stockProd.freeM + 1000)), (j) => JSON.stringify(j)); ok("stock netted off", q.fromStockM === Math.round(stockProd.freeM * 10) / 10 && q.toMakeM === 1000, JSON.stringify(q)); }
expectFail("stock check without metres", await call("GET", "/orders/stock-check?product=" + code), 400);

// ---- PO files
const b64 = Buffer.from("PO test file").toString("base64");
const fl = step("attach a PO file", await call("POST", "/orders/" + ord.id + "/files", { name: "po.txt", mime: "text/plain", data: b64 }), (j) => "id " + j.id);
ok("file listed", (await call("GET", "/orders/" + ord.id + "/files")).j.length === 1);
const dl = await fetch(B + "/orders/files/" + fl.id); ok("file downloads as it went in", (await dl.text()) === "PO test file" && dl.headers.get("content-disposition").includes("po.txt"));
expectFail("file that is not base64", await call("POST", "/orders/" + ord.id + "/files", { name: "x", data: "<script>" }), 400);
expectFail("file too big", await call("POST", "/orders/" + ord.id + "/files", { name: "big", data: "A".repeat(2_100_000) }), 400, "too big");
step("remove file", await call("DELETE", "/orders/files/" + fl.id));

// ---- customer status link (public, read only)
const lk = step("make status link", await call("POST", "/orders/links", { customer: CUST, days: 30 }), (j) => j.path.slice(0, 16) + "...");
ok("token is long", lk.token.length >= 40);
const pub = step("public page data", await call("GET", "/public/status/" + lk.token), (j) => j.orders.length + " open orders");
ok("public page shows the customer's order", pub.customer === CUST && pub.orders.some((o) => o.no === ord.no));
const flat = JSON.stringify(pub);
ok("public page exposes nothing internal", !/machine|"notes"|jobNo|operator|packer|created_by|createdBy|predictedEnd|"id"/.test(flat), "keys: " + Object.keys(pub.orders[0] || {}).join(","));
ok("public page shows only this customer", pub.orders.every((o) => !o.no.startsWith("STOCK")) && !flat.includes("Sample customer A"));
const wrong = await call("GET", "/public/status/" + "x".repeat(43)); ok("wrong token answers 404", wrong.s === 404);
const list = (await call("GET", "/orders/links?customer=" + encodeURIComponent(CUST))).j;
ok("link list never shows the token or its hash", !JSON.stringify(list).includes(lk.token) && !/token/i.test(JSON.stringify(list)));
const posted = await call("POST", "/public/status/" + lk.token, {}); ok("public page cannot be written to", posted.s >= 400);
step("revoke link", await call("POST", "/orders/links/" + lk.id + "/revoke", {}));
expectFail("revoked link stops working", await call("GET", "/public/status/" + lk.token), 404);
expectFail("link for a customer that does not exist", await call("POST", "/orders/links", { customer: "Nobody Ltd " + tag }), 400);

// ---- inbox: duplicate detection and conversion
const ib = step("add inbox request with the same customer and PO", await call("POST", "/inbox", { subject: "Order " + po, from: "buyer@example.com", body: "Please order for " + CUST + "\nPO No: " + po + "\n" + code + " 800 m\nDelivery by " + due }), (j) => "id " + j.id + ", customer " + (j.parsed && j.parsed.customer));
const ibGet = step("inbox item", await call("GET", "/inbox/" + ib.id), (j) => "duplicates " + JSON.stringify(j.duplicates));
ok("inbox flags the duplicate order", ibGet.duplicates && ibGet.duplicates.some((d) => d.kind === "order" && d.id === ord.id));
const ibList = (await call("GET", "/inbox?status=new")).j; ok("inbox list carries duplicates", ibList.rows.find((r) => r.id === ib.id).duplicates.length > 0);
const fromInbox = step("order made from the inbox request", await call("POST", "/orders", { customer: CUST, po: po + "-B", due, source: "pasted", lines: [{ productCode: code, qty: 800 }] }), (j) => j.no);
step("mark converted", await call("POST", "/inbox/" + ib.id + "/converted", { orderId: fromInbox.id }));
expectFail("converting twice", await call("POST", "/inbox/" + ib.id + "/converted", { orderId: fromInbox.id }), 400);
ok("inbox shows it as converted", (await call("GET", "/inbox/" + ib.id)).j.orderNo === fromInbox.no);

// ---- dispatch against an order, part delivery, quality hold, over-dispatch, signature
const ready = (await call("GET", "/dispatch/ready-orders")).j.filter((o) => o.readyM > 0 && o.orderedM > 100 && o.customer !== "STOCK");
const target = ready[0];
if (!target) console.log("skip  no sample order has packed stock");
else {
  const view = step("order laid out for loading", await call("GET", "/dispatch/order/" + target.id), (j) => j.lines.length + " lines, " + j.units.length + " units waiting");
  ok("lines carry ordered, to load and to make", view.lines.every((l) => "orderedM" in l && "stillToLoadM" in l && "stillToMakeM" in l && "shortM" in l));
  const u1 = view.units.find((u) => !u.held), u2 = view.units.find((u) => !u.held && u.id !== (u1 && u1.id));
  const other = (await call("GET", "/units?limit=200")).j.find((u) => u.orderId && u.orderId !== target.id && !u.parentId && u.status !== "dispatched");
  if (other) expectFail("a unit of another order cannot go on this order's note", await call("POST", "/dispatch", { orderId: target.id, labels: [other.label] }), 400, "another order");
  const hold = step("hold a unit", await call("POST", "/quality/holds", { code: u1.label, reason: "Check width" }), (j) => "hold " + j.id);
  expectFail("held unit cannot be loaded", await call("POST", "/dispatch", { orderId: target.id, labels: [u1.label] }), 409, "quality hold");
  const viaHold = (await call("GET", "/dispatch/order/" + target.id)).j; ok("hold reason shown in the load list", viaHold.units.find((u) => u.id === u1.id).held === "Check width");
  step("release hold", await call("POST", "/quality/holds/" + hold.id + "/release", { note: "ok" }));
  const dn = step("part delivery against the order", await call("POST", "/dispatch", { orderId: target.id, labels: [u1.label], mode: "collection", vehicle: "NP 123", driver: "T Driver", courier: "Own", waybill: "W-" + tag }), (j) => j.no);
  const note = step("delivery note", await call("GET", "/dispatch/" + dn.id), (j) => j.mode + ", " + j.lines.length + " lines");
  ok("note carries collection details", note.mode === "collection" && note.vehicle === "NP 123" && note.orderId === target.id);
  const l1 = note.lines.find((l) => l.productCode === u1.productCode);
  ok("note shows ordered, loaded and short per line", l1 && l1.loadedM > 0 && l1.orderedM >= l1.loadedM && "shortM" in l1, JSON.stringify(l1));
  const od = (await call("GET", "/orders/" + target.id)).j; ok("order moved on after the part delivery", od.units.some((u) => u.status === "dispatched") && od.stage !== "waiting", od.stage);
  expectFail("unit already dispatched", await call("POST", "/dispatch", { orderId: target.id, labels: [u1.label] }), 400, "dispatched");
  // over-dispatch: shrink the line so the next unit goes over it
  if (u2) {
    const line = od.lines.find((l) => l.id === u2.lineId);
    await call("PUT", "/orders/lines/" + line.id, { qty: 1 });
    const over = await call("POST", "/dispatch", { orderId: target.id, labels: [u2.label] });
    ok("going over the ordered metres asks for confirmation", over.s === 409 && over.j.needsConfirm, over.j.message || "");
    step("over-dispatch confirmed", await call("POST", "/dispatch", { orderId: target.id, labels: [u2.label], confirm: true }), (j) => j.no);
  }
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  expectFail("signature needs a name", await call("POST", "/dispatch/" + dn.id + "/sign", { signature: png }), 400);
  expectFail("signature must be a PNG picture", await call("POST", "/dispatch/" + dn.id + "/sign", { signedBy: "A", signature: "data:text/html;base64,AAAA" }), 400);
  step("sign on screen", await call("POST", "/dispatch/" + dn.id + "/sign", { signedBy: "Thandi", signature: png }));
  step("add signed copy", await call("POST", "/dispatch/" + dn.id + "/sign", { signedBy: "Thandi", signedCopy: Buffer.from("scan").toString("base64"), signedCopyName: "signed.pdf" }));
  const sg = (await call("GET", "/dispatch/" + dn.id)).j; ok("note shows who signed", sg.signedBy === "Thandi" && sg.signature.startsWith("data:image/png") && sg.signedCopyName === "signed.pdf");
  const cp = await fetch(B + "/dispatch/" + dn.id + "/signed-copy"); ok("signed copy downloads", (await cp.text()) === "scan");
  ok("list shows signed", (await call("GET", "/dispatch?limit=5")).j.some((d) => d.id === dn.id && d.signed));
}

// ---- box x of y and customer code on units
const loose = (await call("GET", "/units?kind=unit&limit=100")).j.filter((u) => !u.parentId && u.status !== "dispatched" && u.status !== "void");
if (loose.length >= 2) {
  const box = step("box 2 of 5", await call("POST", "/packing/box", { unitIds: [loose[0].id, loose[1].id], packaging: "big_box", boxNo: 2, boxOf: 5 }), (j) => j.box.label + " " + j.box.boxNo + "/" + j.box.boxOf);
  ok("box number saved", box.box.boxNo === 2 && box.box.boxOf === 5);
}

// ---- finding anything by its code
const anyUnit = (await call("GET", "/units?limit=1")).j[0];
for (const [n, c, type] of [["unit label", anyUnit.label, anyUnit.kind], ["order number", ord.no, "order"], ["job card", (await call("GET", "/orders/" + ord.id)).j.jobs[0].no, "job"]]) {
  const r = step("find " + n, await call("GET", "/units/find/" + encodeURIComponent(c)), (j) => j.type + " " + j.to); ok("find " + n + " says " + type, r.type === type);
}
const mach = (await call("GET", "/machines?limit=1")).j; const mc = Array.isArray(mach) ? mach[0] : (mach.rows || [])[0];
if (mc) step("find machine", await call("GET", "/units/find/" + encodeURIComponent(mc.code)), (j) => j.type + " " + j.to);
expectFail("find something that does not exist", await call("GET", "/units/find/ZZZ-NOPE-1"), 404);

// ---- finished stock count by scanning
const cs = step("open a count", await call("POST", "/counts", { location: "" }), (j) => "id " + j.id);
const stockNow = (await call("GET", "/units?limit=20&top=1")).j.filter((u) => ["stock", "allocated"].includes(u.status) && !u.parentId);
step("scan a unit that is there", await call("POST", "/counts/" + cs.id + "/scan", { label: stockNow[0].label }), (j) => j.result);
const rep = await call("POST", "/counts/" + cs.id + "/scan", { label: stockNow[0].label }); ok("scanning twice is noticed", rep.j.repeat === true);
const unk = await call("POST", "/counts/" + cs.id + "/scan", { label: "AX-999999" }); ok("unknown label is unexpected", unk.j.result === "unexpected", unk.j.why);
const disp = (await call("GET", "/units?status=dispatched&limit=1")).j[0];
if (disp) { const dsc = await call("POST", "/counts/" + cs.id + "/scan", { label: disp.label }); ok("dispatched unit is unexpected", dsc.j.result === "unexpected" && /dispatched/i.test(dsc.j.why), dsc.j.why); }
const cv = step("count view", await call("GET", "/counts/" + cs.id), (j) => j.foundCount + " found, " + j.missing.length + " missing, " + j.unexpected.length + " unexpected");
ok("found, missing and unexpected add up", cv.foundCount + cv.missing.length === cv.expectedCount && cv.unexpected.length >= 1);
const ap = step("approve the count without voiding anything", await call("POST", "/counts/" + cs.id + "/approve", { voidIds: [] }), (j) => JSON.stringify(j));
ok("nothing voided when none chosen", ap.voided === 0);
expectFail("approve again", await call("POST", "/counts/" + cs.id + "/approve", {}), 400, "closed");
expectFail("scan into a closed count", await call("POST", "/counts/" + cs.id + "/scan", { label: stockNow[0].label }), 400, "closed");
const cs2 = (await call("POST", "/counts", { location: "Raw store" })).j;
const miss = (await call("GET", "/counts/" + cs2.id)).j; ok("count for a location expects only that location", miss.expectedCount <= cv.expectedCount);
step("cancel a count", await call("POST", "/counts/" + cs2.id + "/cancel", {}));

// ---- on time in full
const ot = step("on time in full", await call("GET", "/orders/otif?days=365"), (j) => j.orders + " orders, " + j.totalPct + "%");
ok("otif rows have the figures", Array.isArray(ot.rows) && ot.rows.every((r) => "otifPct" in r && r.otif <= r.orders));

// the date check: the line goes in the queue, the real planner drafts it, and everything is rolled back
const count = async () => (await call("GET", "/orders?limit=2000")).j.length;
const n0 = await count(), small = (await call("POST", "/plan/promise", { product: code, metres: 2000 })).j;
ok("the date check gives a date", !!small.ready && Math.abs(small.toMakeM + small.fromStockM - 2000) < 0.01, JSON.stringify(small));
const huge = (await call("POST", "/plan/promise", { product: code, metres: 3000000, due: new Date(Date.now() - 86400000).toISOString().slice(0, 10) })).j;
ok("an impossible date is refused, with the earliest one", huge.meets === false && huge.ready > small.ready, JSON.stringify([huge.ready, small.ready, huge.cannot]));
ok("and nothing was saved", (await count()) === n0, n0 + " and " + (await count()));
expectFail("date check without metres", await call("POST", "/plan/promise", { product: code }), 400);

// a customer's over-delivery limit: the tablet says stop at the right metre
const cust = (await call("GET", "/customers?q=" + encodeURIComponent("Sample customer F"))).j[0];
if (cust) {
  expectFail("a limit over 100 percent", await call("PUT", "/customers/" + cust.id, { overPct: 500 }), 400);
  step("set the limit to 10%", await call("PUT", "/customers/" + cust.id, { overPct: 10 }), () => "");
  const o = (await call("POST", "/orders", { customer: cust.name, po: "OV-" + tag, lines: [{ productCode: code, qty: 1000 }] })).j;
  const job = (await call("GET", "/orders/" + o.id)).j.jobs.find((j) => j.kind === "main");
  const loom = (await call("GET", "/floor/machines?dept=weaving")).j.find((m) => !m.running.length && !m.next.length && m.kind === "production" && m.status !== "down") || (await call("GET", "/floor/machines?dept=weaving")).j.find((m) => !m.running.length);
  await call("POST", "/plan/jobs/" + job.id + "/assign", { machine: loom.code });
  await call("POST", "/floor/jobs/" + job.id + "/start", { operator: "Check", machine: loom.code });
  const book = async (m) => (await call("POST", "/floor/jobs/" + job.id + "/output", { operator: "Check", metres: m, confirm: true })).j;
  const b1 = await book(1050); ok("past the order but inside the limit says how far it may go", /takes up to 1100 m/.test(b1.warn), b1.warn);
  const b2 = await book(100); ok("past the limit says stop", /takes no more than 10% over.*50 m past it.*Stop now/.test(b2.warn), b2.warn);
  step("clear the limit", await call("PUT", "/customers/" + cust.id, { overPct: "" }), () => "");
  ok("an empty limit is no rule", (await call("GET", "/customers?q=" + encodeURIComponent(cust.name))).j[0].overPct === null);
  await call("POST", "/floor/jobs/" + job.id + "/finish", { operator: "Check" });
}

console.log(fails ? "\n" + fails + " FAILED" : "\nALL OK");
process.exit(fails ? 1 : 0);
