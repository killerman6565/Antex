// Bill allocation: a utility bill creates the meter reading, a waste bill creates a waste entry, voiding removes both. Run against a seeded API (API=http://localhost:8091).
const API = process.env.API || "http://localhost:8091";
let bad = 0; const ok = (c, m) => { console.log((c ? "ok   " : "FAIL ") + m); if (!c) bad++; };
const call = async (m, p, b) => { const r = await fetch(API + "/api" + p, { method: m, headers: { "content-type": "application/json" }, body: b ? JSON.stringify(b) : undefined }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j }; };
const lk = (await call("GET", "/finance/lookups")).j; const v = lk.vendors.find((x) => x.kind !== "CMT");
const meters = (await call("GET", "/utilities/meters")).j; const m = meters.find((x) => x.utility === "electricity" && x.main);
const day = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
const ref = "ALLOC-" + Date.now();
const before = (await call("GET", "/utilities/readings?meterId=" + m.id)).j.length;
let r = await call("POST", "/finance/bills", { kind: "vendor", vendorId: v.id, supplierInvoiceNo: ref, lines: [{ description: "Electricity", qty: 1, unitPrice: 12000, vatCode: "S15", allocKind: "utility", meterId: m.id, usage: 6000, periodStart: day(1200), periodEnd: day(1170) }] });
ok(r.s === 201 && r.j.status === "matched", "utility bill is matched with no order (" + r.s + " " + (r.j && r.j.status) + ")");
const id = r.j.id; ok(r.j.lines[0].allocKind === "utility" && r.j.lines[0].usage === 6000, "line carries its allocation");
const after = (await call("GET", "/utilities/readings?meterId=" + m.id)).j; ok(after.length === before + 1 && after[0].cost === 12000 || after.some((x) => x.cost === 12000 && x.usage === 6000), "a meter reading with usage and cost was created");
r = await call("POST", "/finance/bills", { kind: "vendor", vendorId: v.id, supplierInvoiceNo: ref + "b", lines: [{ description: "x", qty: 1, unitPrice: 5, allocKind: "utility", meterId: m.id, usage: 10, periodStart: day(1190), periodEnd: day(1175) }] });
ok(r.s === 400 && /overlaps/.test(r.j.error || r.j.message || ""), "an overlapping period is refused (" + r.s + ")");
r = await call("POST", "/finance/bills", { kind: "vendor", vendorId: v.id, supplierInvoiceNo: ref + "c", lines: [{ description: "x", qty: 1, unitPrice: 5, allocKind: "utility" }] });
ok(r.s === 400, "a utility line with no meter is refused");
r = await call("POST", "/finance/bills", { kind: "vendor", vendorId: v.id, supplierInvoiceNo: ref + "d", lines: [{ description: "x", qty: 1, unitPrice: 5, allocKind: "nonsense" }] });
ok(r.s === 400, "an unknown allocation is refused");
r = await call("POST", "/finance/bills", { kind: "vendor", vendorId: v.id, supplierInvoiceNo: ref + "w", lines: [{ description: "Skips", qty: 1, unitPrice: 900, allocKind: "waste", stream: "General", usage: 800 }] });
ok(r.s === 201 && r.j.status === "matched", "waste bill is matched"); const wid = r.j.id;
const w = (await call("GET", "/utilities/waste?months=3")).j; ok(JSON.stringify(w).includes("From bill"), "a waste entry was created");
r = await call("POST", "/finance/bills", { kind: "vendor", vendorId: v.id, supplierInvoiceNo: ref + "r", lines: [{ description: "Rent", qty: 1, unitPrice: 40000, allocKind: "l3" }] });
ok(r.s === 201 && r.j.status === "matched", "an overhead bill is matched");
const a = (await call("GET", "/finance/allocations?months=24")).j; ok(a.kinds.find((k) => k.kind === "l3").total >= 40000 && a.kinds.find((k) => k.kind === "utility").total >= 12000, "spend by allocation adds up");
for (const i of [id, wid]) { r = await call("POST", "/finance/invoices/" + i + "/void", { reason: "test" }); ok(r.s === 200, "void " + i); }
const gone = (await call("GET", "/utilities/readings?meterId=" + m.id)).j.length; ok(gone === before, "voiding removed the meter reading");
console.log(bad ? bad + " FAILED" : "all passed"); process.exit(bad ? 1 : 0);
