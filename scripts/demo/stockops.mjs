// Stock operations: a return to vendor (one sent and credited, one waiting), adjustments (a quantity adjustment approved, a stock take waiting for approval, a
// revaluation approved), a transfer between warehouses, and a sale of remnants. Runs last, after cutting (which leaves remnants). All names are fictional.
import { get, post, step, log } from "./lib.mjs";

const S = "stockops";

export async function seed() {
  if ((await get("/stock/rtvs")).length > 0) { log(S, "stock operations already seeded, skipping"); return; }
  const reasons = async (kind) => (await get("/reasons?kind=" + kind)).reasons;
  const ret = await reasons("return"), adj = await reasons("adjustment");
  const rid = (list, code) => list.find((r) => r.code === code).id;
  const rolls = (await get("/rolls")).filter((r) => r.remain > 60 && !/-REM|-Q\d/.test(r.rollId));
  const vendors = (await get("/purchasing/vendors")).filter((v) => v.kind === "fabric");

  await step(S, "returns to vendor: one sent and credited, one still a draft", async () => {
    const a = await post("/stock/rtvs", { vendorId: vendors[0].id, reasonId: rid(ret, "FAULTY"), note: "Flaws along the selvedge", lines: [{ rollId: rolls[0].rollId, qty: 25 }], by: "Sipho Dube" });
    await post(`/stock/rtvs/${a.id}/send`, { by: "Sipho Dube" });
    await post(`/stock/rtvs/${a.id}/credit`, { amount: 25 * (rolls[0].cost || 48), ref: "CN-" + (7000 + a.id) });
    await post("/stock/rtvs", { vendorId: vendors[1 % vendors.length].id, reasonId: rid(ret, "SHADE"), note: "Shade does not match the approved lab dip", lines: [{ rollId: rolls[1].rollId, qty: 40 }], by: "Sipho Dube" });
  });

  await step(S, "adjustments: a damaged-roll quantity approved, a stock take waiting, a revaluation approved", async () => {
    const u = await post("/stock/adjustments", { kind: "units", reasonId: rid(adj, "DAMAGED"), note: "Water damage on the end of the roll", lines: [{ rollId: rolls[2].rollId, counted: rolls[2].remain - 8 }], by: "Sipho Dube" });
    await post(`/stock/adjustments/${u.id}/approve`, { by: "Megan Fourie" });
    await post("/stock/adjustments/stocktake", { note: "Monthly count, bay A", lines: [{ rollId: rolls[3].rollId, counted: rolls[3].remain - 3 }, { rollId: rolls[4].rollId, counted: rolls[4].remain }, { rollId: rolls[5].rollId, counted: rolls[5].remain + 2 }], by: "Sipho Dube" });
    const items = await get("/stock/items?kind=fabric");
    const it = items.find((i) => i.onHand > 100);
    if (it) { const c = await post("/stock/adjustments", { kind: "cost", reasonId: rid(adj, "REVALUE"), note: "Supplier price increase from 1 November", lines: [{ itemId: it.id, newUnitCost: 58.5 }], by: "Megan Fourie" }); await post(`/stock/adjustments/${c.id}/approve`, { by: "Megan Fourie" }); }
  });

  await step(S, "a transfer of trims from the trims store to the main store, and a sale of remnants", async () => {
    const lots = (await get("/stock/lots")).filter((l) => l.balance > 200 && l.warehouseId === "TRIM");
    if (lots[0]) await post("/stock/transfers", { from: "TRIM", to: "MAIN", note: "Moved to the cutting room store", lines: [{ lotId: lots[0].id, qty: Math.floor(lots[0].balance / 4) }], by: "Sipho Dube" });
    const rem = (await get("/rolls")).filter((r) => /-REM/.test(r.rollId) && r.remain > 5).slice(0, 2);
    if (rem.length) await post("/stock/sales", { customerName: "Lwazi Crafts (walk-in)", note: "Remnants sold at R20 a metre", lines: rem.map((r) => ({ rollId: r.rollId, unitPrice: 20 })), by: "Sipho Dube" });
  });

  const rec = await get("/stock/reconciliation");
  log(S, `     reconciliation: ${rec.rollsChecked} rolls checked, ${rec.matched} match, ${rec.differences.length} differ`);
}
