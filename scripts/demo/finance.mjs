// Finance: a customer invoice from a shipment that went out (paid; another shipment is left to be invoiced), older invoices so receivables show every age band, a credit note, contractor
// (CMT) operations with cut work and trims sent out and made garments coming back, supplier bills matched against what was received (matched, disputed, approved, paid)
// and contractor bills against the agreed rate (one 2% over, held with its reason). Runs after fg (it needs shipments). All names are fictional.
import { get, post, put, step, log, isoOffset } from "./lib.mjs";

const S = "finance";
const day = (n) => isoOffset(-n);

export async function seed() {
  if ((await get("/finance/invoices")).length > 0) { log(S, "finance already seeded, skipping"); return; }
  const lk = await get("/finance/lookups");
  const todo = await get("/finance/shipments-to-invoice");

  let first = null;
  await step(S, "the delivered shipment is invoiced and paid in full; the part-shipped one is left waiting to be invoiced", async () => {
    const sh = todo[0];
    if (!sh) return;
    const inv = await post("/finance/invoices/from-shipment", { shipmentId: sh.id });
    first = inv;
    await post(`/finance/invoices/${inv.id}/payments`, { amount: inv.total, date: day(0), method: "eft", reference: "EFT-4400" });
  });

  await step(S, "older invoices for every customer so receivables show every age band, some part paid", async () => {
    const plan = [[130, 30], [95, 30], [85, 45], [40, 30], [12, 60]];
    let n = 0;
    for (const c of lk.customers.slice(0, 5)) {
      for (const [k, [ago, terms]] of plan.entries()) {
        if ((n + k) % 3 === 2) continue;
        const price = 150 + ((n * 7 + k * 13) % 9) * 60;
        const inv = await post("/finance/invoices", { customerId: c.id, date: day(ago), termsDays: terms, reference: "PO-" + (8100 + n * 4 + k), lines: [{ description: "Sample charge and pattern set-up", qty: 2, unitPrice: price, vatCode: "S15" }, { description: "Freight", qty: 1, unitPrice: 420, vatCode: "Z0" }] });
        if ((n + k) % 4 === 0) await post(`/finance/invoices/${inv.id}/payments`, { amount: Math.round(inv.total * 0.4 * 100) / 100, date: day(Math.max(0, ago - 20)), method: "eft", reference: "EFT-P" + (n * 10 + k) });
      }
      n++;
    }
  });

  await step(S, "a credit note for two damaged cartons on the first invoice", async () => {
    if (!first) return;
    const inv = await get("/finance/invoices/" + first.id);
    await post(`/finance/invoices/${first.id}/credit`, { reason: "Two cartons wet on arrival at the DC", lines: [{ lineId: inv.lines[0].id, qty: 1 }] }, { allowFail: true });
  });

  // contractor operations
  const cmtV = lk.vendors.find((v) => v.kind === "CMT");
  const jobs = (await get("/om/orders")).filter((o) => /outwork|prepping|cut|material received/i.test(o.status)).slice(0, 4);
  const ops = [];
  const sizesOf = async (job) => { const u = await get(`/om/jobs/${job.id}/units`); const m = new Map(); for (const cw of u.colourways) for (const x of cw.units) m.set(x.size, (m.get(x.size) || 0) + x.ordered); return m; };
  const trimLots = (await get("/trims/stock")).flatMap((i) => i.lots || []).filter((l) => Number(l.balance ?? l.qty ?? 0) > 400);

  await step(S, "three CMT operations: one fully back and closed, one part back, one just sent out with trims", async () => {
    for (const [i, job] of jobs.slice(0, 3).entries()) {
      const sizes = await sizesOf(job);
      const op = await post("/finance/cmt/operations", { orderId: Number(job.id), vendorId: cmtV.id, operation: i === 1 ? "sew" : "full_cmt", ratePerUnit: [11.5, 8.2, 14][i], agreedQty: Math.max(...[...sizes.values()].map((x) => x), 1) * Math.min(sizes.size, 3), dueDay: isoOffset(10 + i * 7).slice(0, 10) });
      ops.push(op);
      const lines = [...sizes.entries()].slice(0, 3).map(([size, ordered]) => ({ size, qty: Math.max(1, Math.floor(ordered * 0.9)) }));
      const lot = trimLots[i];
      await post(`/finance/cmt/operations/${op.id}/issue`, { signedBy: "Thandi Mokoena", lines, items: lot ? [{ lotId: Number(lot.id), qty: 120 }] : [], note: "Cut work and trims" });
      if (i < 2) {
        const back = lines.map((l, k) => { const rej = i === 0 && k === 0 ? 3 : 0; const per = i === 0 ? l.qty - rej : Math.floor(l.qty * 0.6); return { size: l.size, perfects: per, rejects: rej, rejectReasons: rej ? { "Open seam": 2, "Stain": 1 } : {} }; });
        await post(`/finance/cmt/operations/${op.id}/return`, { signedBy: "Sipho Dlamini", lines: back, items: lot ? [{ lotId: Number(lot.id), qty: i === 0 ? 120 : 40 }] : [] });
      }
      if (i === 0) await post(`/finance/cmt/operations/${op.id}/close`, {}, { allowFail: true });
    }
  });

  await step(S, "supplier bills against what was received: two matched (one approved and paid), one 5% over the order price held as disputed, one for a service with no order", async () => {
    const pos = await get("/purchasing/pos");
    const received = pos.filter((p) => ["received", "part_received"].includes(p.status));
    for (const [i, p] of received.slice(0, 2).entries()) {
      const full = await get("/purchasing/pos/" + p.id);
      const l = full.lines.find((x) => x.qtyReceived > 0);
      if (!l) continue;
      const q = Math.max(1, Math.floor(l.qtyReceived * 0.5));
      const ok1 = await post("/finance/bills", { kind: "vendor", vendorId: p.vendorId, supplierInvoiceNo: "INV-" + (7700 + i), date: day(9 + i), termsDays: 30, lines: [{ description: l.description || "Goods", poLineId: l.id, qty: q, unitPrice: l.unitPrice }] });
      if (i === 0) { await post(`/finance/invoices/${ok1.id}/approve`, { by: "Zanele Pillay" }); await post(`/finance/invoices/${ok1.id}/payments`, { amount: ok1.total, date: day(1), method: "eft", reference: "EFT-S1" }); }
      const over = await post("/finance/bills", { kind: "vendor", vendorId: p.vendorId, supplierInvoiceNo: "INV-" + (7800 + i), date: day(6 + i), termsDays: 30, lines: [{ description: l.description || "Goods", poLineId: l.id, qty: Math.max(1, Math.floor(l.qtyReceived * 0.2)), unitPrice: Math.round(l.unitPrice * 1.05 * 10000) / 10000 }] });
      if (i === 1) await post(`/finance/invoices/${over.id}/approve`, { note: "Supplier confirmed the price increase in writing; credit to follow next month", by: "Zanele Pillay" });
    }
    if (received[0]) await post("/finance/bills", { kind: "vendor", vendorId: received[0].vendorId, supplierInvoiceNo: "INV-7901", date: day(3), termsDays: 14, lines: [{ description: "Courier to the Cape Town DC", qty: 1, unitPrice: 1850 }] });
  });

  await step(S, "overhead bills allocated to the cost categories for the last three months (rent, insurance, repairs, courier, waste removal): they matched, wait for approval, and tell the minute rate what the factory really spends", async () => {
    const v = (lk.vendors || []).find((x) => x.kind !== "CMT"); if (!v) return;
    for (const back of [1, 2, 3]) {
      const ago = back * 30 + 5; const tag = day(ago).slice(0, 7);
      const rows = [["RENT-" + tag, "Factory rent", "l3", 48500 + back * 150], ["COU-" + tag, "Courier for the month", "o5", 2150 + back * 220], ["SEC-" + tag, "Security patrols", "o12", 7800], ["TEL-" + tag, "Telephone and internet", "o14", 3350 + back * 40]];
      if (back === 1) rows.push(["INS-" + tag, "Stock and plant insurance, month", "o6", 9200]);
      if (back !== 2) rows.push(["REP-" + tag, "Repairs and servicing", "l5", 5200 + back * 700]);
      for (const [ref, description, allocKind, amount] of rows) await post("/finance/bills", { kind: "vendor", vendorId: v.id, supplierInvoiceNo: ref, date: day(ago), termsDays: 30, lines: [{ description, qty: 1, unitPrice: amount, vatCode: "S15", allocKind }] });
      await post("/finance/bills", { kind: "vendor", vendorId: v.id, supplierInvoiceNo: "WST-" + tag, date: day(ago - 3), termsDays: 30, lines: [{ description: "Skip hire and removal", qty: 1, unitPrice: 1380, vatCode: "S15", allocKind: "waste", stream: "General", usage: 1200 }] });
    }
  });
  await step(S, "contractor bills: the first operation at the agreed rate (matched, approved, part paid); the second 2% over the rate (held as disputed with its reason)", async () => {
    for (const [i, op] of ops.slice(0, 2).entries()) {
      const d = await get("/finance/cmt/operations/" + op.id);
      if (d.toInvoice <= 0) continue;
      const rate = i === 0 ? d.ratePerUnit : Math.round(d.ratePerUnit * 1.02 * 10000) / 10000;
      const b = await post("/finance/bills", { kind: "contractor", vendorId: cmtV.id, supplierInvoiceNo: "OVB-" + (310 + i), date: day(4 - i), termsDays: 30, lines: [{ description: `CMT ${d.opNo} ${d.orderNo}`, cmtOpId: op.id, qty: d.toInvoice, unitPrice: rate }] });
      if (i === 0) { await post(`/finance/invoices/${b.id}/approve`, { by: "Zanele Pillay" }); await post(`/finance/invoices/${b.id}/payments`, { amount: Math.round(b.total / 2 * 100) / 100, date: day(0), method: "eft", reference: "EFT-OVB" }); }
    }
  });

  await step(S, "exchange rates (USD, EUR, GBP), a dollar invoice issued and a euro invoice left as a draft to check", async () => {
    if ((await get("/finance/fx")).rates.length) { log(S, "rates already set, skipping"); return; }
    for (const [c, r] of [["USD", 18.4], ["EUR", 20.1], ["GBP", 23.5]]) await put("/finance/fx/" + c, { rate: r });
    const lk = await get("/finance/lookups");
    const cust = lk.customers[Math.min(1, lk.customers.length - 1)];
    await post("/finance/invoices", { customerId: cust.id, currency: "USD", status: "issued", reference: "EXPORT-SAMPLES", lines: [{ description: "Pre-production samples, air freight included", qty: 6, unitPrice: 42.5, vatCode: "Z0" }] });
    await post("/finance/invoices", { customerId: cust.id, currency: "EUR", status: "draft", reference: "EXPORT-TRIAL", lines: [{ description: "Trial run set-up fee", qty: 1, unitPrice: 380, vatCode: "Z0" }] });
  });
}
