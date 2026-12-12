// Finished goods: SKUs for the jobs that are far enough along, sales orders from them, goods receipts from the line, allocations, picks, cartons packed by scan,
// shipments (one fully delivered, one part delivered, one planned and blocked by a failed AQL audit, one packed and waiting), a customer return and a customer's
// own style, colour and size codes. Runs after quality (so a failed audit exists to block a shipment). All names are fictional.
import { get, post, put, step, log } from "./lib.mjs";

const S = "fg";

export async function seed() {
  if ((await get("/fg/skus")).length > 0) { log(S, "finished goods already seeded, skipping"); return; }
  const orders = (await get("/om/orders")).filter((o) => o.status !== "Cancelled");
  const byStatus = (re) => orders.filter((o) => re.test(o.status));
  const audits = (await get("/quality/aql")).audits || (await get("/quality/aql"));
  const failedJobs = (Array.isArray(audits) ? audits : []).filter((a) => a.result === "fail" && a.orderId).map((a) => Number(a.orderId));
  const used = new Set();
  const take = (list, n = 1) => { const out = []; for (const o of list) { if (used.has(o.id) || out.length >= n) continue; used.add(o.id); out.push(o); } return out; };

  // a job whose sized units are known (the sizes matrix)
  const sized = async (o) => { const r = await post("/fg/skus/generate", { orderId: Number(o.id) }, { allowFail: true }); return r.ok ? r.data.rows : null; };
  // a demo cost: 62% of the selling price, so stock has a value
  const sku = async (o) => { const rows = (await sized(o)) || []; for (const r of rows) if (r.sellingPrice !== null && r.costPrice === null) await put(`/fg/skus/${r.id}`, { costPrice: Math.round(r.sellingPrice * 0.62 * 100) / 100 }); return rows; };
  const suggest = async (o) => (await get(`/fg/receipts/suggest?orderId=${o.id}`)).rows;

  async function receive(o, fraction, location, source = "examining") {
    const rows = await suggest(o);
    const lines = rows.filter((r) => r.ordered > 0).map((r, i) => {
      const f = Math.floor(r.ordered * fraction); const sec = Math.max(0, Math.floor(f * 0.03)); const rej = Math.max(0, Math.floor(f * 0.02));
      return { skuId: r.skuId, qtyFirsts: f, qtySeconds: sec, qtyRejects: rej, rejectReasons: rej ? { Stain: rej } : {}, location: `${location}-0${(i % 3) + 1}` };
    }).filter((l) => l.qtyFirsts + l.qtySeconds + l.qtyRejects > 0);
    return post("/fg/receipts", { orderId: Number(o.id), source, lines });
  }
  async function pickAndPack(so, { close = true, cartons = 2 } = {}) {
    const pk = await post("/fg/picks", { salesOrderId: so.id });
    await post(`/fg/picks/${pk.id}/pick`, { all: true });
    const full = await get(`/fg/picks/${pk.id}`);
    const skus = full.lines.filter((l) => l.qtyPicked > 0);
    const made = [];
    for (let c = 0; c < cartons; c++) made.push(await post(`/fg/picks/${pk.id}/cartons`, {}));
    // spread each SKU's units over the cartons
    for (const l of skus) {
      let left = l.qtyPicked;
      for (let c = 0; c < made.length && left > 0; c++) {
        const part = c === made.length - 1 ? left : Math.ceil(left / (made.length - c));
        if (part > 0) await post(`/fg/cartons/${made[c].id}/scan`, { barcode: l.barcode, qty: part });
        left -= part;
      }
    }
    if (close) for (const [i, c] of made.entries()) await post(`/fg/cartons/${c.id}/close`, { weightKg: 14 + i * 3, dims: "60x40x40" });
    return { pickId: pk.id, cartons: made };
  }
  async function soFromJob(o, po) { return post("/sales/sales-orders/from-job", { orderId: Number(o.id), customerPo: po }); }

  // the customer's own codes (xrefs): the first customer, so the order import has something to map
  await step(S, "a customer's own style, colour and size codes", async () => {
    const c = (await get("/sales/customers"))[0];
    if (!c) return;
    const sizes = [["S", "SML"], ["M", "MED"], ["L", "LRG"], ["XL", "XLG"]];
    for (const [ours, theirs] of sizes) await post(`/sales/customers/${c.id}/xrefs`, { kind: "SIZE", ourValue: ours, theirValue: theirs });
  });

  // A: delivered in full
  const a = take(byStatus(/ready to go|production complete|packing/i), 3);
  let doneShip = null;
  if (a[0]) await step(S, `${a[0].orderNo}: received, picked, packed, shipped and delivered`, async () => {
    await sku(a[0]); const so = await soFromJob(a[0], "PO-" + a[0].orderNo.slice(-4));
    await receive(a[0], 1.0, "A");
    await post(`/sales/sales-orders/${so.id}/allocate`, { auto: true });
    const { cartons } = await pickAndPack(so);
    const sh = await post("/fg/shipments", { cartonIds: cartons.map((c) => c.id), carrier: "Demo Freight", vehicleReg: "DM 101 GP", driver: "Sipho Dlamini", dcBookingRef: "DC-4410" });
    await post(`/fg/shipments/${sh.id}/ship`, { signedBy: "Thandi Mokoena", signature: "T Mokoena" });
    await post(`/fg/shipments/${sh.id}/deliver`, { podRef: "POD-4410" });
    doneShip = { so, sh };
  });

  // B: part delivered (the first half went, the rest is still in stock)
  if (a[1]) await step(S, `${a[1].orderNo}: half shipped, the rest in stock and allocated`, async () => {
    await sku(a[1]); const so = await soFromJob(a[1], "PO-" + a[1].orderNo.slice(-4));
    await receive(a[1], 0.55, "B");
    await post(`/sales/sales-orders/${so.id}/allocate`, { auto: true });
    const { cartons } = await pickAndPack(so);
    const sh = await post("/fg/shipments", { cartonIds: cartons.map((c) => c.id), carrier: "Demo Freight", vehicleReg: "DM 202 GP", driver: "Sipho Dlamini", dcBookingRef: "DC-4418" });
    await post(`/fg/shipments/${sh.id}/ship`, { signedBy: "Thandi Mokoena", signature: "T Mokoena" });
    await receive(a[1], 0.4, "B");
    await post(`/sales/sales-orders/${so.id}/allocate`, { auto: true });
  });

  // C: packed and waiting for a truck (cartons closed, shipment not yet made)
  if (a[2]) await step(S, `${a[2].orderNo}: packed in closed cartons, no shipment yet`, async () => {
    await sku(a[2]); const so = await soFromJob(a[2], "PO-" + a[2].orderNo.slice(-4));
    await receive(a[2], 1.0, "C");
    await post(`/sales/sales-orders/${so.id}/allocate`, { auto: true });
    await pickAndPack(so, { cartons: 3 });
  });


  // E: a job whose latest AQL audit failed, packed and put on a planned shipment: shipping it is refused until it is audited again
  const blockedJob = orders.find((o) => failedJobs.includes(Number(o.id)) && !used.has(o.id));
  if (blockedJob) await step(S, `${blockedJob.orderNo}: AQL audit failed, shipment planned and held`, async () => {
    used.add(blockedJob.id);
    await sku(blockedJob); const so = await soFromJob(blockedJob, "PO-" + blockedJob.orderNo.slice(-4));
    await receive(blockedJob, 0.9, "E");
    await post(`/sales/sales-orders/${so.id}/allocate`, { auto: true });
    const { cartons } = await pickAndPack(so);
    await post("/fg/shipments", { cartonIds: cartons.map((c) => c.id), carrier: "Demo Freight", vehicleReg: "DM 303 GP", dcBookingRef: "DC-4425" });
  });

  // F: allocated, not yet picked
  const f = take(byStatus(/on-line|outwork|production complete|ready to go|packing/i), 2);
  if (f[0]) await step(S, `${f[0].orderNo}: stock received and allocated, not yet picked`, async () => {
    await sku(f[0]); const so = await soFromJob(f[0], "PO-" + f[0].orderNo.slice(-4));
    await receive(f[0], 0.7, "F");
    await post(`/sales/sales-orders/${so.id}/allocate`, { auto: true });
  });
  // G: a new order with nothing made yet
  if (f[1]) await step(S, `${f[1].orderNo}: sales order, nothing made yet`, async () => {
    await sku(f[1]); await soFromJob(f[1], "PO-" + f[1].orderNo.slice(-4));
  });

  // D: picked, one carton still open (the pack station shows this)
  const d = take(byStatus(/on-line|outwork/i), 1);
  if (d[0]) await step(S, `${d[0].orderNo}: picked, one carton still being packed`, async () => {
    await sku(d[0]); const so = await soFromJob(d[0], "PO-" + d[0].orderNo.slice(-4));
    await receive(d[0], 0.6, "D");
    await post(`/sales/sales-orders/${so.id}/allocate`, { auto: true });
    await pickAndPack(so, { close: false, cartons: 1 });
  });

  // a customer return against the delivered order
  if (doneShip) await step(S, "a customer return (damaged in transit) against the delivered order", async () => {
    const reasons = (await get("/reasons?kind=return")).reasons;
    const r = reasons.find((x) => x.code === "CR_DAMAGED") || reasons[0];
    const so = await get(`/sales/sales-orders/${doneShip.so.id}`);
    const line = so.lines[0];
    await post("/fg/returns", { customerId: so.customerId, salesOrderId: so.id, reasonId: r.id, note: "Two cartons wet on arrival at the DC", lines: [{ skuId: line.skuId, qty: 4, grade: "second" }] });
  });
}
