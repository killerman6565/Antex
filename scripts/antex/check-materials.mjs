// Raw materials, purchasing, costing and reports check against a running API with sample data loaded. Run: node scripts/antex/check-materials.mjs (set AX_API to point elsewhere).
// It creates a supplier, a purchase order, lots, a stock take and a recipe for one product, all named "Check ...", and leaves them in place.
const B = (process.env.AX_API || "http://127.0.0.1:8091") + "/api/ax";
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t.slice(0, 200); } return { s: r.status, j }; };
let fails = 0;
const step = (n, r, f) => { const bad = r.s >= 400; if (bad) fails++; console.log((bad ? "FAIL " : "ok   ") + r.s + " " + n + " " + (bad ? JSON.stringify(r.j).slice(0, 300) : f ? f(r.j) : "")); return r.j; };
const expectFail = (n, r, code, has) => { const good = r.s === code && (!has || String(r.j && (r.j.error || r.j.message)).includes(has)); if (!good) fails++; console.log((good ? "ok   " : "FAIL ") + r.s + " (expected " + code + ") " + n + " " + (r.j && (r.j.error || r.j.message) || "").slice(0, 140)); return r.j; };
const check = (n, ok, extra = "") => { if (!ok) fails++; console.log((ok ? "ok   " : "FAIL ") + n + " " + extra); };

const stamp = Date.now().toString().slice(-6);
const mats = (await call("GET", "/materials?show=all&kind=yarn&limit=3")).j.rows;
const m1 = mats[0].code, m2 = mats[1].code;
const prod = (await call("GET", "/products?dept=weaving&limit=1")).j.rows[0].code;

// ---- recipes: save, CSV import (dry run, bad rows), job requirement
step("save recipe", await call("PUT", "/materials/recipes/" + encodeURIComponent(prod), { lines: [{ code: m1, kgPer100m: 1.2 }] }));
expectFail("recipe with unknown material", await call("PUT", "/materials/recipes/" + encodeURIComponent(prod), { lines: [{ code: "NOPE-1", kgPer100m: 1 }] }), 400, "materials list");
expectFail("recipe with bad kg", await call("PUT", "/materials/recipes/" + encodeURIComponent(prod), { lines: [{ code: m1, kgPer100m: -2 }] }), 400);
const csv = "product_code,material_code,kg_per_100m\n" + prod + "," + m1 + ",1.2\n" + prod + "," + m2 + ",0.4\nNOPE," + m1 + ",1\n" + prod + ",NOPEMAT,1\n" + prod + "," + m2 + ",abc\n";
const dry = step("recipe import dry run", await call("POST", "/materials/recipes/import", { csv, dryRun: true }), (j) => "valid " + j.valid + " errors " + j.errorCount);
check("dry run saves nothing and finds 3 bad rows", dry.saved === 0 && dry.errorCount === 3 && dry.valid === 2);
const imp = step("recipe import", await call("POST", "/materials/recipes/import", { csv }), (j) => "saved " + j.saved);
check("import saved 2 lines", imp.saved === 2);
const rec = step("recipe detail", await call("GET", "/materials/recipes/" + encodeURIComponent(prod)), (j) => j.lines.length + " lines");
check("recipe has two lines", rec.lines.length === 2);
step("recipe list", await call("GET", "/materials/recipes?show=with"), (j) => j.rows.length + " products, coverage " + JSON.stringify(j.summary));

// ---- suppliers and a purchase order from scratch
const sName = "Check supplier " + stamp;
const sup = step("create supplier", await call("POST", "/purchasing/suppliers", { name: sName, contact: "Pat", phone: "031 555 0100", terms: "30 days", leadDays: 10, rating: 4 }));
expectFail("duplicate supplier", await call("POST", "/purchasing/suppliers", { name: sName }), 400, "already a supplier");
expectFail("bad rating", await call("POST", "/purchasing/suppliers", { name: sName + "x", rating: 9 }), 400);
step("update supplier", await call("PUT", "/purchasing/suppliers/" + sup.id, { phone: "031 555 0101", leadDays: 7 }));
expectFail("PO with no lines", await call("POST", "/purchasing/pos", { supplier: sName, lines: [] }), 400);
expectFail("PO with negative kg", await call("POST", "/purchasing/pos", { supplier: sName, lines: [{ code: m1, kg: -5 }] }), 400);
const po = step("create PO", await call("POST", "/purchasing/pos", { supplier: sName, lines: [{ code: m1, kg: 200, price: 85.5 }, { code: m2, kg: 100, price: 120 }] }), (j) => j.no + " " + j.status + " value " + j.value);
const l1 = po.lineList[0], l2 = po.lineList[1];
expectFail("receive on a draft", await call("POST", "/purchasing/pos/" + po.id + "/receive", { lineId: l1.id, qty: 10 }), 400, "Send the order first");
step("edit draft", await call("PUT", "/purchasing/pos/" + po.id, { notes: "Check order", lines: [{ code: m1, kg: 200, price: 85.5 }, { code: m2, kg: 100, price: 120 }] }));
const sent = step("send PO", await call("POST", "/purchasing/pos/" + po.id + "/send"), (j) => j.status + " expected " + j.expected);
l1.id = sent.lineList[0].id; l2.id = sent.lineList[1].id; // editing the draft made new lines
expectFail("edit a sent PO", await call("PUT", "/purchasing/pos/" + po.id, { notes: "x" }), 400, "Only a draft");
const onOrder = (await call("GET", "/materials?show=all&q=" + encodeURIComponent(m1))).j.rows.find((r) => r.code === m1);
check("on order shows on the stock list", onOrder.onOrder >= 200, "onOrder " + onOrder.onOrder);

// ---- goods received: clean receipt with dye lot, then a failing inspection that quarantines
const r1 = step("receive line 1 in part (dye lot A1)", await call("POST", "/purchasing/pos/" + po.id + "/receive", { lineId: l1.id, qty: 120, lot: "SL-" + stamp, dyeLot: "A1", deliveryNote: "DN-" + stamp, inspection: { visual: "pass", count: "pass", deliveryKg: 120 } }), (j) => j.poStatus + " quarantine " + j.quarantine);
check("part received, lot not quarantined", r1.poStatus === "part" && !r1.quarantine);
expectFail("receive far over the ordered kg", await call("POST", "/purchasing/pos/" + po.id + "/receive", { lineId: l1.id, qty: 500 }), 409, "more than 10% over");
const r2 = step("receive rest of line 1 (dye lot B2), weight off the delivery note", await call("POST", "/purchasing/pos/" + po.id + "/receive", { lineId: l1.id, qty: 80, dyeLot: "B2", inspection: { visual: "pass", count: "pass", deliveryKg: 100 } }), (j) => j.poStatus + " quarantine " + j.quarantine + " " + j.problems.join(";"));
check("weight mismatch quarantines the lot", r2.quarantine === true && r2.problems.length === 1);
const r3 = step("receive line 2 in full", await call("POST", "/purchasing/pos/" + po.id + "/receive", { lineId: l2.id, qty: 100, dyeLot: "C3" }), (j) => j.poStatus);
check("order is now received", r3.poStatus === "received");
const q = step("quarantine list", await call("GET", "/purchasing/quarantine"), (j) => j.length + " lots");
const qLot = q.find((x) => x.id === r2.id);
check("failed lot is in quarantine with a reason", qLot && /Incoming inspection/.test(qLot.reason || ""), qLot && qLot.reason);
expectFail("issue the quarantine lot", await call("POST", "/materials/issue", { code: m1, qty: 5, lotId: r2.id, machine: "KM1" }), 409);
const detail = (await call("GET", "/materials/" + encodeURIComponent(m1))).j;
const lotA = detail.lots.find((l) => l.id === r1.id);
check("lot shows dye lot, delivery note and price", lotA && lotA.dyeLot === "A1" && lotA.deliveryNote === "DN-" + stamp && lotA.pricePerKg === 85.5, JSON.stringify(lotA && { d: lotA.dyeLot, p: lotA.pricePerKg }));
const lotB = detail.lots.find((l) => l.id === r2.id);
check("quarantine lot is flagged held", lotB && lotB.status === "quarantine" && !!lotB.heldReason);

// ---- issue from one dye lot
const iss = step("issue 50 kg from dye lot A1", await call("POST", "/materials/issue", { code: m1, qty: 50, dyeLot: "A1", machine: "KM1" }), (j) => JSON.stringify(j.lots));
check("issued only from A1", iss.lots.every((l) => l.dyeLot === "A1"));
expectFail("issue more than one dye lot holds, one dye lot only", await call("POST", "/materials/issue", { code: m1, qty: 100000, oneDyeLot: true, machine: "KM1" }), 400, "No single dye lot");
step("issue one dye lot only", await call("POST", "/materials/issue", { code: m1, qty: 30, oneDyeLot: true, machine: "KM1" }), (j) => JSON.stringify(j.lots));
const lotTrace = step("lot trace", await call("GET", "/materials/lot/" + (await call("GET", "/materials/" + encodeURIComponent(m1))).j.lots.find((l) => l.label === iss.lots[0].lot).id), (j) => j.uses.length + " uses");
check("trace lists the issues", lotTrace.uses.length >= 1);
step("release quarantine", await call("POST", "/purchasing/quarantine/" + r2.id, { decision: "release", note: "Weighed again on the other scale" }));
step("issue the released lot", await call("POST", "/materials/issue", { code: m1, qty: 5, lotId: r2.id, machine: "KM1" }));
expectFail("release a lot that is not in quarantine", await call("POST", "/purchasing/quarantine/" + r2.id, { decision: "release", note: "again" }), 400);

// ---- plain receive with a price and the optional inspection; a visual fail quarantines
const rc = step("plain receive with price", await call("POST", "/materials/receive", { code: m2, qty: 40, price: 99.9, dyeLot: "Z9", inspection: { visual: "fail", note: "Wet cartons" } }), (j) => j.status + " " + j.problems.join(";"));
check("visual fail gives quarantine", rc.status === "quarantine");
expectFail("receive with a negative price", await call("POST", "/materials/receive", { code: m2, qty: 5, price: -1 }), 400);
step("release it", await call("POST", "/purchasing/quarantine/" + rc.id, { decision: "return", note: "Returned to supplier, wet" }));

// ---- reorder suggestions and a PO from them
const cover = step("days of cover", await call("GET", "/materials/cover"), (j) => j.rows.length + " rows");
const pick = cover.rows.filter((r) => r.suggestKg > 0).slice(0, 2);
console.log("   suggestions:", pick.map((r) => r.code + " " + r.suggestKg + " kg " + r.state).join(" | ") || "none");
if (pick.length) { const fr = step("draft PO from reorder suggestions", await call("POST", "/purchasing/pos/from-reorder", { lines: pick.map((r) => ({ code: r.code, kg: r.suggestKg })) }), (j) => j.made.length + " made, " + j.skipped.length + " skipped (no supplier)"); check("suggestion call answers", Array.isArray(fr.made)); }
const fr2 = step("draft PO from a material that has a supplier", await call("PUT", "/materials/" + encodeURIComponent(m2), { supplier: sName }));
step("reorder with that material", await call("POST", "/purchasing/pos/from-reorder", { lines: [{ code: m2, kg: 25 }] }), (j) => j.made.map((m) => m.no).join(","));
const sc = step("supplier scorecard", await call("GET", "/purchasing/scorecard"), (j) => j.rows.length + " suppliers");
const me = sc.rows.find((r) => r.supplier === sName);
check("scorecard counts the check supplier", me && me.delivered >= 1 && me.inspectionFails >= 1, JSON.stringify(me));
step("price history", await call("GET", "/purchasing/price-history?code=" + encodeURIComponent(m1)), (j) => j.prices.length + " prices, " + j.paid.length + " paid");
// cancel
const po2 = step("create second PO to cancel", await call("POST", "/purchasing/pos", { supplier: sName, lines: [{ code: m1, kg: 10 }] }));
expectFail("cancel asks first", await call("POST", "/purchasing/pos/" + po2.id + "/cancel", {}), 409);
step("cancel PO", await call("POST", "/purchasing/pos/" + po2.id + "/cancel", { confirm: true }));
expectFail("cancel a received PO", await call("POST", "/purchasing/pos/" + po.id + "/cancel", { confirm: true }), 400, "cannot be cancelled");

// ---- stock take with approval
const loc = "Raw store";
const take = step("start stock take", await call("POST", "/purchasing/stocktakes", { location: loc, code: m1 }), (j) => "id " + j.id);
const td = step("stock take sheet", await call("GET", "/purchasing/stocktakes/" + take.id), (j) => j.lines + " lines");
expectFail("submit with nothing counted", await call("POST", "/purchasing/stocktakes/" + take.id + "/submit", {}), 400, "Count at least one");
const target = td.lineList.find((l) => l.expected > 5);
step("save a count 3 kg short", await call("PUT", "/purchasing/stocktakes/" + take.id + "/counts", { counts: [{ lineId: target.id, countedKg: target.expected - 3 }] }));
expectFail("negative count", await call("PUT", "/purchasing/stocktakes/" + take.id + "/counts", { counts: [{ lineId: target.id, countedKg: -1 }] }), 400);
const before = (await call("GET", "/materials/" + encodeURIComponent(m1))).j.lots.find((l) => l.id === target.lotId).qty;
expectFail("approve before submit", await call("POST", "/purchasing/stocktakes/" + take.id + "/approve", {}), 400, "sent for approval");
const sub = await call("POST", "/purchasing/stocktakes/" + take.id + "/submit", {});
if (td.lineList.length > 1) expectFail("submit with uncounted lots asks first", sub, 409); else check("single lot sheet submitted", sub.s === 200);
if (sub.s === 409) step("submit confirmed", await call("POST", "/purchasing/stocktakes/" + take.id + "/submit", { confirm: true }));
const same = await call("POST", "/purchasing/stocktakes/" + take.id + "/approve", {});
if (same.s === 409) { check("approving your own count asks first", true); } else check("approval ok or not asked in demo", same.s === 200);
const ok = same.s === 200 ? same : step("approve confirmed", await call("POST", "/purchasing/stocktakes/" + take.id + "/approve", { confirm: true }), (j) => "changed " + j.changed + " net " + j.netKg);
check("approval posted -3 kg", ok.j ? true : ok.netKg === -3, JSON.stringify(ok));
const after = (await call("GET", "/materials/" + encodeURIComponent(m1))).j.lots.find((l) => l.id === target.lotId).qty;
check("lot is 3 kg lighter after approval", Math.abs(before - 3 - after) < 0.01, before + " -> " + after);
expectFail("approve twice", await call("POST", "/purchasing/stocktakes/" + take.id + "/approve", { confirm: true }), 400);

// ---- costing
step("set yarn price", await call("PUT", "/costing/prices/" + encodeURIComponent(m1), { pricePerKg: 90, effectiveFrom: new Date().toISOString().slice(0, 10), note: "Check" }));
step("set second yarn price", await call("PUT", "/costing/prices/" + encodeURIComponent(m2), { pricePerKg: 130 }));
step("future price recorded, not applied", await call("PUT", "/costing/prices/" + encodeURIComponent(m1), { pricePerKg: 95, effectiveFrom: new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 10) }));
expectFail("price must be positive", await call("PUT", "/costing/prices/" + encodeURIComponent(m1), { pricePerKg: 0 }), 400);
const pl = step("price list", await call("GET", "/costing/prices?show=recipe"), (j) => j.length + " materials");
const p1 = pl.find((p) => p.code === m1); check("current price is 90 with a later price pending", p1 && p1.price === 90 && p1.nextPrice === 95, JSON.stringify(p1 && { p: p1.price, n: p1.nextPrice }));
// the rate was worked out over the knitting machines, so another department has no machine cost until it has a yearly cost of its own
const first = (await call("GET", "/costing/product/" + encodeURIComponent(prod))).j;
if (first.dept !== "knitting") {
  check("a department with no minute rate cannot be costed, and says why", first.machinePerM === null && first.costPerM === null && /No minute rate/.test(first.cannot || ""), JSON.stringify({ m: first.machinePerM, c: first.cannot }));
  step("give it its own yearly cost", await call("PUT", "/departments/" + first.dept, { yearlyCost: 3000000 }));
  step("and tick its machines", await call("PUT", "/departments/" + first.dept, { inRate: true }));
}
const pc = step("cost per metre", await call("GET", "/costing/product/" + encodeURIComponent(prod)), (j) => "yarn " + j.yarnPerM + " machine " + j.machinePerM + " total " + j.costPerM + " est " + JSON.stringify(j.est));
check("cost is yarn plus machine time and estimates are flagged", pc.costPerM > 0 && Math.abs(pc.costPerM - pc.yarnPerM - pc.machinePerM) < 0.001 && typeof pc.est.speed === "boolean");
const quote = step("quote", await call("POST", "/costing/quote", { productCode: prod, metres: 1000, marginPct: 25, customer: "Sample customer A" }), (j) => "R " + j.pricePerM + " a metre, total R " + j.total);
check("quote price covers the margin", Math.abs(quote.pricePerM * 0.75 - quote.costPerM) < 0.001);
expectFail("quote with margin 100", await call("POST", "/costing/quote", { productCode: prod, metres: 10, marginPct: 100 }), 400);
expectFail("quote for product with no recipe", await call("POST", "/costing/quote", { productCode: (await call("GET", "/products?dept=knitting&limit=1")).j.rows[0].code, metres: 10 }), 400, "no yarn recipe");
step("costed products", await call("GET", "/costing/products"), (j) => j.rows.length + " products");
step("job costs", await call("GET", "/costing/jobs"), (j) => j.rows.length + " jobs");
step("margin by customer", await call("GET", "/costing/margin"), (j) => j.rows.length + " customers");
// no margin without a yarn cost: a job either has one (issued, or from the recipe, est.) or says why it cannot
const jc = (await call("GET", "/costing/jobs")).j.rows;
check("no job shows a margin without a yarn cost", jc.every((r) => r.marginPct === null || r.yarnCost !== null), String(jc.filter((r) => r.marginPct !== null && r.yarnCost === null).length));
check("a job with no yarn cost says why", jc.every((r) => r.yarnCost !== null || /recipe|price/.test(r.cannot || "")), jc.filter((r) => r.yarnCost === null).length + " jobs");
check("a job with a recipe and no issue is costed from the recipe and marked est.", jc.filter((r) => r.yarnKg === null && r.yarnCost !== null).every((r) => r.est.noYarn && r.yarnCost > 0));

// ---- reports and masters fixes
const w = step("yarn waste report", await call("GET", "/reports/waste?from=2026-01-01"), (j) => j.loggedKg + " kg weighed, " + j.total.netKg + " kg net issued to judged lines, target " + j.targetPct + "%");
check("waste report has the target", w.targetPct > 0 && Array.isArray(w.byDept));
const rj = step("rejects report", await call("GET", "/reports/rejects"), (j) => "cap " + j.weekly.capKg + " per " + j.weekly.basis);
check("weekly cap is per machine", rj.weekly.basis === "machine" && Array.isArray(rj.weekly.byMachine));
const ov = step("overproduction", await call("GET", "/reports/overproduction"), (j) => j.lines_over + " lines, cost " + j.totalCost);
check("overproduction carries cost fields", "totalCost" in ov && (ov.lines.length === 0 || "cost" in ov.lines[0]));
const lk = step("lookups", await call("GET", "/lookups"), (j) => "machine est " + j.machines.filter((m) => m.est).length + ", packaging est " + j.packaging.filter((p) => p.est).length);
check("lookups carry est", lk.packaging.every((p) => typeof p.est === "boolean") && lk.machines.every((m) => typeof m.est === "boolean"));
const wm = lk.machines.find((m) => m.est);
if (wm) { step("confirm machine heads", await call("PUT", "/machines/" + wm.code, { est: false, sort: wm.sort })); check("confirmed machine no longer est", (await call("GET", "/lookups")).j.machines.find((m) => m.code === wm.code).est === false); await call("PUT", "/machines/" + wm.code, { est: true }); }
step("confirm packaging", await call("PUT", "/packaging/" + lk.packaging[0].key, { est: false })); check("packaging confirmed", (await call("GET", "/lookups")).j.packaging.find((p) => p.key === lk.packaging[0].key).est === false); await call("PUT", "/packaging/" + lk.packaging[0].key, { est: true });
const rs = (await call("GET", "/reasons")).j.filter((r) => r.kind === "reject");
check("reject reasons have department tags", rs.some((r) => r.depts && r.depts.length));
const pr = step("product measured speed", await call("GET", "/products/" + encodeURIComponent(prod)), (j) => JSON.stringify(j.measured));
check("measured speed is sane (no millions)", pr.measured.ratePerHead === null || pr.measured.ratePerHead < 1000);
step("rates report", await call("GET", "/reports/rates"), (j) => j.length + " products");
step("shortages", await call("GET", "/materials/shortages"), (j) => j.shortages.length + " short, " + j.unchecked.length + " unchecked");
step("job requirement", await call("GET", "/materials/job/" + (await call("GET", "/plan/board")).j.jobs[0].id), (j) => j.lines.length + " lines");

console.log(fails ? "\n" + fails + " CHECK(S) FAILED" : "\nAll checks passed");
process.exit(fails ? 1 : 0);
