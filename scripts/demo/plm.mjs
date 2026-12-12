// Styles (product development): organisation lists, size scales, the styles the orders already created, with colourways,
// BOMs, specifications, samples, range plans, and size matrices on open jobs. Runs after om (the styles come from the orders).
import { get, post, put, step, log, iso, workday, isoOffset, between } from "./lib.mjs";

const S = "plm";

// Which category, division, department and size scale a garment type belongs to.
const KINDS = {
  "Golfers": { cat: "Tops", div: "Sportswear", dept: "Mens", scale: "Adult S to XXL" },
  "Workwear pants": { cat: "Bottoms", div: "Workwear", dept: "Mens", scale: "Waist 30 to 40" },
  "Workwear jacket": { cat: "Outerwear", div: "Workwear", dept: "Mens", scale: "Adult S to XXL" },
  "Workwear shirt": { cat: "Tops", div: "Workwear", dept: "Mens", scale: "Adult S to XXL" },
  "Chino": { cat: "Bottoms", div: "Retail", dept: "Mens", scale: "Waist 30 to 40" },
  "Dress": { cat: "Dresses", div: "Retail", dept: "Ladies", scale: "Ladies 6 to 16" },
  "Girls hot shorts": { cat: "Bottoms", div: "Retail", dept: "Kids", scale: "Kids 3-4 to 11-12" },
  "Boxer": { cat: "Underwear", div: "Sportswear", dept: "Mens", scale: "Adult S to XXL" },
};
// How a job's units spread across a size scale (shares, they do not need to add to 100).
const SPREAD = { "Adult S to XXL": [1, 2, 3, 2, 1], "Waist 30 to 40": [1, 2, 3, 3, 2, 1], "Ladies 6 to 16": [1, 2, 3, 3, 2, 1], "Kids 3-4 to 11-12": [2, 3, 3, 2, 1] };

const BOM_FABRIC = { "Golfers": "Pique", "Workwear pants": "Cotton twill", "Workwear jacket": "Poly cotton", "Workwear shirt": "Poly cotton", "Chino": "Stretch cotton twill", "Dress": "Viscose crepe", "Girls hot shorts": "Single jersey", "Boxer": "Single jersey" };
const SPEC = {
  Tops: [["A", "Chest width", 1], ["B", "Body length", 1.5], ["C", "Sleeve length", 1], ["D", "Shoulder width", 0.5]],
  Bottoms: [["A", "Waist", 1], ["B", "Hip", 1], ["C", "Inseam", 1], ["D", "Front rise", 0.5]],
  Outerwear: [["A", "Chest width", 1.5], ["B", "Body length", 1.5], ["C", "Sleeve length", 1]],
  Dresses: [["A", "Bust", 1], ["B", "Waist", 1], ["C", "Hem width", 1.5], ["D", "Length", 1.5]],
  Underwear: [["A", "Waist relaxed", 1], ["B", "Leg opening", 1]],
};

const clone = (o) => JSON.parse(JSON.stringify(o));

// Splits a total across shares so the parts add up to exactly the total.
function split(total, shares) {
  const sum = shares.reduce((a, b) => a + b, 0);
  const parts = shares.map((s) => Math.floor((total * s) / sum));
  let left = total - parts.reduce((a, b) => a + b, 0);
  for (let i = parts.length - 1; left > 0; i = (i - 1 + parts.length) % parts.length, left--) parts[i]++;
  return parts;
}

export async function seed() {
  const org0 = await get("/plm/organisation");
  if (org0.seasons.length) { log(S, "styles already seeded, skipping"); return; }

  // 1. organisation lists and size scales
  const ids = { season: {}, division: {}, dept: {}, cat: {}, scale: {} };
  await step(S, "seasons, divisions, departments, categories", async () => {
    for (const [name, starts, ends] of [["Winter 2026", "2026-03-01", "2026-08-31"], ["Summer 2026/27", "2026-09-01", "2027-02-28"], ["Winter 2027", "2027-03-01", "2027-08-31"]]) ids.season[name] = (await post("/plm/organisation/seasons", { name, starts, ends })).id;
    for (const name of ["Workwear", "Retail", "Sportswear"]) ids.division[name] = (await post("/plm/organisation/divisions", { name })).id;
    for (const name of ["Mens", "Ladies", "Kids"]) ids.dept[name] = (await post("/plm/organisation/departments", { name })).id;
    for (const name of ["Tops", "Bottoms", "Outerwear", "Dresses", "Underwear"]) ids.cat[name] = (await post("/plm/organisation/categories", { name })).id;
  });
  await step(S, "size scales", async () => {
    for (const [name, sizes] of [["Adult S to XXL", "S, M, L, XL, XXL"], ["Waist 30 to 40", "30, 32, 34, 36, 38, 40"], ["Ladies 6 to 16", "6, 8, 10, 12, 14, 16"], ["Kids 3-4 to 11-12", "3-4, 5-6, 7-8, 9-10, 11-12"]]) ids.scale[name] = (await post("/plm/size-scales", { name, sizes })).id;
  });

  // 2. which garment type each style is, from its orders
  const orders = await get("/om/orders");
  const garmentOfStyle = new Map();
  const styleOfOrder = new Map();
  for (const o of orders) {
    const sm = await get(`/om/jobs/${o.id}/summary`);
    if (!sm.style.id) continue;
    styleOfOrder.set(o.id, sm.style.id);
    if (!garmentOfStyle.has(sm.style.id)) garmentOfStyle.set(sm.style.id, o.garmentType);
  }

  // 3. fill in each style: classification, status, colourways come with the orders already
  const styles = await get("/plm/styles");
  const STATUSES = ["adopted", "adopted", "sealed", "fit_approved", "sampling", "adopted", "development", "adopted", "sealed", "adopted", "sampling", "adopted"];
  const garments = (await get("/ref")).garments || [];
  const smvOf = (name) => { const g = garments.find((x) => x.name === name); return g && Number(g.smv) > 0 ? Number(g.smv) : null; };
  let n = 0;
  await step(S, `${styles.length} styles classified (season, division, department, category, size scale, status, SMV)`, async () => {
    for (const st of styles) {
      const kind = KINDS[garmentOfStyle.get(st.id)] || KINDS["Golfers"];
      const status = STATUSES[n % STATUSES.length];
      const smv = smvOf(garmentOfStyle.get(st.id));
      await put(`/plm/styles/${st.id}`, {
        ...(smv ? { smv, smvSource: "garment type" } : {}),
        seasonId: ids.season[n % 4 === 3 ? "Winter 2027" : n % 4 === 2 ? "Winter 2026" : "Summer 2026/27"], divisionId: ids.division[kind.div], departmentId: ids.dept[kind.dept],
        categoryId: ids.cat[kind.cat], sizeScaleId: ids.scale[kind.scale], status, isRepeat: n % 3 === 0, royalty: n % 7 === 0 ? "Club licence 4%" : "",
        description: `${garmentOfStyle.get(st.id) || "Garment"} for ${st.customer.name}`,
      });
      n++;
    }
  });
  // New work that has no job yet: in development, in sampling, and one that was dropped (a dropped style has no live jobs).
  await step(S, "three styles with no jobs yet (development, sampling, dropped)", async () => {
    const custs = await get("/sales/customers");
    const byName = (nm) => custs.find((c) => c.name === nm);
    for (const [styleNo, name, customer, garment, status] of [
      ["SS-HOOD-01", "Winter Fleece Hoodie", "Savanna Sportswear", "Golfers", "development"],
      ["PR-WRAP-02", "Ladies Wrap Dress v2", "Pinnacle Retail", "Dress", "sampling"],
      ["PR-SCH-03", "Kids School Short", "Pinnacle Retail", "Girls hot shorts", "dropped"],
    ]) {
      const kind = KINDS[garment], c = byName(customer);
      if (!c) continue;
      await post("/plm/styles", { styleNo, name, customerId: c.id, seasonId: ids.season["Winter 2027"], divisionId: ids.division[kind.div], departmentId: ids.dept[kind.dept], categoryId: ids.cat[kind.cat], sizeScaleId: ids.scale[kind.scale], status, smv: smvOf(garment), smvSource: "garment type" });
    }
  });
  const full = [];
  for (const st of await get("/plm/styles")) full.push(await get(`/plm/styles/${st.id}`));

  // 4. BOMs (fabric and trims), half of them approved
  await step(S, "BOMs on the first ten styles (five approved)", async () => {
    for (const [i, st] of full.slice(0, 10).entries()) {
      const g = garmentOfStyle.get(st.id) || "Golfers";
      const colour = st.colourways[0] ? st.colourways[0].name : "";
      const lines = [
        { kind: "fabric", description: `${BOM_FABRIC[g] || "Pique"} ${colour}`.trim(), colour, consumption: Number((0.55 + (i % 5) * 0.12).toFixed(2)), wastagePct: 5, uom: "m", width: "160", unitCost: 48 + (i % 4) * 6 },
        { kind: "trim", description: "Main label", consumption: 1, uom: "ea", unitCost: 0.45 },
        { kind: "trim", description: "Care label", consumption: 1, uom: "ea", unitCost: 0.3 },
        { kind: "trim", description: "Thread", consumption: 120, uom: "m", unitCost: 0.01 },
        { kind: "packaging", description: "Polybag", consumption: 1, uom: "ea", unitCost: 0.6 },
      ];
      if (/pants|chino|shorts/i.test(g)) lines.splice(1, 0, { kind: "trim", description: "Zip 18cm", consumption: 1, uom: "ea", unitCost: 1.8 }, { kind: "trim", description: "Button 20L", consumption: 1, uom: "ea", unitCost: 0.35 });
      if (/golfer|shirt/i.test(g)) lines.splice(1, 0, { kind: "trim", description: "Buttons 4 hole", consumption: 3, uom: "ea", unitCost: 0.25 });
      await put(`/plm/styles/${st.id}/bom`, { lines });
      if (i % 2 === 0) await post(`/plm/styles/${st.id}/bom/approve`, { by: "Megan Fourie" });
    }
  });

  // 5. specifications with grading
  await step(S, "specifications on six styles", async () => {
    for (const st of full.slice(0, 6)) {
      const kind = KINDS[garmentOfStyle.get(st.id)] || KINDS["Golfers"];
      const scale = (await get("/plm/size-scales")).find((s) => s.id === ids.scale[kind.scale]);
      const points = (SPEC[kind.cat] || SPEC.Tops).map(([code, name, tol], k) => ({
        code, name, toleranceMinus: tol, tolerancePlus: tol,
        values: Object.fromEntries(scale.sizes.map((sz, j) => [sz, Number((40 + k * 12 + j * (kind.cat === "Bottoms" ? 2 : 3) + (kind.cat === "Bottoms" ? 0 : 6)).toFixed(1))])),
      }));
      await put(`/plm/styles/${st.id}/spec`, { points });
    }
  });

  // 6. samples: a spread of outcomes, with a few that are overdue so the insights have something to show
  await step(S, "samples (proto, fit rounds, pp, seal) with approvals and overdue ones", async () => {
    for (const [i, st] of full.entries()) {
      if (st.status === "dropped") continue;
      const late = i % 5 === 4;
      const proto = await post(`/plm/styles/${st.id}/samples`, { kind: "proto", requestedAt: isoOffset(-60 - i), sentAt: isoOffset(-50 - i), byUser: "Kabelo Mokgadi" });
      await put(`/plm/samples/${proto.samples[0].id}`, { outcome: "approved", comments: "Proto accepted" });
      if (["sampling", "fit_approved", "sealed", "adopted"].includes(st.status)) {
        const fit1 = await post(`/plm/styles/${st.id}/samples`, { kind: "fit", requestedAt: isoOffset(-40 - i), sentAt: isoOffset(-34 - i) });
        const fit1Id = fit1.samples.find((x) => x.kind === "fit").id;
        if (st.status === "sampling") await put(`/plm/samples/${fit1Id}`, { outcome: "rejected", comments: "Chest too tight, redo grading" });
        else await put(`/plm/samples/${fit1Id}`, { outcome: "approved", comments: "Fit approved" });
        if (st.status === "sampling") await post(`/plm/styles/${st.id}/samples`, { kind: "fit", requestedAt: isoOffset(late ? -21 : -6) }); // second round still pending (21 days is overdue)
      }
      if (["sealed", "adopted"].includes(st.status)) {
        const pp = await post(`/plm/styles/${st.id}/samples`, { kind: "pp", requestedAt: isoOffset(-20 - i), sentAt: isoOffset(-14 - i) });
        await put(`/plm/samples/${pp.samples.find((x) => x.kind === "pp").id}`, { outcome: "approved" });
        const seal = await post(`/plm/styles/${st.id}/samples`, { kind: "seal", requestedAt: isoOffset(-12 - i), sentAt: isoOffset(-9 - i) });
        await put(`/plm/samples/${seal.samples.find((x) => x.kind === "seal").id}`, { outcome: "approved", comments: "Sealed" });
      }
    }
  });

  // 7. range plan: how many options were planned against how many were adopted
  await step(S, "range plan per customer for the summer season", async () => {
    for (const c of (await get("/sales/customers")).filter((x) => /Karoo|Savanna|Harbour|Pinnacle/.test(x.name))) {
      await post("/plm/range-plans", { customerId: c.id, seasonId: ids.season["Summer 2026/27"], plannedOptions: between(5, 9), channel: "Stores", priceBand: "Mid" });
    }
  });

  // 8. sizes on the open jobs (units spread across the style's size scale; the job's old totals become the sums)
  await step(S, "size matrices on open jobs (25 with nothing dispatched, first 14 sized, three with a second colour)", async () => {
    let done = 0;
    for (const o of orders.filter((x) => x.dispatchedQuantity === 0).slice(0, 14)) {
      const styleId = styleOfOrder.get(o.id);
      const kind = KINDS[o.garmentType];
      if (!styleId || !kind) continue;
      const scale = (await get("/plm/size-scales")).find((s) => s.id === ids.scale[kind.scale]);
      const shares = SPREAD[kind.scale].slice(0, scale.sizes.length);
      const twoColours = done % 5 === 2;
      const colours = twoColours ? [[o.colour || "Navy", 0.7], ["White", 0.3]] : [[o.colour || "Navy", 1]];
      const colourways = colours.map(([colour, share]) => {
        const ordered = split(Math.round(o.orderedQuantity * share), shares), cut = split(Math.round(o.cutQuantity * share), shares);
        return { colour, units: scale.sizes.map((size, i) => ({ size, ordered: ordered[i], cut: cut[i] })) };
      });
      // the second colour absorbs rounding so the total still equals the order
      const total = colourways.reduce((a, c) => a + c.units.reduce((b, u) => b + u.ordered, 0), 0);
      if (total !== o.orderedQuantity) colourways[0].units[Math.floor(colourways[0].units.length / 2)].ordered += o.orderedQuantity - total;
      await put(`/om/jobs/${o.id}/units`, { colourways });
      done++;
    }
    log(S, `     ${done} jobs sized`);
  });

  // 9. four of the sized jobs go on the planning board, linked to their job, so hovering a bar shows the whole job
  await step(S, "four sized jobs planned on the board (hover a bar to see the job)", async () => {
    const existing = (await get("/robot/ext/plan")).plans || [];
    const lineIds = Array.from(new Set(existing.map((p) => p.lineId).filter(Boolean)));
    if (!lineIds.length) throw new Error("no production lines on the plan yet (run the robot section first)");
    const open = (await get("/om/orders")).filter((o) => o.dispatchedQuantity === 0 && o.orderedQuantity > 0);
    let k = 0;
    for (const o of open) {
      if (k >= 4) break;
      const units = await get(`/om/jobs/${o.id}/units`);
      if (!units.sized) continue;
      await post("/robot/ext/plan", {
        orderId: String(o.id), orderNo: o.orderNo, customer: o.client, style: o.styleName, garment: o.garmentType,
        lineId: lineIds[k % lineIds.length], startDay: iso(workday(3 + k * 6)), qty: o.orderedQuantity, dailyGoal: Math.max(50, Math.round(o.orderedQuantity / 12 / 10) * 10), note: "Planned",
      });
      k++;
    }
    log(S, `     ${k} jobs on the board`);
  });

  const styleCount = (await get("/plm/styles")).length;
  log(S, `     ${styleCount} styles, ${(await get("/plm/range-plans")).length} range plan lines`);
}
