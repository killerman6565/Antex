// Utilities: a main electricity meter with two sub-meters, a water meter and a diesel generator with 14 months of readings and bills, and a year of waste by stream. Emission factors are left as the unchecked placeholders on purpose.
import { get, post, step, log } from "./lib.mjs";
import { STAFF } from "./cast.mjs";

const S = "utilities";
const monthEnd = (back) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - back + 1); d.setUTCDate(0); return d; };
const iso = (d) => d.toISOString().slice(0, 10);
export async function seed() {
  if ((await get("/utilities/meters")).length > 0) { log(S, "already seeded, skipping"); return; }
  const m = {};
  await step(S, "meters", async () => {
    m.elec = (await post("/utilities/meters", { name: "Main electricity", utility: "electricity", unit: "kWh", area: "Whole site" })).id;
    m.sew = (await post("/utilities/meters", { name: "Sewing hall board", utility: "electricity", unit: "kWh", area: "Sewing hall", parentId: m.elec })).id;
    m.cut = (await post("/utilities/meters", { name: "Cutting room board", utility: "electricity", unit: "kWh", area: "Cutting room", parentId: m.elec })).id;
    m.water = (await post("/utilities/meters", { name: "Municipal water", utility: "water", unit: "kl", area: "Whole site" })).id;
    m.diesel = (await post("/utilities/meters", { name: "Generator diesel", utility: "diesel", unit: "litres", area: "Whole site" })).id;
  });
  await step(S, "14 months of readings (the latest month as allocated bills)", async () => {
    const utilVendor = ((await get("/finance/lookups")).vendors || []).find((v) => v.kind !== "CMT");
    for (let back = 14; back >= 1; back--) {
      const end = monthEnd(back); const start = new Date(end); start.setUTCDate(1); const mo = end.getUTCMonth(); const winter = mo >= 4 && mo <= 7; const season = winter ? 1.12 : mo >= 11 || mo <= 1 ? 1.05 : 1; const wobble = 0.94 + ((back * 37) % 13) / 100;
      const kwh = Math.round(52000 * season * wobble);
      const base = { periodStart: iso(start), periodEnd: iso(end), by: STAFF[3] };
      // The latest month's municipal bills come in through Invoicing, Bills in, allocated to the meter, so the usage and cost are captured once (the older months are plain readings).
      const kl0 = Math.round(470 * wobble * (winter ? 0.95 : 1.06));
      if (back === 1 && utilVendor) {
        const mk = (ref, desc, meterId, usage, amount) => post("/finance/bills", { kind: "vendor", vendorId: utilVendor.id, supplierInvoiceNo: ref, date: iso(end), termsDays: 30, lines: [{ description: desc, qty: 1, unitPrice: amount, vatCode: "S15", allocKind: "utility", meterId, usage, periodStart: base.periodStart, periodEnd: base.periodEnd }] });
        await mk("MUN-E-" + iso(end).slice(0, 7), "Electricity " + iso(end).slice(0, 7), m.elec, kwh, Math.round(kwh * 2.45));
        await mk("MUN-W-" + iso(end).slice(0, 7), "Water " + iso(end).slice(0, 7), m.water, kl0, Math.round(kl0 * 38.5));
      } else
      await post("/utilities/readings", { ...base, meterId: m.elec, usage: kwh, cost: Math.round(kwh * 2.45), note: "From the municipal bill" });
      await post("/utilities/readings", { ...base, meterId: m.sew, usage: Math.round(kwh * 0.58), cost: null });
      await post("/utilities/readings", { ...base, meterId: m.cut, usage: Math.round(kwh * 0.14), cost: null });
      if (!(back === 1 && utilVendor)) await post("/utilities/readings", { ...base, meterId: m.water, usage: kl0, cost: Math.round(kl0 * 38.5) });
      const litres = Math.round((back % 4 === 0 ? 1350 : 620) * wobble); await post("/utilities/readings", { ...base, meterId: m.diesel, usage: litres, cost: Math.round(litres * 23.8), note: "Litres bought for the generator" });
    }
  });
  await step(S, "a year of waste", async () => {
    for (let back = 12; back >= 1; back--) {
      const e = monthEnd(back); const mon = iso(e).slice(0, 7); const w = 0.9 + ((back * 29) % 17) / 100;
      await post("/utilities/waste", { month: mon, stream: "Fabric off-cuts", kg: Math.round(1800 * w), disposal: "sold", amount: Math.round(1800 * w * 2.1), by: STAFF[3] });
      await post("/utilities/waste", { month: mon, stream: "Cardboard", kg: Math.round(350 * w), disposal: "recycled", amount: Math.round(350 * w * 0.9), by: STAFF[3] });
      await post("/utilities/waste", { month: mon, stream: "Plastic", kg: Math.round(120 * w), disposal: "recycled", amount: Math.round(120 * w * 0.6), by: STAFF[3] });
      await post("/utilities/waste", { month: mon, stream: "General", kg: Math.round(900 * w), disposal: "dumped", amount: Math.round(900 * w * 1.1), by: STAFF[3] });
    }
  });
}
