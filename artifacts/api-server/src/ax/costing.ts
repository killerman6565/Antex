import { Router, type IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { requirePerm } from "./perm";
import { metreCost, marginPct, durationMin, runMinutes, saToday, addDays } from "@workspace/production-calc/antex";
import { text, num, fail, bad, missing, int, actor, event, settingNum, dayStr, r1, perMetre } from "./util";
import { loadCtx, rateFor, mainStep, type Ctx } from "./engine";
import { ratesOf, countedLabel } from "./rates";
import { stopsAround } from "./speeds";

// Costing: yarn price per kg with effective dates, cost per metre from the recipe plus machine time at the minute rate, job cost against the quote, margin, and the quote builder.
// Anything that rests on a guess (a default or stopwatch speed, an average head count, a yarn with no price) is flagged "est." so nobody reads it as measured. Mounted at /api/ax/costing.
const router: IRouter = Router();
const money = requirePerm("ax.money");
const admin = requirePerm("ax.admin");
const r4 = (n: number) => Math.round(n * 10000) / 10000;

// ---------------------------------------------------------------- yarn prices
export const PRICE_NOW = `(SELECT p.price_per_kg FROM ax_material_prices p WHERE p.material_code = m.code AND p.effective_from <= (now() AT TIME ZONE 'Africa/Johannesburg')::date ORDER BY p.effective_from DESC, p.id DESC LIMIT 1)`;
router.get("/prices", money, async (req, res) => {
  try {
    const q = text(req.query.q, 60); const show = text(req.query.show, 10) || "priced";
    const rows = await query(`SELECT m.code, m.name, m.kind, m.supplier, ${PRICE_NOW}::float AS price,
      (SELECT to_char(p.effective_from, 'YYYY-MM-DD') FROM ax_material_prices p WHERE p.material_code = m.code AND p.effective_from <= (now() AT TIME ZONE 'Africa/Johannesburg')::date ORDER BY p.effective_from DESC, p.id DESC LIMIT 1) AS "effectiveFrom",
      (SELECT p.source FROM ax_material_prices p WHERE p.material_code = m.code AND p.effective_from <= (now() AT TIME ZONE 'Africa/Johannesburg')::date ORDER BY p.effective_from DESC, p.id DESC LIMIT 1) AS source,
      (SELECT p.price_per_kg::float FROM ax_material_prices p WHERE p.material_code = m.code AND p.effective_from > (now() AT TIME ZONE 'Africa/Johannesburg')::date ORDER BY p.effective_from LIMIT 1) AS "nextPrice",
      (SELECT to_char(p.effective_from, 'YYYY-MM-DD') FROM ax_material_prices p WHERE p.material_code = m.code AND p.effective_from > (now() AT TIME ZONE 'Africa/Johannesburg')::date ORDER BY p.effective_from LIMIT 1) AS "nextFrom",
      (SELECT count(*)::int FROM ax_bom b WHERE b.material_code = m.code) AS "inRecipes"
      FROM ax_materials m WHERE m.active AND ($1 = '' OR m.code ILIKE '%' || $1 || '%' OR m.name ILIKE '%' || $1 || '%')
      AND ($2 = 'all' OR ($2 = 'priced' AND EXISTS (SELECT 1 FROM ax_material_prices p WHERE p.material_code = m.code)) OR ($2 = 'recipe' AND EXISTS (SELECT 1 FROM ax_bom b WHERE b.material_code = m.code)))
      ORDER BY "inRecipes" DESC, m.code LIMIT 200`, [q, show]);
    res.json(rows);
  } catch (e) { fail(res, e); }
});
router.get("/prices/:code", money, async (req, res) => {
  try { res.json(await query("SELECT price_per_kg::float AS price, source, to_char(effective_from, 'YYYY-MM-DD') AS \"effectiveFrom\", at, by, note FROM ax_material_prices WHERE material_code = $1 ORDER BY effective_from DESC, id DESC LIMIT 100", [req.params.code])); } catch (e) { fail(res, e); }
});
// Administrators set a price from a date. A date in the future takes effect on that day; today or earlier also updates the material's current price.
router.put("/prices/:code", admin, async (req, res) => {
  try {
    const b = req.body || {}; const price = num(b.pricePerKg); if (!price || price <= 0 || price > 100000) throw bad("The price per kg must be more than 0 and less than R 100 000.");
    const from = b.effectiveFrom ? dayStr(b.effectiveFrom) : saToday(); if (!from) throw bad("The effective date is not a date.");
    await withTx(async (q) => {
      if (!(await q("SELECT 1 FROM ax_materials WHERE code = $1", [req.params.code])).length) throw missing("Material");
      await q("INSERT INTO ax_material_prices (material_code, price_per_kg, source, note, by, effective_from) VALUES ($1,$2,'manual',$3,$4,$5)", [req.params.code, price, text(b.note, 200), actor(req), from]);
      await q("UPDATE ax_materials m SET price_per_kg = " + PRICE_NOW + ", price_at = now(), price_source = 'manual' WHERE m.code = $1", [req.params.code]);
      await event("costing", actor(req), "Price of " + req.params.code + " set to R " + price + " a kg from " + from, {}, q);
    });
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- cost per metre
/** The conversion speed of a product: measured, product or department default, and the heads a machine of its route has (the average of that group). */
async function conversion(ctx: Ctx, p: any) {
  const rate = rateFor(ctx, p.code, p.run_rate_mpm === null ? null : Number(p.run_rate_mpm), p.dept);
  const step = mainStep(ctx, p.route); const group = [...ctx.machines.values()].filter((m: any) => m.dept === p.dept && m.kind === "production" && (!step || !step.group || m.grp === step.group));
  const heads = group.length ? Math.max(1, Math.round(group.reduce((s: number, m: any) => s + Number(m.heads), 0) / group.length)) : 1;
  const headsEst = heads > 1 && group.some((m: any) => m.est !== false && m.dept === "weaving");
  const minPerM = durationMin(1 / (ctx.tapes.get(p.code) || 1), rate.rate, heads, ctx.planEff); // minutes for a metre of tape
  return { ratePerHead: rate.rate, rateSource: rate.source, rateEst: rate.source !== "measured", heads, headsEst, minutesPerM: r4(minPerM) };
}
/** The minute rate for a department, to three places for showing; null when no machine of it is ticked for the rate. */
const shownRate = (r: number | null) => (r === null ? null : Math.round(r * 1000) / 1000);
const noRate = (ctx: Ctx, dept: string) => "No minute rate for " + ((ctx.depts.get(dept) as any)?.name || dept) + ". Tick its machines under Settings, Machines, or all at once under Settings, General. If the factory's yearly cost does not cover them, give it its own yearly cost there too.";

const PRODUCT_COLS = "code, name, dept, route, run_rate_mpm, " + perMetre("ax_products") + "::float AS price";
const BOM_LINES = `SELECT b.product_code AS "productCode", b.material_code AS code, m.name, b.kg_per_100m::float AS "kgPer100m", ${PRICE_NOW}::float AS "pricePerKg" FROM ax_bom b JOIN ax_materials m ON m.code = b.material_code`;
export async function productCost(ctx: Ctx, code: string) {
  const p = (await query("SELECT " + PRODUCT_COLS + " FROM ax_products WHERE code = $1", [code]))[0]; if (!p) throw missing("Product");
  const lines = (await query(BOM_LINES + " WHERE b.product_code = $1 ORDER BY b.material_code", [code])).map(({ productCode: _p, ...l }: any) => l);
  return costOf(ctx, p, lines);
}
/** Cost per metre from a product row and its recipe lines (no database reads), so a list of products can load both in two queries instead of two for each product. */
async function costOf(ctx: Ctx, p: any, lines: any[]) {
  const allow = settingNum(ctx.st, "yarnAllowancePct", 5); const rate = ratesOf(ctx).dept(p.dept);
  const cv = await conversion(ctx, p); const c = metreCost(lines.map((l: any) => ({ kgPer100m: l.kgPer100m, pricePerKg: l.pricePerKg })), allow, cv.minutesPerM, rate || 0);
  const known = rate !== null, whole = known && lines.length > 0; // with no rate or no recipe the cost a metre cannot be said
  return { code: p.code, name: p.name, dept: p.dept, hasRecipe: lines.length > 0, allowancePct: allow, minuteRate: shownRate(rate), cannot: !lines.length ? "Cannot say: no recipe." : known ? null : noRate(ctx, p.dept),
    lines: lines.map((l: any) => ({ ...l, costPerM: l.pricePerKg === null ? null : r4((l.kgPer100m / 100) * (1 + allow / 100) * l.pricePerKg) })),
    yarnPerM: c.yarn, machinePerM: known ? c.machine : null, costPerM: whole ? c.total : null, missingPrices: c.missing, conversion: cv, pricePerM: p.price,
    marginPct: whole && p.price && c.missing === 0 ? marginPct(p.price, c.total) : null,
    est: { speed: cv.rateEst, heads: cv.headsEst, prices: c.missing > 0, recipe: !lines.length } };
}
router.get("/product/:code", money, async (req, res) => { try { res.json(await productCost(await loadCtx(), String(req.params.code))); } catch (e) { fail(res, e); } });
// Every product that has a recipe, with its cost per metre and margin.
router.get("/products", money, async (req, res) => {
  try {
    const ctx = await loadCtx(); const q = text(req.query.q, 60); const dept = text(req.query.dept, 30);
    const codes = (await query("SELECT DISTINCT p.code FROM ax_bom b JOIN ax_products p ON p.code = b.product_code WHERE ($1 = '' OR p.dept = $1) AND ($2 = '' OR p.code ILIKE '%' || $2 || '%' OR p.name ILIKE '%' || $2 || '%') ORDER BY 1 LIMIT 150", [dept, q])).map((r: any) => r.code);
    const prods = codes.length ? await query("SELECT " + PRODUCT_COLS + " FROM ax_products WHERE code = ANY($1::text[]) ORDER BY code", [codes]) : [];
    const bom = codes.length ? await query(BOM_LINES + " WHERE b.product_code = ANY($1::text[]) ORDER BY b.product_code, b.material_code", [codes]) : [];
    const out = []; for (const p of prods) { const x = await costOf(ctx, p, bom.filter((l: any) => l.productCode === p.code).map(({ productCode: _p, ...l }: any) => l)); out.push({ code: x.code, name: x.name, dept: x.dept, yarnPerM: x.yarnPerM, machinePerM: x.machinePerM, costPerM: x.costPerM, pricePerM: x.pricePerM, marginPct: x.marginPct, missingPrices: x.missingPrices, est: x.est }); }
    res.json({ rows: out, minuteRate: shownRate(ratesOf(ctx).shared?.rate ?? null), counted: countedLabel(ctx) });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- quote builder: product, metres and the customer's margin give a price per metre and a total
// Margin is a percent of the selling price (a 20% margin means the cost is 80% of the price). Saving it to an order line keeps the price and the cost the quote assumed, for the job cost report.
router.post("/quote", money, async (req, res) => {
  try {
    const b = req.body || {}; const code = text(b.productCode, 60); const metres = num(b.metres); const margin = b.marginPct === undefined || b.marginPct === "" ? 20 : num(b.marginPct);
    if (!code) throw bad("Choose the product."); if (!metres || metres <= 0 || metres > 10000000) throw bad("Enter the metres.");
    if (margin === null || margin < 0 || margin >= 95) throw bad("The margin is a percent from 0 to under 95.");
    const x = await productCost(await loadCtx(), code);
    if (!x.hasRecipe) throw bad("This product has no yarn recipe yet, so a cost cannot be worked out. Add the recipe under Raw materials, Recipes.");
    if (x.costPerM === null) throw bad(x.cannot!);
    if (x.missingPrices) throw bad(x.missingPrices + " yarn in the recipe has no price yet. An administrator sets prices under Costing, Prices.");
    const price = r4(x.costPerM / (1 - margin / 100)); const total = Math.round(price * metres * 100) / 100;
    const line = b.lineId ? (await query("SELECT l.id, l.order_id FROM ax_order_lines l WHERE l.id = $1", [int(b.lineId)]))[0] : null; if (b.lineId && !line) throw missing("Order line");
    if (line && b.save) await query("INSERT INTO ax_quotes (line_id, order_id, product_code, price_per_m, est_cost_per_m, note, by) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (line_id) DO UPDATE SET price_per_m = EXCLUDED.price_per_m, est_cost_per_m = EXCLUDED.est_cost_per_m, note = EXCLUDED.note, by = EXCLUDED.by, at = now()", [line.id, line.order_id, code, price, x.costPerM, "Margin " + margin + "%", actor(req)]);
    res.json({ no: "QUOTE-" + saToday().replace(/-/g, ""), customer: text(b.customer, 120), productCode: code, productName: x.name, metres, marginPct: margin, costPerM: x.costPerM, yarnPerM: x.yarnPerM, machinePerM: x.machinePerM, pricePerM: price, total, saved: !!(line && b.save), est: x.est, lines: x.lines, minuteRate: x.minuteRate, validDays: 14, date: saToday() });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- job cost: what a job actually used against what it was quoted
// Yarn: kg issued to the job (and the prep jobs that feed it), at the price on each lot when it has one, else the material's current price (est.).
// Machine: minutes the machine was running the job (overlapping heads count once) at the minute rate. Quoted: the saved quote for the order line, else today's cost per metre (est.).
async function jobCosts(where: string, params: unknown[], ctx: Ctx) {
  const rates = ratesOf(ctx);
  const jobs = await query(`SELECT j.id, j.no, j.product_code AS "productCode", j.dept, j.metres::float AS metres, j.produced_m::float AS "producedM", j.status, j.actual_end AS "endedAt", j.line_id, o.no AS "orderNo", coalesce(o.customer, '') AS customer, p.price_per_m::float AS "listPrice", p.name AS "productName"
    FROM ax_jobs j LEFT JOIN ax_orders o ON o.id = j.order_id LEFT JOIN ax_products p ON p.code = j.product_code WHERE j.kind = 'main' AND j.produced_m > 0 AND ${where} ORDER BY j.actual_end DESC NULLS LAST, j.id DESC LIMIT 300`, params);
  if (!jobs.length) return [];
  const ids = jobs.map((j: any) => j.id);
  const [yarn, runs, quotes] = await Promise.all([
    query(`SELECT coalesce(j.feeds_job, j.id) AS job, sum(-t.qty)::float AS kg, sum(-t.qty * coalesce(l.price_per_kg, m.price_per_kg, 0))::float AS cost, bool_or(l.price_per_kg IS NULL) AS est, bool_or(coalesce(l.price_per_kg, m.price_per_kg) IS NULL) AS unpriced
      FROM ax_mat_txns t JOIN ax_jobs j ON j.id = t.job_id LEFT JOIN ax_mat_lots l ON l.id = t.lot_id LEFT JOIN ax_materials m ON m.code = t.material_code
      WHERE t.kind IN ('issue','return') AND (j.id = ANY($1::int[]) OR j.feeds_job = ANY($1::int[])) GROUP BY coalesce(j.feeds_job, j.id)`, [ids]),
    query("SELECT job_id, machine, extract(epoch FROM started_at) * 1000 AS s, extract(epoch FROM coalesce(ended_at, now())) * 1000 AS e FROM ax_runs WHERE job_id = ANY($1::int[])", [ids]),
    query("SELECT line_id, price_per_m::float AS price, est_cost_per_m::float AS cost FROM ax_quotes WHERE line_id = ANY($1::int[])", [jobs.map((j: any) => j.line_id).filter(Boolean)]),
  ]);
  // the stretches each job had each machine (overlapping heads count once), then the working minutes in them less stops
  const stretches: { job: number; machine: string; dept: string; started_at: Date; ended_at: Date }[] = [];
  for (const j of jobs) {
    const my = runs.filter((r: any) => r.job_id === j.id);
    for (const m of new Set(my.map((r: any) => r.machine))) {
      let cur: [number, number] | null = null; const done = () => { if (cur) stretches.push({ job: j.id, machine: m as string, dept: j.dept, started_at: new Date(cur[0]), ended_at: new Date(cur[1]) }); };
      for (const r of my.filter((x: any) => x.machine === m).sort((a: any, b: any) => a.s - b.s)) { if (cur && r.s <= cur[1]) cur[1] = Math.max(cur[1], Number(r.e)); else { done(); cur = [Number(r.s), Number(r.e)]; } }
      done();
    }
  }
  const stops = await stopsAround((q, p) => query(q, p as unknown[]), stretches);
  const worked = new Map<number, number>(), runCost = new Map<number, number>(); const unrated = new Set<number>();
  stretches.forEach((x, k) => {
    const mins = runMinutes({ start: x.started_at, end: x.ended_at }, stops.filter((t) => t.i === k + 1 && t.scope === "machine").map((t) => ({ start: new Date(t.started_at), end: t.ended_at ? new Date(t.ended_at) : null })), ctx.cal(x.dept));
    const rate = rates.machine(x.machine); if (rate === null && mins > 0) unrated.add(x.job);
    worked.set(x.job, (worked.get(x.job) || 0) + mins); runCost.set(x.job, (runCost.get(x.job) || 0) + mins * (rate || 0));
  });
  const std = new Map<string, any>();
  // every product and recipe line in two reads, not two for each product
  const codes = [...new Set(jobs.map((j: any) => j.productCode))];
  const [prods, bom] = await Promise.all([query("SELECT " + PRODUCT_COLS + " FROM ax_products WHERE code = ANY($1::text[])", [codes]), query(BOM_LINES + " WHERE b.product_code = ANY($1::text[]) ORDER BY b.product_code, b.material_code", [codes])]);
  const standard = async (code: string) => {
    if (!std.has(code)) { const p = prods.find((x: any) => x.code === code); std.set(code, p ? await costOf(ctx, p, bom.filter((l: any) => l.productCode === code).map(({ productCode: _p, ...l }: any) => l)) : null); }
    return std.get(code);
  };
  const out = [];
  for (const j of jobs) {
    const y = yarn.find((r: any) => r.job === j.id);
    const mins = worked.get(j.id) || 0;
    // Yarn: what was issued. With nothing issued, what the recipe says the metres made would take (est.). With neither, the cost cannot be said, and so neither can the margin.
    let yarnCost: number | null = y ? y.cost : null, fromRecipe = false, cannot: string | null = null;
    if (y && y.unpriced) { yarnCost = null; cannot = "a yarn issued has no price"; }
    if (!y) { const p = await standard(j.productCode); if (!p || !p.hasRecipe) cannot = "no recipe"; else if (p.missingPrices) cannot = "a yarn in the recipe has no price"; else { yarnCost = p.yarnPerM * j.producedM; fromRecipe = true; } }
    const machineCost = unrated.has(j.id) ? null : runCost.get(j.id) || 0; if (machineCost === null && !cannot) cannot = "no minute rate";
    const actual = yarnCost === null || machineCost === null ? null : yarnCost + machineCost;
    const q = quotes.find((x: any) => x.line_id === j.line_id); let quotedPerM: number | null = q && q.cost ? q.cost : null, quoteSource = q && q.cost ? "quote" : "";
    if (quotedPerM === null) { const s = await standard(j.productCode); if (s && s.hasRecipe && !s.missingPrices && s.costPerM !== null) { quotedPerM = s.costPerM; quoteSource = "standard"; } }
    const price: number | null = q ? q.price : j.listPrice; const revenue = price ? price * j.producedM : null;
    out.push({ id: j.id, no: j.no, orderNo: j.orderNo, customer: j.customer, productCode: j.productCode, productName: j.productName, status: j.status, metres: j.metres, producedM: j.producedM, yarnKg: y ? r1(y.kg) : null, yarnCost: yarnCost === null ? null : Math.round(yarnCost), cannot, machineMin: Math.round(mins), machineCost: machineCost === null ? null : Math.round(machineCost), actual: actual === null ? null : Math.round(actual), actualPerM: actual === null ? null : r4(actual / j.producedM),
      quotedPerM, quoteSource, quotedTotal: quotedPerM === null ? null : Math.round(quotedPerM * j.producedM), variance: quotedPerM === null || actual === null ? null : Math.round(actual - quotedPerM * j.producedM), variancePct: quotedPerM && actual !== null ? r1(((actual / j.producedM - quotedPerM) / quotedPerM) * 100) : null,
      pricePerM: price, priceSource: q ? "quote" : price ? "product list" : "", revenue: revenue === null ? null : Math.round(revenue), marginPct: revenue && actual !== null ? marginPct(revenue, actual) : null,
      est: { yarnPrice: !!(y && y.est), standardQuote: quoteSource === "standard", noYarn: fromRecipe } });
  }
  return out;
}
router.get("/jobs", money, async (req, res) => {
  try {
    const ctx = await loadCtx(); const st = text(req.query.status, 10);
    // worked out over the latest 300 jobs with output, sent a page at a time
    const all = await jobCosts("($1 = '' OR (CASE WHEN $1 = 'done' THEN j.status = 'done' ELSE j.status <> 'done' END)) AND ($2 = '' OR j.dept = $2)", [st, text(req.query.dept, 30)], ctx);
    const limit = Math.min(300, Math.max(1, int(req.query.limit, 50))), offset = Math.max(0, int(req.query.offset, 0));
    const over = all.filter((j) => j.variance !== null && j.variance > 0 && (j.quotedTotal ?? 0) > 0).sort((a, b) => b.variance! - a.variance!);
    res.json({ rows: all.slice(offset, offset + limit), total: all.length, overQuote: { n: over.length, top: over[0] ? { no: over[0].no, customer: over[0].customer, variance: over[0].variance, variancePct: over[0].variancePct } : null }, minuteRate: shownRate(ratesOf(ctx).shared?.rate ?? null), note: "Actual yarn is what was issued to the job at the price on the lot (est. when the lot had no price), or what the recipe says when nothing was issued (est.). With neither, the cost and margin cannot be said. Machine cost is the minutes the machine ran the job at the minute rate. Quoted is the saved quote for the order line, else today's cost per metre from the recipe (est.)." });
  } catch (e) { fail(res, e); }
});
router.get("/jobs/:id", money, async (req, res) => { try { const r = await jobCosts("j.id = $1", [int(req.params.id)], await loadCtx()); if (!r.length) throw missing("Job with output"); res.json(r[0]); } catch (e) { fail(res, e); } });
// Margin by customer over the jobs finished in a period.
router.get("/margin", money, async (req, res) => {
  try {
    const to = dayStr(req.query.to) || saToday(); const from = dayStr(req.query.from) || addDays(to, -89);
    const rows = await jobCosts("j.status = 'done' AND j.actual_end >= $1::date::timestamp AT TIME ZONE 'Africa/Johannesburg' AND j.actual_end < ($2::date + 1)::timestamp AT TIME ZONE 'Africa/Johannesburg'", [from, to], await loadCtx());
    const by = new Map<string, any>();
    for (const r of rows) {
      const k = r.customer || "No customer"; const g = by.get(k) || { customer: k, jobs: 0, metres: 0, cost: 0, revenue: 0, costOfPriced: 0, unpriced: 0, uncosted: 0, est: false }; by.set(k, g);
      g.jobs++; g.metres += r.producedM; if (r.actual === null) g.uncosted++; else g.cost += r.actual; // a job whose cost cannot be said is left out of the money, and counted
      if (!r.revenue) g.unpriced++; else if (r.actual !== null) { g.revenue += r.revenue; g.costOfPriced += r.actual; } if (r.est.yarnPrice || r.est.noYarn) g.est = true;
    }
    res.json({ from, to, rows: [...by.values()].map((g) => ({ customer: g.customer, jobs: g.jobs, metres: Math.round(g.metres), cost: g.cost, costPriced: g.costOfPriced, revenue: g.revenue, marginPct: g.revenue ? marginPct(g.revenue, g.costOfPriced) : null, unpriced: g.unpriced, uncosted: g.uncosted, est: g.est })).sort((a, b) => (b.revenue || 0) - (a.revenue || 0)),
      note: "Margin counts only jobs that have a selling price (a saved quote or a price in the product list). Yarn is what was issued, or what the recipe says when nothing was issued (est.). A job whose cost cannot be said is left out and counted." });
  } catch (e) { fail(res, e); }
});

export default router;
