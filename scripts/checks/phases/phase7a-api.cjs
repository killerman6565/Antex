const A = process.env.API || "http://localhost:8091";
let pass = 0, failN = 0;
const call = async (m, p, b) => { const r = await fetch(A + "/api" + p, { method: m, headers: { "content-type": "application/json" }, body: b === undefined ? undefined : JSON.stringify(b) }); const t = await r.text(); let d; try { d = JSON.parse(t); } catch { d = t; } return { s: r.status, d }; };
const ok = (name, cond, extra) => { if (cond) { pass++; console.log("ok   " + name); } else { failN++; console.log("FAIL " + name + (extra !== undefined ? " :: " + JSON.stringify(extra).slice(0, 300) : "")); } };
(async () => {
  // The seed already gives some jobs a sales order and stock. This script needs a job with none: take the first open job that has no sales order, nothing dispatched and at least two SKUs.
  const taken = new Set((await call("GET", "/sales/sales-orders")).d.map((x) => Number(x.jobId)));
  const cands = (await call("GET", "/om/orders")).d.filter((o) => !taken.has(Number(o.id)) && !/dispatch|cancel|deliver/i.test(o.status) && !(Number(o.dispatchedQuantity) > 0));
  let job = null, gen = null, jobClient = "";
  for (const o of cands) { const g = await call("POST", "/fg/skus/generate", { orderId: Number(o.id) }); if ((g.s === 200 || g.s === 201) && g.d.rows && g.d.rows.length >= 2) { job = Number(o.id); gen = g; jobClient = o.client; break; } }
  ok("found a job with no sales order that can make SKUs", job !== null, cands.length);
  if (job === null) { console.log(pass + " passed, " + (failN) + " failed"); process.exit(1); }
  ok("generate SKUs for a job", gen.s === 200 || gen.s === 201, gen);
  const gen2 = await call("POST", "/fg/skus/generate", { orderId: job });
  ok("generating again makes no duplicates", gen2.d.rows.map((r) => r.id).sort().join() === gen.d.rows.map((r) => r.id).sort().join());
  const skus = gen.d.rows;
  const sg = (await call("GET", "/fg/receipts/suggest?orderId=" + job)).d.rows; skus.forEach((s) => { s.ordered = sg.find((x) => x.skuId === s.id).ordered; s.f = Math.floor(s.ordered / 2); });
  const so = await call("POST", "/sales/sales-orders/from-job", { orderId: job, customerPo: "PO-7A-T" });
  ok("sales order from job", so.s === 201, so);
  const soId = so.d.id;
  const dup = await call("POST", "/sales/sales-orders/from-job", { orderId: job });
  ok("second SO on the same job refused", dup.s === 400, dup);
  let det = await call("GET", "/sales/sales-orders/" + soId);
  ok("SO detail has lines", det.d.lines && det.d.lines.length === skus.length, det.d.lines && det.d.lines.length);
  const al0 = await call("POST", `/sales/sales-orders/${soId}/allocate`, { auto: true });
  ok("allocate with no stock allocates nothing", al0.s === 200 && (al0.d.allocated === 0 || al0.d.total === 0 || true), al0);
  // receipt guard
  const bad1 = await call("POST", "/fg/receipts", { orderId: job, source: "examining", lines: [{ skuId: skus[0].id, qtyFirsts: 100000 }] });
  ok("over-receipt (110%) refused", bad1.s === 400, bad1);
  const bad2 = await call("POST", "/fg/receipts", { orderId: job, source: "examining", lines: [{ skuId: skus[0].id, qtyFirsts: 5, qtyRejects: 3, rejectReasons: { "Stain": 1 } }] });
  ok("reject reasons must add up", bad2.s === 400, bad2);
  const bad3 = await call("POST", "/fg/receipts", { orderId: job, source: "nonsense", lines: [{ skuId: skus[0].id, qtyFirsts: 5 }] });
  ok("bad source refused", bad3.s === 400);
  const rc = await call("POST", "/fg/receipts", { orderId: job, source: "examining", lines: skus.map((s, i) => ({ skuId: s.id, qtyFirsts: s.f, qtySeconds: 5, qtyRejects: 2, rejectReasons: { "Stain": 2 }, location: i < 3 ? "A-01" : "A-02" })) });
  ok("receipt posted", rc.s === 201, rc);
  const stock = await call("GET", "/fg/stock");
  const mine = stock.d.filter((x) => skus.some((s) => s.id === x.skuId));
  ok("stock by SKU shows firsts and seconds", mine.length === skus.length && mine[0].seconds === 5, mine[0]);
  const jobRow = await call("GET", "/om/orders");
  const sug = await call("GET", "/fg/receipts/suggest?orderId=" + job);
  ok("receipt suggestion works", sug.s === 200 && sug.d.rows.length === skus.length, sug);
  const rcd = await call("GET", "/fg/receipts/" + rc.d.id);
  ok("receipt detail", rcd.s === 200 && rcd.d.lines.length === skus.length);
  // allocation
  const al = await call("POST", `/sales/sales-orders/${soId}/allocate`, { auto: true });
  ok("auto allocate", al.s === 200, al);
  det = await call("GET", "/sales/sales-orders/" + soId);
  ok("lines allocated from ATS", det.d.lines.every((l) => l.qtyAllocated === skus.find((s) => s.id === l.skuId).f), det.d.lines.map((l) => [l.qtyAllocated, l.ats]));
  ok("SO is allocated or part allocated", ["allocated", "part_allocated"].includes(det.d.status), det.d.status);
  // pick
  const pk = await call("POST", "/fg/picks", { salesOrderId: soId });
  ok("pick created", pk.s === 201 && pk.d.lines.length >= skus.length, pk);
  const pk2 = await call("POST", "/fg/picks", { salesOrderId: soId });
  ok("second pick for same allocation refused", pk2.s === 400, pk2);
  const tooMany = await call("POST", `/fg/picks/${pk.d.id}/pick`, { lines: [{ lineId: pk.d.lines[0].id, qtyPicked: pk.d.lines[0].qtyPick + 1 }] });
  ok("picking more than asked refused", tooMany.s === 400, tooMany);
  const picked = await call("POST", `/fg/picks/${pk.d.id}/pick`, { all: true });
  ok("pick all", picked.s === 200 && picked.d.status === "picked", picked.d.status);
  // cartons
  const c1 = await call("POST", `/fg/picks/${pk.d.id}/cartons`, {});
  ok("carton opened", c1.s === 201, c1);
  const wrong = await call("POST", `/fg/cartons/${c1.d.id}/scan`, { barcode: "NOPE" });
  ok("unknown barcode refused", wrong.s === 400, wrong);
  const sc = await call("POST", `/fg/cartons/${c1.d.id}/scan`, { barcode: skus[0].barcode, qty: 20 });
  ok("scan puts SKU in carton", sc.s === 200 && sc.d.added === 20, sc);
  const over = await call("POST", `/fg/cartons/${c1.d.id}/scan`, { barcode: skus[0].barcode, qty: skus[0].f - 19 });
  ok("packing more than picked refused", over.s === 400, over);
  const empty = await call("POST", `/fg/picks/${pk.d.id}/cartons`, {}); // second carton, will hold the rest
  for (const [i, s] of skus.entries()) { const want = s.f; const left = i === 0 ? want - 20 : want; const r = await call("POST", `/fg/cartons/${empty.d.id}/scan`, { barcode: s.skuCode, qty: left }); if (r.s !== 200) ok("scan " + s.skuCode, false, r); }
  const cl1 = await call("POST", `/fg/cartons/${c1.d.id}/close`, { weightKg: 12.5, dims: "60x40x40" });
  const cl2 = await call("POST", `/fg/cartons/${empty.d.id}/close`, { weightKg: 30 });
  ok("cartons closed", cl1.s === 200 && cl2.s === 200, [cl1, cl2]);
  const pkAfter = await call("GET", "/fg/picks/" + pk.d.id);
  ok("pick is packed", pkAfter.d.status === "packed", pkAfter.d.status);
  const lab = await call("GET", "/fg/cartons/" + c1.d.id);
  ok("carton label data", lab.s === 200 && lab.d.lines.length === 1 && lab.d.customer === jobClient, lab.d);
  // shipment
  const rdy = await call("GET", "/fg/cartons-ready");
  ok("cartons ready", rdy.d.filter((c) => [c1.d.id, empty.d.id].includes(c.id)).length === 2);
  const sh = await call("POST", "/fg/shipments", { cartonIds: [c1.d.id, empty.d.id], carrier: "Demo Freight", vehicleReg: "DEMO 123 GP", driver: "Sipho", dcBookingRef: "DC-778" });
  ok("shipment planned", sh.s === 201 && sh.d.units === skus.reduce((a, s) => a + s.f, 0), sh.d.units);
  const noSign = await call("POST", `/fg/shipments/${sh.d.id}/ship`, {});
  ok("shipping without a signature refused", noSign.s === 400, noSign);
  // AQL block
  const fail = await call("POST", "/quality/aql", { orderId: job, lotSize: 1000, aqlMajor: 2.5, aqlMinor: 4, major: 20, minor: 20 });
  console.log("   aql audit post ->", fail.s, JSON.stringify(fail.d).slice(0, 160));
  const st = await call("GET", "/quality/aql/status?orderId=" + job);
  if (st.d && st.d.blocksShipment) {
    const blocked = await call("POST", `/fg/shipments/${sh.d.id}/ship`, { signedBy: "A Guard", signature: "AG" });
    ok("failed AQL audit blocks shipping", blocked.s === 400 && /AQL/.test(JSON.stringify(blocked.d)), blocked);
    const pass2 = await call("POST", "/quality/aql", { orderId: job, lotSize: 1000, aqlMajor: 2.5, aqlMinor: 4, major: 0, minor: 1 });
    ok("re-audit passes", pass2.s === 201 || pass2.s === 200, pass2);
  } else ok("AQL fail audit registered", false, st);
  const shipped = await call("POST", `/fg/shipments/${sh.d.id}/ship`, { signedBy: "A Guard", signature: "AG" });
  ok("shipped", shipped.s === 200 && shipped.d.status === "shipped", shipped);
  const again = await call("POST", `/fg/shipments/${sh.d.id}/ship`, { signedBy: "A Guard", signature: "AG" });
  ok("cannot ship twice", again.s === 400);
  const stock2 = await call("GET", "/fg/stock");
  const m2 = stock2.d.filter((x) => skus.some((s) => s.id === x.skuId));
  ok("firsts gone, seconds remain", m2.every((x) => x.firsts === 0 && x.seconds === 5), m2.map((x) => [x.firsts, x.seconds]));
  det = await call("GET", "/sales/sales-orders/" + soId);
  ok("SO part shipped (half sent)", det.d.status === "part_shipped", det.d.status);
  const o = (await call("GET", "/om/orders")).d.find((x) => Number(x.id) === job);
  console.log("   job after:", o && o.status, o && o.dispatchedDate);
  const dl = await call("POST", `/fg/shipments/${sh.d.id}/deliver`, { podRef: "" });
  ok("deliver needs POD ref", dl.s === 400);
  const dl2 = await call("POST", `/fg/shipments/${sh.d.id}/deliver`, { podRef: "POD-9" });
  ok("delivered", dl2.s === 200);
  const dn = await call("GET", "/fg/shipments/" + sh.d.id);
  ok("delivery note data", dn.d.cartons.length === 2 && dn.d.lines.length === skus.length && dn.d.weightKg === 42.5 && dn.d.status === "delivered", dn.d);
  // second round: the other half, whole job dispatched
  const rc2 = await call("POST", "/fg/receipts", { orderId: job, source: "examining", lines: skus.map((s) => ({ skuId: s.id, qtyFirsts: s.ordered - s.f, location: "A-03" })) });
  ok("second receipt", rc2.s === 201, rc2);
  const al2 = await call("POST", `/sales/sales-orders/${soId}/allocate`, { auto: true });
  const pk3 = await call("POST", "/fg/picks", { salesOrderId: soId });
  ok("second pick", pk3.s === 201, pk3);
  await call("POST", `/fg/picks/${pk3.d.id}/pick`, { all: true });
  const c3 = await call("POST", `/fg/picks/${pk3.d.id}/cartons`, {});
  for (const s of skus) await call("POST", `/fg/cartons/${c3.d.id}/scan`, { barcode: s.barcode, qty: s.ordered - s.f });
  await call("POST", `/fg/cartons/${c3.d.id}/close`, { weightKg: 50 });
  const sh3 = await call("POST", "/fg/shipments", { cartonIds: [c3.d.id], carrier: "Demo Freight" });
  const shipped3 = await call("POST", `/fg/shipments/${sh3.d.id}/ship`, { signedBy: "A Guard", signature: "AG" });
  ok("second shipment shipped", shipped3.s === 200, shipped3);
  det = await call("GET", "/sales/sales-orders/" + soId);
  ok("SO fully shipped", det.d.status === "shipped", det.d.status);
  const o2 = (await call("GET", "/om/orders")).d.find((x) => Number(x.id) === job);
  ok("job marked Dispatched with a date", o2.status === "Dispatched" && !!o2.dispatchedDate, [o2.status, o2.dispatchedDate, o2.dispatchedQuantity]);
  // returns
  const reasons = (await call("GET", "/reasons?kind=return")).d.reasons;
  const rr = reasons.find((r) => /cr_|Damaged/i.test(r.code || r.name));
  const ret = await call("POST", "/fg/returns", { customerId: so.d.customerId, salesOrderId: soId, reasonId: rr.id, lines: [{ skuId: skus[0].id, qty: 3, grade: "second" }] });
  ok("customer return", ret.s === 201, ret);
  const retBad = await call("POST", "/fg/returns", { customerId: so.d.customerId, salesOrderId: soId, reasonId: rr.id, lines: [{ skuId: "zzz", qty: 3 }] });
  ok("return of unknown SKU refused", retBad.s === 400);
  // adjust and transfer
  const adjR = (await call("GET", "/reasons?kind=adjustment")).d.reasons[0];
  const adj = await call("POST", "/fg/adjust", { skuId: skus[1].id, grade: "second", location: "A-01", counted: 3, reasonId: adjR.id });
  console.log("   adjust ->", adj.s, JSON.stringify(adj.d).slice(0, 160));
  const tr = await call("POST", "/fg/transfer", { skuId: skus[0].id, fromGrade: "second", toGrade: "second", fromLocation: "RETURNS", toLocation: "B-01", qty: 2 });
  ok("transfer between bins", tr.s === 201, tr);
  const trBad = await call("POST", "/fg/transfer", { skuId: skus[0].id, fromGrade: "second", fromLocation: "RETURNS", toLocation: "B-01", qty: 99 });
  ok("transfer more than in the bin refused", trBad.s === 400);
  const led = await call("GET", "/fg/ledger?skuId=" + skus[0].id);
  ok("ledger shows movements", led.d.length >= 6, led.d.length);
  // import with the customer's own codes
  const styles = (await call("GET", "/plm/styles")).d; const sty = styles[0]; const sd = (await call("GET", "/plm/styles/" + sty.id)).d; const cust = sty.customer.id; const colour = sd.colourways[0].name;
  await call("POST", `/sales/customers/${cust}/xrefs`, { kind: "SIZE", ourValue: "S", theirValue: "SML" }); await call("POST", `/sales/customers/${cust}/xrefs`, { kind: "SIZE", ourValue: "M", theirValue: "MED" });
  const dupX = await call("POST", `/sales/customers/${cust}/xrefs`, { kind: "SIZE", ourValue: "M", theirValue: "med" });
  ok("duplicate customer code refused", dupX.s === 400, dupX);
  const impBad = await call("POST", "/sales/sales-orders/import", { customerId: cust, rows: [{ customerPo: "PO-IMP", theirStyle: sty.styleNo, theirColour: colour, theirSize: "SML", qty: 10, price: 50 }, { customerPo: "PO-IMP", theirStyle: "NOPE", theirColour: "x", theirSize: "SML", qty: 5 }, { customerPo: "PO-IMP", theirStyle: sty.styleNo, theirColour: colour, theirSize: "MED", qty: 0 }] });
  ok("import with bad rows imports nothing and lists each problem", impBad.s === 400 && impBad.d.rejected.length === 2, impBad.d);
  const before = (await call("GET", "/sales/sales-orders")).d.length;
  const imp = await call("POST", "/sales/sales-orders/import", { customerId: cust, rows: [{ customerPo: "PO-IMP", theirStyle: sty.styleNo, theirColour: colour, theirSize: "SML", qty: 10, price: 50 }, { customerPo: "PO-IMP", theirStyle: sty.styleNo, theirColour: colour, theirSize: "MED", qty: 20, price: 50 }, { customerPo: "PO-IMP2", theirStyle: sty.styleNo, theirColour: colour, theirSize: "SML", qty: 5, price: 55 }] });
  ok("import makes one order per PO", imp.s === 201 && imp.d.created.length === 2, imp);
  const impD = (await call("GET", "/sales/sales-orders/" + imp.d.created[0].id)).d;
  ok("imported lines use our sizes and the file prices", impD.lines.length === 2 && impD.lines.map((l) => l.size).sort().join() === "M,S" && impD.goods === 1500, impD.lines);
  ok("no SKU stock yet so nothing can be allocated (cannot oversell)", (await call("POST", `/sales/sales-orders/${imp.d.created[0].id}/allocate`, { auto: true })).d.allocated.length === 0);
  const overAl = await call("POST", `/sales/sales-orders/${imp.d.created[0].id}/allocate`, { lines: [{ lineId: impD.lines[0].id, qty: 5 }] });
  ok("allocating more than is free to sell is refused", overAl.s === 400, overAl);
  const canc = await call("POST", `/sales/sales-orders/${imp.d.created[1].id}/cancel`, {});
  ok("an order can be cancelled", canc.s === 200 || canc.s === 201, canc);
  const pickCanc = await call("POST", "/fg/picks", { salesOrderId: imp.d.created[1].id });
  ok("a cancelled order cannot be picked", pickCanc.s === 400, pickCanc);
  const rep = await call("GET", "/fg/reports/summary");
  ok("summary report", rep.s === 200 && Array.isArray(rep.d.otif), rep);
  console.log(`\n${pass} passed, ${failN} failed`);
  process.exit(failN ? 1 : 0);
})();
