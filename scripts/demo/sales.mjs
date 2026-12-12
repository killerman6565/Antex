// Sales: customer details (terms, ship-to addresses, contacts), lost-quote reasons, a lost proposal with its reason,
// price lists. Runs after costing (the proposals) and plm (the styles). All fictional.
import { get, post, put, step, log } from "./lib.mjs";

const S = "sales";

const DETAILS = {
  "Karoo Outfitters": { vatNo: "4710000001", paymentTermsDays: 30, shipTo: [{ code: "KO-DC1", name: "Karoo Outfitters DC", address: "12 Depot Road, Midrand", dc: true }, { code: "KO-ST1", name: "Karoo Outfitters Cape Town store", address: "8 Long Street, Cape Town", dc: false }], contacts: [{ name: "Anele Botha", email: "anele@karoo.example.invalid", phone: "011 000 0001", role: "Buyer" }] },
  "Savanna Sportswear": { vatNo: "4710000002", paymentTermsDays: 45, shipTo: [{ code: "SS-DC1", name: "Savanna Distribution Centre", address: "5 Logistics Park, Durban", dc: true }], contacts: [{ name: "Pieter Smit", email: "pieter@savanna.example.invalid", phone: "031 000 0002", role: "Merchandiser" }] },
  "Harbour Workwear": { vatNo: "4710000003", paymentTermsDays: 30, shipTo: [{ code: "HW-WH1", name: "Harbour Warehouse", address: "22 Dock Road, Port Elizabeth", dc: false }], contacts: [{ name: "Lerato Mabaso", email: "lerato@harbour.example.invalid", phone: "041 000 0003", role: "Procurement" }] },
  "Pinnacle Retail": { vatNo: "4710000004", paymentTermsDays: 60, shipTo: [{ code: "PR-DC1", name: "Pinnacle DC Gauteng", address: "90 Retail Avenue, Johannesburg", dc: true }, { code: "PR-DC2", name: "Pinnacle DC Western Cape", address: "3 Freight Street, Cape Town", dc: true }], contacts: [{ name: "Thabo Nkosi", email: "thabo@pinnacle.example.invalid", phone: "011 000 0004", role: "Buyer" }] },
};
const LOST = ["Price too high", "Lead time too long", "Capacity not available", "Went to another supplier", "Customer cancelled the range", "Other"];

export async function seed() {
  const customers = await get("/sales/customers");
  if (customers.some((c) => c.vatNo)) { log(S, "sales already seeded, skipping"); return; }

  await step(S, "customer terms, ship-to addresses, contacts", async () => {
    for (const c of customers) {
      const d = DETAILS[c.name];
      if (d) await put(`/sales/customers/${c.id}`, d);
    }
  });

  let reasons = [];
  await step(S, "lost-quote reasons", async () => {
    const have = (await get("/reasons?kind=lost_quote")).reasons;
    for (const name of LOST) if (!have.some((r) => r.name === name)) await post("/reasons", { kind: "lost_quote", name });
    reasons = (await get("/reasons?kind=lost_quote")).reasons;
  });

  await step(S, "a rejected proposal gets its lost reason", async () => {
    const lost = (await get("/sales/proposals")).find((p) => p.status === "lost" && !p.lostReason);
    const reason = reasons.find((r) => r.name === "Price too high");
    if (lost && reason) await put(`/sales/proposals/${lost.id}/lost`, { reasonId: reason.id });
  });

  await step(S, "a price list per customer for the summer season", async () => {
    const seasons = (await get("/plm/organisation")).seasons;
    const season = seasons.find((s) => /2026\/27/.test(s.name));
    const garments = (await get("/ref")).garments || [];
    const priceOfGarment = new Map(garments.map((g) => [g.id, Number(g.price) || 0]));
    const styles = await get("/plm/styles");
    for (const c of (await get("/sales/customers")).filter((x) => DETAILS[x.name])) {
      const mine = styles.filter((s) => s.customer.id === c.id && s.status !== "dropped");
      if (!mine.length) continue;
      await post("/sales/price-lists", {
        name: `${c.name} ${season ? season.name : "season"}`, customerId: c.id, seasonId: season ? season.id : "", validFrom: "2026-09-01", validTo: "2027-02-28",
        lines: mine.map((s) => ({ styleId: s.id, price: Math.round((priceOfGarment.get(s.garmentTypeId) || (s.smv ? s.smv * 11 : 95)) * 100) / 100 || 95 })),
      });
    }
  });

  log(S, `     ${(await get("/sales/price-lists")).length} price lists, ${(await get("/sales/proposals")).filter((p) => p.status === "lost").length} lost proposals`);
}
