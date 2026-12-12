// Planning and cash: customer projections that orders draw down, sales and operations decisions, penalties charged by customers, freight and duty per supplier, and a saved sourcing comparison.
// Runs after finance, fg and daily. All names are fictional.
import { get, post, put, step, log } from "./lib.mjs";
import { STAFF } from "./cast.mjs";

const S = "sop";
export async function seed() {
  if ((await get("/sop/projections")).length > 0) { log(S, "already seeded, skipping"); return; }
  const customers = await get("/sales/customers"); const styles = await get("/plm/styles");
  const m = (n) => { const d = new Date(); d.setUTCMonth(d.getUTCMonth() + n, 1); return d.toISOString().slice(0, 7); };
  await step(S, "customer projections by month", async () => {
    let k = 0;
    for (const c of customers.filter((x) => x.active).slice(0, 4)) for (let i = 1; i <= 4; i++) { const st = styles.find((s) => s.customerId === c.id) || styles[k % styles.length]; await post("/sop/projections", { customerId: c.id, styleId: i % 2 ? st.id : "", month: m(i), qty: 1500 + ((k * 7 + i * 3) % 6) * 500, note: i === 1 ? "Confirmed with the buyer in the review meeting" : "Forecast, not yet an order", by: STAFF[0] }); k++; }
  });
  await step(S, "decisions, penalties, supplier landed-cost settings", async () => {
    await post("/sop/decisions", { month: m(1), text: "Work Saturday overtime on Lines 1 and 2 for three weeks to cover the January peak", owner: STAFF[0], by: STAFF[0] });
    await post("/sop/decisions", { month: m(2), text: "Place the winter fabric order by the 5th to cover the 45 day import lead time", owner: STAFF[2], by: STAFF[0] });
    const late = (await get("/om/orders")).filter((o) => o.lateReason).slice(0, 3); const any = (await get("/om/orders")).slice(0, 3);
    for (const [i, o] of (late.length ? late : any).entries()) await post("/sop/penalties", { orderId: Number(o.id), amount: 4500 + i * 3200, note: "Charged by the customer for the late delivery", by: STAFF[1] });
    for (const v of (await get("/purchasing/vendors")).slice(0, 2)) await put("/sop/vendors/" + v.id + "/landed", { freightPct: v.country && v.country !== "South Africa" ? 6 : 1.5, dutyPct: v.country && v.country !== "South Africa" ? 12 : 0, paymentTermsDays: v.country && v.country !== "South Africa" ? 0 : 30 }, { allowFail: true });
  });
  await step(S, "a saved sourcing comparison", async () => {
    await post("/sop/sourcing/calc", { save: true, name: "Poly-cotton drill: local mill against import", material: "Poly-cotton drill 245gsm", customerTermsDays: 45, usagePerGarment: 1.6, garmentsPerMonth: 12000, by: STAFF[2],
      options: [{ name: "Local mill (Durban)", price: 62, currency: "ZAR", rate: 1, freightPerUnit: 1.2, dutyPct: 0, otherPerUnit: 0, leadDays: 14, supplierTermsDays: 30, qualityScore: 88 }, { name: "Import (China)", price: 3.1, currency: "USD", rate: 18.4, freightPerUnit: 2.8, dutyPct: 12, otherPerUnit: 1.5, leadDays: 75, supplierTermsDays: 0, qualityScore: 74 }] });
  });
}
