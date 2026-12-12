// R13: quality loop, receiving, supplier quality.  API=http://localhost:8091 node scripts/checks/r13-quality-loop.mjs  (after the qualityloop seed)
const API = (process.env.API || "http://localhost:8080").replace(/\/$/, "") + "/api";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const j = async (p, o) => { const r = await fetch(API + p, o); return { s: r.status, b: await r.json().catch(() => null) }; };
const send = (m, body) => ({ method: m, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const vendors = (await j("/purchasing/vendors")).b; const v = vendors[0]; const jobs = (await j("/om/orders?scope=open")).b;
// receiving
const pass1 = await j("/quality/receiving", send("POST", { kind: "trim", vendorId: v.id, dnQty: 100, countedQty: 100, sampleSize: 20, defects: 0, receivedBy: "Tester", orderId: Number(jobs[0].id) })); ok(pass1.s === 201 && pass1.b.result === "pass" && pass1.b.countMatches === true, "a clean delivery passes and the count matches");
const ncs0 = (await j("/om/quality/actions")).b.length;
const bad = await j("/quality/receiving", send("POST", { kind: "trim", vendorId: v.id, dnQty: 100, countedQty: 90, sampleSize: 20, defects: 6, defectNote: "Stiff zips", receivedBy: "Tester" })); ok(bad.s === 201 && bad.b.result === "fail" && bad.b.countMatches === false && bad.b.ncId, "a delivery with too many defects fails, the count is flagged and a non-conformance opens");
const ncs1 = (await j("/om/quality/actions")).b; ok(ncs1.length === ncs0 + 1 && ncs1.some((n) => n.source === "Receiving inspection" && /Stiff zips/.test(n.problem)), "the supplier non-conformance is in the register");
ok((await j("/calls?role=buyer")).b.calls.some((c) => c.type === "receiving_failed"), "the buyer has a call for the failed delivery");
ok((await j("/quality/receiving", send("POST", { kind: "trim", vendorId: v.id, sampleSize: 5, defects: 9 }))).s === 400, "more defects than the sample is refused");
const sum = (await j("/quality/receiving/summary")).b; const me = sum.byReceiver.find((r) => r.who === "Tester"); ok(me && me.deliveries >= 2 && me.failed >= 1 && me.accuracyPct === 50, "receiving is measured by receiver (accuracy " + (me && me.accuracyPct) + "%, " + (me && me.failed) + " failed)");
ok(sum.bySupplier.some((s) => s.who === v.name && s.minutesToBook !== null), "and by supplier, with the time to book in");
// NC closing needs owner and verification
const nc = ncs1.find((n) => n.source === "Receiving inspection" && /Stiff zips/.test(n.problem));
const close = (body) => j("/om/quality/actions/" + nc.id, send("PUT", { ...nc, status: "closed", solution: "Replaced by the supplier", result: "Re-checked: clean", ...body }));
ok((await close({ owner: "", verifiedBy: "" })).s === 400, "a system-raised non-conformance cannot close with no owner or check");
ok((await close({ owner: "Buyer", verifiedBy: "" })).s === 400, "nor with no one having checked it");
ok((await close({ owner: "Buyer", verifiedBy: "Quality manager" })).s === 200, "it closes once an owner and a checker are named");
// AQL fail opens an NC
const order = jobs[1]; const before = (await j("/om/quality/actions")).b.length;
const aq = await j("/quality/aql", send("POST", { orderId: Number(order.id), lotSize: 1000, critical: 1, major: 9, minor: 9 })); ok(aq.s === 201 && aq.b.blocksShipment, "a failing audit blocks shipment");
const after = (await j("/om/quality/actions")).b; ok(after.length === before + 1 && after.some((n) => n.source === "AQL audit"), "and opens a non-conformance by itself");
// customer return
const cust = (await j("/sales/customers")).b[0]; const skus = (await j("/fg/skus")).b || []; const rr = (await j("/reasons?kind=return")).b.reasons.find((r) => /^CR_/.test(r.code));
if (skus.length && rr) { const ret = await j("/fg/returns", send("POST", { customerId: cust.id, reasonId: rr.id, lines: [{ skuId: skus[0].id, qty: 1, grade: "second" }] })); ok(ret.s === 201 && (await j("/om/quality/actions")).b.some((n) => n.source === "Customer return"), "a customer return opens a non-conformance"); }
// fabric rolls
const roll = await j("/quality/roll-inspections", send("POST", { vendorId: v.id, rollId: "T1", points: 40, lengthM: 50, widthCm: 150 })); ok(roll.s === 201 && roll.b.grade === "Reject", "a roll over 28 points per 100 sq yd is a reject (" + roll.b.pointsPer100SqYd + ")");
// suppliers and scorecard
const sq = (await j("/quality/suppliers")).b; const mine = sq.find((s) => s.vendorId === v.id); ok(mine && mine.qualityScore !== null && mine.deliveriesChecked >= 2 && mine.rollsInspected >= 1, "supplier quality has a score (" + (mine && mine.qualityScore) + ")");
const sc = (await j("/purchasing/scorecard")).b; const row = sc.find((s) => s.vendorId === v.id); ok(row && row.quality && row.score !== null, "the Purchasing scorecard shows the quality and an overall score (" + (row && row.score) + ")");
// visits
const imp0 = (await j("/improve/register")).b.total; const vis = await j("/quality/visits", send("POST", { vendorId: v.id, kind: "contractor", score: 3, notes: "Check visit", action: "Check action from visit", owner: "QA" })); ok(vis.s === 201 && vis.b.improvementId, "a visit with an action creates a register item");
ok((await j("/improve/register")).b.total === imp0 + 1, "the register grew by one");
// inline and loop
const inl = (await j("/quality/inline")).b; ok(Array.isArray(inl.lines) && inl.amberPct < inl.redPct, "in-line lights answer (" + inl.lines.length + " lines)");
const lp = (await j("/quality/loop")).b; ok(lp.bySource.some((r) => r.source === "AQL audit") && typeof lp.closedWithoutVerification === "number", "the loop shows where problems come from");
// point of use
const o = jobs.find((x) => x.styleId) || jobs[0]; const bo = (await j("/plm/bulletin/by-order/" + o.id)).b; ok("specPoints" in bo && "imagePath" in bo, "the line tablet gets the style's measurement points and photo");
console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
