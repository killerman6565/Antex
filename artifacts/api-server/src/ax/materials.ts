import { Router, type IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { nextDocNo } from "../lib/docNumbers";
import { stockState, metresFromKg, yarnKg, daysOfCover, metreCost, addDays, saToday as saTodayCalc } from "@workspace/production-calc/antex";
import { heldAmong, assertNotHeld } from "./holds";
import { text, num, fail, bad, missing, int, bool, actor, event, settings, settingNum, dayStr, r1, r2, type Q } from "./util";

// Raw materials: yarn, spandex, rubber and thread, in kilograms, by lot, with a ledger. Issued to a job, returned when left over, counted by lot.
// "Allocated" is what open jobs will need, worked out from the product's bill of materials (kg per 100 m). Without a BOM a product allocates nothing (and is named in the plan check). Mounted at /api/ax/materials.
const router: IRouter = Router();
const view = requirePerm("ax.view");
const stock = requirePerm("ax.stock");
// Quarantine lots and lots on a quality hold are not stock: they are left out of on hand, shortages and capacity.
const NOT_HELD = "NOT EXISTS (SELECT 1 FROM ax_holds h WHERE h.target_kind = 'lot' AND h.target_id = ax_mat_lots.id AND h.status = 'held')";
const ON_ORDER = (a: string) => "coalesce((SELECT sum(greatest(0, pl.qty_kg - pl.received_kg)) FROM ax_po_lines pl JOIN ax_purchase_orders p ON p.id = pl.po_id WHERE pl.material_code = " + a + ".code AND p.status IN ('sent','part')),0)::float";

// What each open job still needs of each material: the recipe for the metres left (plus the waste allowance), less what has been issued to that job and not used yet, never below
// zero. Yarn issued to the warping or winding job that feeds it counts for it. A job that got too much never makes another job's need smaller.
const OPEN_JOB = "status IN ('queued','draft','planned','ready','running','stopped')";
const JOB_NEED_SQL = `
SELECT j.id, j.no, j.product_code, j.due, b.material_code AS code,
  greatest(0, b.kg_per_100m * greatest(0, j.metres - j.produced_m) / 100 * (1 + $1::numeric / 100)
    - greatest(0, coalesce(i.kg, 0) - b.kg_per_100m * j.produced_m / 100 * (1 + $1::numeric / 100))) AS kg
FROM ax_jobs j JOIN ax_bom b ON b.product_code = j.product_code
LEFT JOIN (SELECT coalesce(x.feeds_job, x.id) AS job, t.material_code, -sum(t.qty) AS kg FROM ax_mat_txns t JOIN ax_jobs x ON x.id = t.job_id
  WHERE t.kind IN ('issue','return') AND coalesce(x.feeds_job, x.id) IN (SELECT id FROM ax_jobs WHERE kind = 'main' AND ${OPEN_JOB}) GROUP BY 1, 2) i ON i.job = j.id AND i.material_code = b.material_code
WHERE j.kind = 'main' AND j.${OPEN_JOB}`;
const NEED_SQL = `SELECT code, sum(kg)::float AS kg FROM (${JOB_NEED_SQL}) jn GROUP BY code`;

router.get("/", view, async (req, res) => {
  try {
    const st = await settings(); const allow = settingNum(st, "yarnAllowancePct", 5);
    const where: string[] = ["m.active"]; const v: unknown[] = [allow];
    if (text(req.query.kind)) { v.push(text(req.query.kind, 20)); where.push("m.kind = $" + v.length); }
    if (text(req.query.q)) for (const w of text(req.query.q, 60).split(/\s+/).filter(Boolean).slice(0, 4)) { v.push("%" + w.replace(/[%_]/g, "") + "%"); where.push("(m.code ILIKE $" + v.length + " OR m.name ILIKE $" + v.length + ")"); }
    const rows = await query(`SELECT m.code, m.name, m.kind, m.unit, m.min_qty::float AS min, m.max_qty::float AS max, m.supplier, coalesce(l.onhand,0)::float AS "onHand", coalesce(l.lots,0)::int AS lots, coalesce(n.kg,0)::float AS needed, ${ON_ORDER("m")} AS "onOrder",
      (SELECT max(at) FROM ax_mat_txns t WHERE t.material_code = m.code AND t.kind = 'issue') AS "lastIssue"
      FROM ax_materials m LEFT JOIN (SELECT material_code, sum(qty) AS onhand, count(*) FILTER (WHERE qty > 0) AS lots FROM ax_mat_lots WHERE status <> 'quarantine' AND ${NOT_HELD} GROUP BY material_code) l ON l.material_code = m.code
      LEFT JOIN (${NEED_SQL}) n ON n.code = m.code WHERE ${where.join(" AND ")}`, v);
    let out = rows.map((r: any) => { const available = r2(r.onHand - r.needed); return { ...r, onHand: r2(r.onHand), needed: r2(r.needed), onOrder: r2(r.onOrder), available, state: stockState(available, r.min, r.max), reorderKg: r.max && available < (r.min || 0) ? r2(r.max - available) : r.min && available < r.min ? r2(r.min * 2 - available) : 0 }; });
    const f = text(req.query.show, 10);
    if (f === "stocked") out = out.filter((r: any) => r.onHand > 0 || r.needed > 0); else if (f === "low") out = out.filter((r: any) => r.state === "below_min" || r.available < 0); else if (f === "needed") out = out.filter((r: any) => r.needed > 0);
    out.sort((a: any, b: any) => (b.onHand + b.needed) - (a.onHand + a.needed) || a.code.localeCompare(b.code));
    res.json({ total: out.length, rows: out.slice(0, Math.min(500, int(req.query.limit, 150))), summary: { stocked: out.filter((r: any) => r.onHand > 0).length, low: out.filter((r: any) => r.state === "below_min").length, short: out.filter((r: any) => r.available < 0).length, kg: r1(out.reduce((s: number, r: any) => s + r.onHand, 0)) } });
  } catch (e) { fail(res, e); }
});

// Shortages for what is planned: every material where the open jobs need more than is on hand, with the jobs that need it.
router.get("/shortages", view, async (_req, res) => {
  try {
    const st = await settings(); const allow = settingNum(st, "yarnAllowancePct", 5);
    const rows = await query(`SELECT m.code, m.name, m.kind, n.kg::float AS needed, coalesce(l.onhand,0)::float AS "onHand", ${ON_ORDER("m")} AS "onOrder",
      (SELECT json_agg(json_build_object('job', jn.no, 'product', jn.product_code, 'due', jn.due, 'kg', round(jn.kg::numeric, 1)) ORDER BY jn.due NULLS LAST) FROM (${JOB_NEED_SQL}) jn WHERE jn.code = m.code AND jn.kg > 0) AS jobs
      FROM (${NEED_SQL}) n JOIN ax_materials m ON m.code = n.code LEFT JOIN (SELECT material_code, sum(qty) AS onhand FROM ax_mat_lots WHERE status <> 'quarantine' AND ${NOT_HELD} GROUP BY material_code) l ON l.material_code = m.code WHERE n.kg > coalesce(l.onhand,0) ORDER BY (n.kg - coalesce(l.onhand,0)) DESC`, [allow]);
    const noBom = await query("SELECT j.product_code AS code, count(*)::int AS jobs FROM ax_jobs j WHERE j.kind = 'main' AND j." + OPEN_JOB + " AND NOT EXISTS (SELECT 1 FROM ax_bom b WHERE b.product_code = j.product_code) GROUP BY j.product_code ORDER BY 2 DESC LIMIT 50");
    res.json({ shortages: rows.map((r: any) => ({ ...r, short: r2(r.needed - r.onHand), needed: r2(r.needed), onHand: r2(r.onHand), onOrder: r2(r.onOrder) })), unchecked: noBom, note: "Only products with a recipe can be checked. The others are listed so someone can fill them in (Raw materials, Recipes)." });
  } catch (e) { fail(res, e); }
});

// How much could be made from what is on hand, for each product that has a bill of materials (the limiting material and the metres). Whole product list when no q.
router.get("/capacity", view, async (req, res) => {
  try {
    const q = text(req.query.q, 60); const st = await settings(); const allow = settingNum(st, "yarnAllowancePct", 5);
    const rows = await query(`SELECT p.code, p.name, b.material_code AS mat, m.name AS "matName", b.kg_per_100m::float AS per100, coalesce(l.onhand,0)::float - coalesce(n.kg,0)::float AS free
      FROM ax_bom b JOIN ax_products p ON p.code = b.product_code JOIN ax_materials m ON m.code = b.material_code
      LEFT JOIN (SELECT material_code, sum(qty) AS onhand FROM ax_mat_lots WHERE status = 'in_stock' AND ${NOT_HELD} GROUP BY material_code) l ON l.material_code = b.material_code
      LEFT JOIN (${NEED_SQL}) n ON n.code = b.material_code
      WHERE $2::text = '' OR p.code ILIKE '%' || $2 || '%' OR p.name ILIKE '%' || $2 || '%'`, [allow, q]);
    const by = new Map<string, any>();
    for (const r of rows) { const m = metresFromKg(Math.max(0, r.free) / (1 + allow / 100), r.per100); const cur = by.get(r.code); if (!cur || m < cur.metres) by.set(r.code, { code: r.code, name: r.name, metres: Number.isFinite(m) ? Math.floor(m) : 0, limitedBy: r.mat, limitedByName: r.matName }); }
    res.json([...by.values()].sort((a, b) => a.metres - b.metres).slice(0, 200));
  } catch (e) { fail(res, e); }
});

// How long each material will last at the recent daily use, against how long the supplier takes. Use is what was issued over the window (default 28 days) per working day.
// shortcut: supplier lead time is 14 days (est.) until the supplier has a lead time saved, when it can be measured from deliveries.
router.get("/cover", view, async (req, res) => {
  try {
    const st = await settings(); const allow = settingNum(st, "yarnAllowancePct", 5); const win = Math.min(90, Math.max(7, int(req.query.days, settingNum(st, "coverWindowDays", 28))));
    const today = saTodayCalc(); let wd = 0; for (let i = 0; i < win; i++) { const d = new Date(addDays(today, -i) + "T00:00:00Z").getUTCDay(); if (d !== 0 && d !== 6) wd++; }
    const rows = await query(`SELECT m.code, m.name, m.kind, m.supplier, coalesce(l.onhand,0)::float AS "onHand", coalesce(n.kg,0)::float AS needed, coalesce(u.used,0)::float AS used, coalesce(o.kg,0)::float AS "onOrder", coalesce(s.lead_days, 14)::int AS lead, (s.id IS NULL) AS "leadEst", m.price_per_kg::float AS price
      FROM ax_materials m LEFT JOIN (SELECT material_code, sum(qty) AS onhand FROM ax_mat_lots WHERE status <> 'quarantine' AND ${NOT_HELD} GROUP BY material_code) l ON l.material_code = m.code
      LEFT JOIN (${NEED_SQL}) n ON n.code = m.code
      LEFT JOIN (SELECT material_code, -sum(qty) AS used FROM ax_mat_txns WHERE kind IN ('issue','return') AND at >= now() - make_interval(days => $2::int) GROUP BY material_code) u ON u.material_code = m.code
      LEFT JOIN (SELECT pl.material_code, sum(greatest(0, pl.qty_kg - pl.received_kg)) AS kg FROM ax_po_lines pl JOIN ax_purchase_orders p ON p.id = pl.po_id WHERE p.status IN ('sent','part') GROUP BY pl.material_code) o ON o.material_code = m.code
      LEFT JOIN ax_suppliers s ON s.name = m.supplier
      WHERE m.active AND (coalesce(l.onhand,0) > 0 OR coalesce(u.used,0) > 0 OR coalesce(n.kg,0) > 0)`, [allow, win]);
    const order = { out: 0, order_now: 1, soon: 2, on_order: 3, ok: 4, no_use: 5 } as Record<string, number>;
    const out = rows.map((r: any) => {
      const perDay = Math.max(0, r.used) / wd; const available = r.onHand - r.needed; const cover = daysOfCover(available, perDay); const calendar = cover === null ? null : (cover * 7) / 5;
      const withOrder = daysOfCover(available + r.onOrder, perDay); const calWith = withOrder === null ? null : (withOrder * 7) / 5;
      let state = "ok";
      if (cover === null) state = "no_use"; else if (available <= 0) state = "out"; else if (calendar! < r.lead) state = calWith !== null && calWith >= r.lead ? "on_order" : "order_now"; else if (calendar! < r.lead + 7) state = "soon";
      return { code: r.code, name: r.name, kind: r.kind, supplier: r.supplier, onHand: r2(r.onHand), allocated: r2(r.needed), available: r2(available), kgPerDay: r2(perDay), coverDays: cover, onOrder: r2(r.onOrder), leadDays: r.lead, leadEst: r.leadEst,
        orderBy: calendar === null ? null : addDays(today, Math.floor(calendar - r.lead)), state,
        // enough for the supplier lead time plus three weeks, less what is free and what is already coming, in whole 5 kg
        suggestKg: ["out", "order_now", "soon"].includes(state) ? Math.max(0, Math.ceil((perDay * ((r.lead + 21) * 5 / 7) - available - r.onOrder) / 5) * 5) : 0, price: r.price };
    }).sort((a: any, b: any) => order[a.state] - order[b.state] || (a.coverDays ?? 1e9) - (b.coverDays ?? 1e9));
    res.json({ windowDays: win, workingDays: wd, rows: out.slice(0, 400), note: "Use is what was issued to jobs over the last " + win + " days, per working day. A material with no use has no cover figure." });
  } catch (e) { fail(res, e); }
});

// Yarn recipes: what each product is made of, kg per 100 m. The plan check, the shortages and the cost per metre all read them.
const OPEN = "('queued','draft','planned','ready','running','stopped')";
router.get("/recipes", view, async (req, res) => {
  try {
    const q = text(req.query.q, 60); const dept = text(req.query.dept, 30); const show = text(req.query.show, 10) || "all";
    const rows = await query(`SELECT p.code, p.name, p.dept, count(b.material_code)::int AS lines, coalesce(sum(b.kg_per_100m),0)::float AS kg100, (SELECT count(*)::int FROM ax_jobs j WHERE j.product_code = p.code AND j.kind = 'main' AND j.status IN ${OPEN}) AS "openJobs"
      FROM ax_products p LEFT JOIN ax_bom b ON b.product_code = p.code WHERE p.live AND ($1 = '' OR p.dept = $1) AND ($2 = '' OR p.code ILIKE '%' || $2 || '%' OR p.name ILIKE '%' || $2 || '%')
      GROUP BY p.code, p.name, p.dept HAVING ($3 = 'all' OR ($3 = 'with' AND count(b.material_code) > 0) OR ($3 = 'without' AND count(b.material_code) = 0))
      ORDER BY 6 DESC, p.code LIMIT 100`, [dept, q, show]);
    const sum = (await query(`SELECT count(*)::int AS products, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM ax_bom b WHERE b.product_code = p.code))::int AS "withRecipe",
      (SELECT count(DISTINCT j.product_code)::int FROM ax_jobs j WHERE j.kind = 'main' AND j.status IN ${OPEN} AND NOT EXISTS (SELECT 1 FROM ax_bom b WHERE b.product_code = j.product_code)) AS "openNoRecipe" FROM ax_products p WHERE p.live`))[0];
    res.json({ rows, summary: sum });
  } catch (e) { fail(res, e); }
});
router.get("/recipes/:code", view, async (req, res) => {
  try {
    const st = await settings(); const allow = settingNum(st, "yarnAllowancePct", 5);
    const p = (await query("SELECT code, name, dept, piece_weight_gpm::float AS gpm FROM ax_products WHERE code = $1", [req.params.code]))[0]; if (!p) throw missing("Product");
    const lines = (await query("SELECT b.material_code AS code, m.name, b.kg_per_100m::float AS \"kgPer100m\", m.price_per_kg::float AS \"pricePerKg\" FROM ax_bom b JOIN ax_materials m ON m.code = b.material_code WHERE b.product_code = $1 ORDER BY 1", [p.code]))
      .map((l: any) => ({ ...l, costPerM: l.pricePerKg === null ? null : Math.round((l.kgPer100m / 100) * l.pricePerKg * 10000) / 10000 }));
    const c = metreCost(lines, allow, 0, 0); const recipeGpm = r1(lines.reduce((s: number, l: any) => s + l.kgPer100m, 0) * 10);
    res.json({ product: p, lines, allowancePct: allow, yarnPerM: c.yarn, missingPrices: c.missing, recipeGpm, gpmCheck: p.gpm && recipeGpm > 0 && Math.abs(recipeGpm - p.gpm) / p.gpm > 0.15 ? "The recipe adds up to " + recipeGpm + " g per metre but the product's piece weight is " + p.gpm + " g per metre. One of them may be wrong." : "" });
  } catch (e) { fail(res, e); }
});
router.put("/recipes/:code", stock, async (req, res) => {
  try {
    const who = actor(req); const lines: any[] = Array.isArray(req.body && req.body.lines) ? req.body.lines : null as any; if (!lines) throw bad("Send the recipe as a list of lines.");
    if (lines.length > 30) throw bad("A recipe can have at most 30 lines.");
    const p = (await query("SELECT code FROM ax_products WHERE code = $1", [req.params.code]))[0]; if (!p) throw missing("Product");
    const seen = new Set<string>(); const clean: { code: string; kg: number }[] = [];
    for (const l of lines) { const code = text(l && l.code, 60), kg = num(l && l.kgPer100m); if (!code) throw bad("Every line needs a material."); if (kg === null || kg <= 0 || kg > 500) throw bad("The kg per 100 m for " + code + " must be more than 0 and not more than 500."); if (seen.has(code)) throw bad(code + " is on the recipe twice."); seen.add(code); clean.push({ code, kg }); }
    if (clean.length) { const known = new Set((await query("SELECT code FROM ax_materials WHERE code = ANY($1::text[])", [clean.map((c) => c.code)])).map((r: any) => r.code)); const unknown = clean.find((c) => !known.has(c.code)); if (unknown) throw bad("Material " + unknown.code + " is not in the materials list."); }
    await withTx(async (q: Q) => {
      await q("DELETE FROM ax_bom WHERE product_code = $1", [p.code]);
      for (const c of clean) await q("INSERT INTO ax_bom (product_code, material_code, kg_per_100m) VALUES ($1,$2,$3)", [p.code, c.code, c.kg]);
      await event("material", who, "Recipe for " + p.code + " saved with " + clean.length + " line" + (clean.length === 1 ? "" : "s"), {}, q);
    });
    res.json({ ok: true, lines: clean.length });
  } catch (e) { fail(res, e); }
});

// CSV import of recipes: product_code, material_code, kg_per_100m (a header row is skipped; comma, semicolon or tab). dryRun checks without saving. Good rows are saved (a product's other lines stay), bad rows are listed.
router.post("/recipes/import", stock, async (req, res) => {
  try {
    const raw = typeof (req.body && req.body.csv) === "string" ? req.body.csv : ""; if (!raw.trim()) throw bad("Paste the recipe file first.");
    const dry = bool(req.body.dryRun); const rows = raw.split(/\r?\n/).map((x: string) => x.trim()).filter(Boolean);
    if (rows.length > 5000) throw bad("Import at most 5 000 lines at a time.");
    const delim = rows[0].includes("\t") ? "\t" : rows[0].includes(";") ? ";" : ",";
    const parsed = rows.map((r: string, i: number) => ({ n: i + 1, c: r.split(delim).map((x) => x.trim().replace(/^"|"$/g, "")) })).filter((r: any, i: number) => !(i === 0 && !Number.isFinite(Number((r.c[2] || "").replace(",", ".")))));
    const prods = new Set((await query("SELECT code FROM ax_products")).map((r: any) => r.code)), mats = new Set((await query("SELECT code FROM ax_materials")).map((r: any) => r.code));
    const errors: { line: number; message: string }[] = []; const good = new Map<string, { p: string; m: string; kg: number }>();
    for (const r of parsed) {
      const [p, m, k] = r.c; const kg = Number((k || "").replace(",", "."));
      if (!prods.has(p)) errors.push({ line: r.n, message: "Product " + (p || "(blank)") + " is not in the product list." });
      else if (!mats.has(m)) errors.push({ line: r.n, message: "Material " + (m || "(blank)") + " is not in the raw material list." });
      else if (!Number.isFinite(kg) || kg <= 0 || kg > 500) errors.push({ line: r.n, message: "Kg per 100 m must be a number above 0 and up to 500." });
      else good.set(p + "|" + m, { p, m, kg });
    }
    if (!dry && good.size) await withTx(async (q: Q) => {
      for (const g of good.values()) await q("INSERT INTO ax_bom (product_code, material_code, kg_per_100m) VALUES ($1,$2,$3) ON CONFLICT (product_code, material_code) DO UPDATE SET kg_per_100m = EXCLUDED.kg_per_100m", [g.p, g.m, g.kg]);
      await event("material", actor(req), "Recipe import: " + good.size + " lines for " + new Set([...good.values()].map((g) => g.p)).size + " products", {}, q);
    });
    res.json({ ok: true, dryRun: dry, saved: dry ? 0 : good.size, valid: good.size, products: new Set([...good.values()].map((g) => g.p)).size, errors: errors.slice(0, 50), errorCount: errors.length });
  } catch (e) { fail(res, e); }
});

// Yarn waste: what was written off as waste, scrapped and lost in counts, and for finished jobs the kg issued against what the recipe says the metres made should need.
router.get("/waste", view, async (req, res) => {
  try {
    const to = dayStr(req.query.to) || saTodayCalc(); const from = dayStr(req.query.from) || addDays(to, -27); const dept = text(req.query.dept, 30);
    const lo = from + "T00:00:00+02:00", hi = addDays(to, 1) + "T00:00:00+02:00";
    const [logged, rejects, counts, jobs, noIssue] = await Promise.all([
      query("SELECT category, dept, sum(kg)::float AS kg, count(*)::int AS n FROM ax_waste WHERE at >= $1 AND at < $2 AND ($3 = '' OR dept = $3) GROUP BY category, dept ORDER BY 3 DESC", [lo, hi, dept]),
      query("SELECT dept, rework, sum(kg)::float AS kg, count(*)::int AS n FROM ax_rejects WHERE at >= $1 AND at < $2 AND ($3 = '' OR dept = $3) GROUP BY dept, rework", [lo, hi, dept]),
      query("SELECT material_code AS code, -sum(qty)::float AS kg FROM ax_mat_txns WHERE kind = 'count' AND qty < 0 AND at >= $1 AND at < $2 GROUP BY material_code ORDER BY 2 DESC LIMIT 20", [lo, hi]),
      query(`SELECT j.id, j.no, j.product_code AS product, j.dept, j.produced_m::float AS metres, b.material_code AS code, m.name, (b.kg_per_100m * j.produced_m / 100)::float AS expected,
        coalesce((SELECT -sum(t.qty) FROM ax_mat_txns t WHERE t.material_code = b.material_code AND t.kind IN ('issue','return') AND t.job_id IN (SELECT id FROM ax_jobs x WHERE x.id = j.id OR x.feeds_job = j.id)), 0)::float AS issued
        FROM ax_jobs j JOIN ax_bom b ON b.product_code = j.product_code JOIN ax_materials m ON m.code = b.material_code
        WHERE j.kind = 'main' AND j.status = 'done' AND j.produced_m > 0 AND j.actual_end >= $1 AND j.actual_end < $2 AND ($3 = '' OR j.dept = $3)`, [lo, hi, dept]),
      query("SELECT count(DISTINCT j.id)::int AS n FROM ax_jobs j WHERE j.kind = 'main' AND j.status = 'done' AND j.actual_end >= $1 AND j.actual_end < $2 AND ($3 = '' OR j.dept = $3) AND EXISTS (SELECT 1 FROM ax_bom b WHERE b.product_code = j.product_code) AND NOT EXISTS (SELECT 1 FROM ax_mat_txns t WHERE t.kind = 'issue' AND t.job_id IN (SELECT id FROM ax_jobs x WHERE x.id = j.id OR x.feeds_job = j.id))", [lo, hi, dept]),
    ]);
    const judged = jobs.filter((r: any) => r.issued > 0);
    const byMat = new Map<string, any>(); for (const r of judged) { const g = byMat.get(r.code) || { code: r.code, name: r.name, expected: 0, issued: 0, jobs: 0 }; g.expected += r.expected; g.issued += r.issued; g.jobs++; byMat.set(r.code, g); }
    const pct = (i: number, e: number) => (e > 0 ? r1(((i - e) / e) * 100) : null);
    const materials = [...byMat.values()].map((g) => ({ ...g, expected: r1(g.expected), issued: r1(g.issued), varianceKg: r1(g.issued - g.expected), variancePct: pct(g.issued, g.expected) })).sort((a, b) => b.varianceKg - a.varianceKg);
    const worst = judged.map((r: any) => ({ job: r.no, jobId: r.id, product: r.product, dept: r.dept, code: r.code, name: r.name, metres: r.metres, expected: r1(r.expected), issued: r1(r.issued), varianceKg: r1(r.issued - r.expected), variancePct: pct(r.issued, r.expected) })).sort((a: any, b: any) => b.varianceKg - a.varianceKg).slice(0, 15);
    const sum = (a: any[], f: (x: any) => number) => r1(a.reduce((s, x) => s + f(x), 0));
    res.json({ from, to, dept, logged, loggedKg: sum(logged, (x) => x.kg), scrapKg: sum(rejects.filter((x: any) => !x.rework), (x) => x.kg), reworkKg: sum(rejects.filter((x: any) => x.rework), (x) => x.kg), countLoss: counts, countLossKg: sum(counts, (x) => x.kg),
      issuedKg: sum(materials, (x) => x.issued), expectedKg: sum(materials, (x) => x.expected), varianceKg: sum(materials, (x) => x.varianceKg), materials, worst, jobsJudged: new Set(judged.map((r: any) => r.id)).size, jobsNoIssue: noIssue[0].n,
      note: "Waste logged is what the floor wrote off. The recipe check compares kg issued to finished jobs with what the recipe says the metres made should need (no allowance), so a positive figure is yarn that went somewhere other than the product." });
  } catch (e) { fail(res, e); }
});

// One lot for the trace: where it came from and which jobs and orders it was issued to.
router.get("/lot/:id", view, async (req, res) => {
  try {
    const l = (await query(`SELECT l.id, l.material_code AS code, m.name, l.label, l.lot, l.dye_lot AS "dyeLot", l.qty::float AS qty, l.qty_in::float AS "qtyIn", l.location, l.supplier, l.po, l.delivery_note AS "deliveryNote", l.price_per_kg::float AS "pricePerKg", l.status, l.inspection, l.inspection_detail AS "inspectionDetail", l.received_at AS "receivedAt", l.received_by AS "receivedBy" FROM ax_mat_lots l LEFT JOIN ax_materials m ON m.code = l.material_code WHERE l.id = $1`, [int(req.params.id)]))[0];
    if (!l) throw missing("Lot");
    const uses = await query(`SELECT t.kind, -t.qty::float AS kg, t.at, t.by, t.machine, j.no AS "jobNo", j.product_code AS product, o.no AS "orderNo", o.customer FROM ax_mat_txns t LEFT JOIN ax_jobs j ON j.id = t.job_id LEFT JOIN ax_orders o ON o.id = t.order_id WHERE t.lot_id = $1 AND t.kind IN ('issue','return') ORDER BY t.at`, [l.id]);
    const hold = (await query("SELECT id, reason, status FROM ax_holds WHERE target_kind = 'lot' AND target_id = $1 ORDER BY id DESC LIMIT 1", [l.id]))[0] || null;
    res.json({ ...l, hold, uses });
  } catch (e) { fail(res, e); }
});

router.get("/:code", view, async (req, res) => {
  try {
    const m = (await query("SELECT * FROM ax_materials WHERE code = $1", [req.params.code]))[0]; if (!m) throw missing("Material");
    const [lots, txns, uses] = await Promise.all([
      query("SELECT id, label, lot, dye_lot AS \"dyeLot\", price_per_kg::float AS \"pricePerKg\", qty::float AS qty, qty_in::float AS \"qtyIn\", location, supplier, po, delivery_note AS \"deliveryNote\", inspection, inspection_detail AS \"inspectionDetail\", status, received_at AS \"receivedAt\", received_by AS \"receivedBy\", (SELECT h.reason FROM ax_holds h WHERE h.target_kind = 'lot' AND h.target_id = ax_mat_lots.id AND h.status = 'held' ORDER BY h.id DESC LIMIT 1) AS \"heldReason\" FROM ax_mat_lots WHERE material_code = $1 ORDER BY (qty > 0) DESC, received_at", [m.code]),
      query("SELECT t.id, t.kind, t.qty::float AS qty, t.by, t.at, t.note, t.machine, j.no AS \"jobNo\", l.label FROM ax_mat_txns t LEFT JOIN ax_jobs j ON j.id = t.job_id LEFT JOIN ax_mat_lots l ON l.id = t.lot_id WHERE t.material_code = $1 ORDER BY t.at DESC LIMIT 100", [m.code]),
      query("SELECT b.product_code AS code, p.name, b.kg_per_100m::float AS \"kgPer100m\" FROM ax_bom b JOIN ax_products p ON p.code = b.product_code WHERE b.material_code = $1 ORDER BY 1 LIMIT 100", [m.code]),
    ]);
    res.json({ code: m.code, name: m.name, kind: m.kind, unit: m.unit, min: m.min_qty === null ? null : Number(m.min_qty), max: m.max_qty === null ? null : Number(m.max_qty), supplier: m.supplier, pricePerKg: m.price_per_kg === null ? null : Number(m.price_per_kg), priceAt: m.price_at, lots, txns, uses, onHand: r2(lots.filter((l: any) => l.status !== "quarantine" && !l.heldReason).reduce((s: number, l: any) => s + l.qty, 0)) });
  } catch (e) { fail(res, e); }
});
router.post("/", stock, async (req, res) => {
  try {
    const b = req.body || {}; const code = text(b.code, 60); if (!code || !text(b.name)) throw bad("A code and a name are required.");
    await query("INSERT INTO ax_materials (code, name, kind, unit, min_qty, max_qty, supplier) VALUES ($1,$2,$3,$4,$5,$6,$7)", [code, text(b.name, 200), text(b.kind, 20) || "yarn", text(b.unit, 10) || "kg", num(b.min), num(b.max), text(b.supplier, 80)]);
    res.status(201).json({ code });
  } catch (e) { fail(res, e); }
});
router.put("/:code", stock, async (req, res) => {
  try {
    const b = req.body || {};
    const r = await query("UPDATE ax_materials SET name = coalesce(nullif($2,''), name), kind = coalesce(nullif($3,''), kind), min_qty = CASE WHEN $4::boolean THEN $5 ELSE min_qty END, max_qty = CASE WHEN $6::boolean THEN $7 ELSE max_qty END, supplier = coalesce($8, supplier), active = coalesce($9, active) WHERE code = $1 RETURNING code",
      [req.params.code, text(b.name, 200), text(b.kind, 20), "min" in b, num(b.min), "max" in b, num(b.max), "supplier" in b ? text(b.supplier, 80) : null, "active" in b ? bool(b.active) : null]);
    if (!r.length) throw missing("Material");
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// One lot with its own label, its dye lot and (when known) what it cost per kg. Used by a plain receipt and by a receipt against a purchase order (ax/purchasing.ts).
export async function receiveLot(q: Q, o: { code: string; qty: number; lot?: string; dyeLot?: string; location?: string; supplier?: string; po?: string; poId?: number | null; pricePerKg?: number | null; who: string; note?: string; deliveryNote?: string; inspection?: Inspection | null; poLineId?: number | null }) {
  const label = await nextDocNo("RM", q, 6); const lot = text(o.lot, 60) || label;
  const l = (await q("INSERT INTO ax_mat_lots (material_code, lot, dye_lot, label, qty_in, qty, location, supplier, po, po_id, price_per_kg, received_by, delivery_note, inspection_detail, inspection, status) VALUES ($1,$2,$3,$4,$5,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id, label", [o.code, lot, text(o.dyeLot, 60), label, o.qty, text(o.location, 60) || "Raw store", text(o.supplier, 80), text(o.po, 60), o.poId ?? null, o.pricePerKg ?? null, o.who, text(o.deliveryNote, 60), o.inspection ? JSON.stringify(o.inspection) : null, o.inspection ? (o.inspection.result === "quarantine" ? "fail" : "pass") : "", o.inspection && o.inspection.result === "quarantine" ? "quarantine" : "in_stock"]))[0];
  // a failing receipt becomes a quarantine lot with a quality hold, so it cannot be issued until a supervisor releases it
  if (o.inspection && o.inspection.result === "quarantine") await q("INSERT INTO ax_holds (target_kind, target_id, reason, held_by) VALUES ('lot',$1,$2,$3)", [l.id, "Incoming inspection: " + o.inspection.problems.join("; "), o.who]);
  await q("INSERT INTO ax_mat_txns (material_code, lot_id, kind, qty, by, note) VALUES ($1,$2,'receive',$3,$4,$5)", [o.code, l.id, o.qty, o.who, text(o.note, 200)]);
  if (o.pricePerKg && o.pricePerKg > 0) { // the newest receipt price becomes the material's current price
    await q("UPDATE ax_materials SET price_per_kg = $2, price_at = now(), price_source = $3 WHERE code = $1", [o.code, o.pricePerKg, o.poId ? "po" : "receipt"]);
    await q("INSERT INTO ax_material_prices (material_code, price_per_kg, source, note, by) VALUES ($1,$2,$3,$4,$5)", [o.code, o.pricePerKg, o.poId ? "po" : "receipt", "Lot " + lot, o.who]);
  }
  await event("material", o.who, o.qty + " kg of " + o.code + " received (lot " + lot + (text(o.dyeLot, 60) ? ", dye lot " + text(o.dyeLot, 60) : "") + ")", {}, q);
  return { id: l.id as number, label: l.label as string, lot, quarantine: !!(o.inspection && o.inspection.result === "quarantine") };
}

export type Inspection = { visual: string | null; count: string | null; deliveryKg: number | null; result: "pass" | "quarantine"; problems: string[]; note: string };
/** The optional incoming inspection: visual and count pass or fail, and the weighed kg against the delivery note (outside the weight tolerance fails). */
export function inspect(b: any, qty: number, tolPct: number): Inspection | null {
  const i = b && typeof b === "object" ? b : null; if (!i) return null;
  const visual = i.visual === "fail" ? "fail" : i.visual === "pass" ? "pass" : null, count = i.count === "fail" ? "fail" : i.count === "pass" ? "pass" : null, deliveryKg = num(i.deliveryKg);
  const problems: string[] = [];
  if (visual === "fail") problems.push("visual check failed"); if (count === "fail") problems.push("count does not match");
  if (deliveryKg && deliveryKg > 0 && Math.abs(qty - deliveryKg) / deliveryKg * 100 > tolPct) problems.push("weighed " + r2(qty) + " kg against " + r2(deliveryKg) + " kg on the delivery note");
  if (i.result === "quarantine") problems.push("sent to quarantine by the receiver");
  if (visual === null && count === null && !deliveryKg && !problems.length) return null;
  return { visual, count, deliveryKg: deliveryKg || null, result: problems.length ? "quarantine" : "pass", problems, note: text(i.note, 200) };
}

// Receive a delivery: one lot with its own label. Print as many copies as there are pallets or cartons.
router.post("/receive", stock, async (req, res) => {
  try {
    const b = req.body || {}; const who = actor(req);
    const m = (await query("SELECT code, name FROM ax_materials WHERE code = $1", [text(b.code, 60)]))[0]; if (!m) throw bad("Choose a material from the list. A new one can be added first.");
    const qty = num(b.qty); if (!qty || qty <= 0) throw bad("Enter the weight received in kg.");
    if (qty > 100000) throw bad("That is more than 100 000 kg in one lot. Check the weight.");
    const price = num(b.pricePerKg); if (price !== null && (price <= 0 || price > 100000)) throw bad("The price per kg must be more than 0 and less than R 100 000, or left empty.");
    const price2 = price ?? num(b.price); // "price" is accepted as well as "pricePerKg"
    if (price2 !== null && (price2 <= 0 || price2 > 100000)) throw bad("The price per kg must be more than 0 and less than R 100 000, or left empty.");
    const insp = inspect(b.inspection, qty, settingNum(await settings(), "weightTolerancePct", 1.5));
    const lot = await withTx((q: Q) => receiveLot(q, { code: m.code, qty, lot: b.lot, dyeLot: b.dyeLot, location: b.location, supplier: b.supplier, po: b.po, pricePerKg: price2, who, note: b.note, deliveryNote: b.deliveryNote, inspection: insp }));
    res.status(201).json({ id: lot.id, label: lot.label, code: m.code, name: m.name, qty, lot: lot.lot, status: lot.quarantine ? "quarantine" : "in_stock", problems: insp ? insp.problems : [] });
  } catch (e) { fail(res, e); }
});

// Issue to a job (or a machine). With no lot chosen the oldest lots go first, splitting across lots; never more than is on hand.
router.post("/issue", stock, async (req, res) => {
  try {
    const b = req.body || {}; const who = text(b.by, 80) || actor(req);
    const code = text(b.code, 60), qty = num(b.qty); if (!code || !qty || qty <= 0) throw bad("Choose the material and enter the kg.");
    const job = b.jobId ? (await query("SELECT id, no, order_id, machine FROM ax_jobs WHERE id = $1", [int(b.jobId)]))[0] : null; if (b.jobId && !job) throw missing("Job");
    const taken = await withTx(async (q: Q) => {
      if (b.lotId) { // a chosen lot that is on hold or in quarantine is refused with the reason, not just "none on hand"
        await assertNotHeld("lot", int(b.lotId), "That lot", q);
        if ((await q("SELECT 1 FROM ax_mat_lots WHERE id = $1 AND status = 'quarantine'", [int(b.lotId)])).length) throw Object.assign(new Error("That lot is in quarantine. A supervisor must release it first."), { status: 409 });
      }
      let lots = await q("SELECT id, label, dye_lot AS \"dyeLot\", qty::float AS qty FROM ax_mat_lots WHERE material_code = $1 AND status = 'in_stock' AND qty > 0 AND ($2::int IS NULL OR id = $2) AND ($3::text = '' OR dye_lot = $3) ORDER BY received_at, id FOR UPDATE", [code, b.lotId ? int(b.lotId) : null, text(b.dyeLot, 60)]);
      const held = await heldAmong("lot", lots.map((l: any) => l.id), q);
      if (b.lotId && held.has(int(b.lotId))) await assertNotHeld("lot", int(b.lotId), "That lot", q);
      for (let i = lots.length - 1; i >= 0; i--) if (held.has(lots[i].id)) lots.splice(i, 1); // lots on quality hold are never issued
      if (bool(b.oneDyeLot)) { // the whole amount from one dye lot: the oldest dye lot that has enough
        const groups = new Map<string, any[]>(); for (const l of lots) groups.set(l.dyeLot, [...(groups.get(l.dyeLot) || []), l]);
        const pick = [...groups.values()].find((g) => g.reduce((s, l) => s + l.qty, 0) + 1e-9 >= qty);
        if (!pick) throw bad("No single dye lot has " + r2(qty) + " kg of " + code + ". The largest has " + r2(Math.max(0, ...[...groups.values()].map((g) => g.reduce((s, l) => s + l.qty, 0)))) + " kg.");
        lots = pick;
      }
      const have = lots.reduce((s: number, l: any) => s + l.qty, 0);
      if (have + 1e-9 < qty) throw bad("Only " + r2(have) + " kg of " + code + " can be issued" + (b.lotId ? " from that lot" : " (lots on quality hold are left out)") + ".");
      let left = qty; const used: any[] = [];
      for (const l of lots) { if (left <= 1e-9) break; const t = Math.min(l.qty, left); left -= t;
        await q("UPDATE ax_mat_lots SET qty = qty - $2, status = CASE WHEN qty - $2 <= 0.0005 THEN 'empty' ELSE status END WHERE id = $1", [l.id, t]);
        await q("INSERT INTO ax_mat_txns (material_code, lot_id, kind, qty, job_id, order_id, machine, by, note) VALUES ($1,$2,'issue',$3,$4,$5,$6,$7,$8)", [code, l.id, -t, job ? job.id : null, job ? job.order_id : null, job ? job.machine : text(b.machine, 40), who, text(b.note, 200)]);
        used.push({ lot: l.label, dyeLot: l.dyeLot, kg: r2(t) }); }
      if (job) await event("material", who, qty + " kg of " + code + " issued to " + job.no, { orderId: job.order_id, jobId: job.id }, q);
      return used;
    });
    res.json({ ok: true, lots: taken });
  } catch (e) { fail(res, e); }
});
router.post("/return", stock, async (req, res) => {
  try {
    const b = req.body || {}; const who = text(b.by, 80) || actor(req);
    const qty = num(b.qty); if (!qty || qty <= 0) throw bad("Enter the kg returned.");
    const l = (await query("SELECT id, material_code, status FROM ax_mat_lots WHERE id = $1", [int(b.lotId)]))[0]; if (!l) throw bad("Choose the lot it came from.");
    await withTx(async (q: Q) => {
      await q("UPDATE ax_mat_lots SET qty = qty + $2, status = CASE WHEN status = 'quarantine' THEN status ELSE 'in_stock' END WHERE id = $1", [l.id, qty]);
      await q("INSERT INTO ax_mat_txns (material_code, lot_id, kind, qty, job_id, by, note) VALUES ($1,$2,'return',$3,$4,$5,$6)", [l.material_code, l.id, qty, b.jobId ? int(b.jobId) : null, who, text(b.note, 200)]);
    });
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
// A stock take: counts = [{ lotId, qty }]. The difference goes in the ledger as a count so nothing changes silently.
router.post("/count", stock, async (req, res) => {
  try {
    const who = actor(req); const counts: any[] = Array.isArray(req.body && req.body.counts) ? req.body.counts : [];
    if (!counts.length) throw bad("Enter at least one count.");
    const n = await withTx(async (q: Q) => {
      let changed = 0;
      for (const c of counts) { const qty = num(c.qty); if (qty === null || qty < 0) continue; const l = (await q("SELECT id, material_code, qty::float AS qty FROM ax_mat_lots WHERE id = $1 FOR UPDATE", [int(c.lotId)]))[0]; if (!l || Math.abs(l.qty - qty) < 0.0005) continue;
        await q("UPDATE ax_mat_lots SET qty = $2, status = CASE WHEN $2 <= 0.0005 THEN 'empty' WHEN status = 'quarantine' THEN status ELSE 'in_stock' END WHERE id = $1", [l.id, qty]);
        await q("INSERT INTO ax_mat_txns (material_code, lot_id, kind, qty, by, note) VALUES ($1,$2,'count',$3,$4,$5)", [l.material_code, l.id, qty - l.qty, who, "Counted " + qty + " kg, system had " + r2(l.qty)]); changed++; }
      return changed;
    });
    res.json({ ok: true, changed: n });
  } catch (e) { fail(res, e); }
});

// What a job needs against what is on hand and what has been issued, so the store can issue the right amount. Uses the BOM, else the set-up sheet's "yarn to issue".
router.get("/job/:id", view, async (req, res) => {
  try {
    const st = await settings(); const allow = settingNum(st, "yarnAllowancePct", 5);
    const j = (await query("SELECT id, no, product_code, metres, setup, coalesce(feeds_job, id) AS main FROM ax_jobs WHERE id = $1", [int(req.params.id)]))[0]; if (!j) throw missing("Job");
    const bom = await query(`SELECT b.material_code AS code, m.name, b.kg_per_100m::float AS per100, coalesce((SELECT sum(qty) FROM ax_mat_lots WHERE ax_mat_lots.material_code = b.material_code AND status = 'in_stock' AND ${NOT_HELD}),0)::float AS "onHand",
      (SELECT json_agg(json_build_object('dyeLot', d.dye_lot, 'kg', d.kg) ORDER BY d.dye_lot) FROM (SELECT dye_lot, round(sum(qty)::numeric, 1)::float AS kg FROM ax_mat_lots WHERE ax_mat_lots.material_code = b.material_code AND status = 'in_stock' AND qty > 0 AND ${NOT_HELD} GROUP BY dye_lot) d) AS "dyeLots",
      coalesce((SELECT -sum(qty) FROM ax_mat_txns t WHERE t.job_id IN (SELECT id FROM ax_jobs x WHERE x.id = $1 OR x.feeds_job = $1) AND t.material_code = b.material_code AND t.kind IN ('issue','return')),0)::float AS issued
      FROM ax_bom b JOIN ax_materials m ON m.code = b.material_code WHERE b.product_code = $2 ORDER BY 1`, [j.main, j.product_code]);
    const lines = bom.map((r: any) => { const need = yarnKg(Number(j.metres), r.per100 * 10, allow); return { code: r.code, name: r.name, needKg: r2(need), issuedKg: r2(r.issued), toIssueKg: r2(Math.max(0, need - r.issued)), onHand: r2(r.onHand), dyeLots: r.dyeLots || [], wastePct: allow, short: r.onHand + 1e-9 < Math.max(0, need - r.issued) }; });
    res.json({ job: j.no, metres: Number(j.metres), lines, hasBom: lines.length > 0, setupYarnKg: j.setup && j.setup.yarnKg ? Number(j.setup.yarnKg) : null });
  } catch (e) { fail(res, e); }
});

export default router;
