import { Router, type IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { nextDocNo } from "../lib/docNumbers";
import { stockState, metresFromKg, yarnKg } from "@workspace/production-calc/antex";
import { text, num, fail, bad, missing, int, bool, actor, event, settings, settingNum, r1, r2, type Q } from "./util";

// Raw materials: yarn, spandex, rubber and thread, in kilograms, by lot, with a ledger. Issued to a job, returned when left over, counted by lot.
// "Allocated" is what open jobs will need, worked out from the product's bill of materials (kg per 100 m). Without a BOM a product allocates nothing (and is named in the plan check). Mounted at /api/ax/materials.
const router: IRouter = Router();
const view = requirePerm("ax.view");
const stock = requirePerm("ax.stock");

// What the open jobs still need of each material: kg per 100 m x metres left (made so far taken off), plus the allowance for waste.
const NEED_SQL = `
SELECT b.material_code AS code, sum(b.kg_per_100m * greatest(0, j.metres - CASE WHEN j.status IN ('running','stopped') THEN j.produced_m ELSE 0 END) / 100 * (1 + $1::numeric / 100))::float AS kg
FROM ax_jobs j JOIN ax_bom b ON b.product_code = j.product_code WHERE j.kind = 'main' AND j.status IN ('queued','draft','planned','ready','running','stopped') GROUP BY b.material_code`;

router.get("/", view, async (req, res) => {
  try {
    const st = await settings(); const allow = settingNum(st, "yarnAllowancePct", 5);
    const where: string[] = ["m.active"]; const v: unknown[] = [allow];
    if (text(req.query.kind)) { v.push(text(req.query.kind, 20)); where.push("m.kind = $" + v.length); }
    if (text(req.query.q)) for (const w of text(req.query.q, 60).split(/\s+/).filter(Boolean).slice(0, 4)) { v.push("%" + w.replace(/[%_]/g, "") + "%"); where.push("(m.code ILIKE $" + v.length + " OR m.name ILIKE $" + v.length + ")"); }
    const rows = await query(`SELECT m.code, m.name, m.kind, m.unit, m.min_qty::float AS min, m.max_qty::float AS max, m.supplier, coalesce(l.onhand,0)::float AS "onHand", coalesce(l.lots,0)::int AS lots, coalesce(n.kg,0)::float AS needed,
      (SELECT max(at) FROM ax_mat_txns t WHERE t.material_code = m.code AND t.kind = 'issue') AS "lastIssue"
      FROM ax_materials m LEFT JOIN (SELECT material_code, sum(qty) AS onhand, count(*) FILTER (WHERE qty > 0) AS lots FROM ax_mat_lots WHERE status <> 'quarantine' GROUP BY material_code) l ON l.material_code = m.code
      LEFT JOIN (${NEED_SQL}) n ON n.code = m.code WHERE ${where.join(" AND ")}`, v);
    let out = rows.map((r: any) => { const available = r2(r.onHand - r.needed); return { ...r, onHand: r2(r.onHand), needed: r2(r.needed), available, state: stockState(available, r.min, r.max), reorderKg: r.max && available < (r.min || 0) ? r2(r.max - available) : r.min && available < r.min ? r2(r.min * 2 - available) : 0 }; });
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
    const rows = await query(`SELECT m.code, m.name, m.kind, n.kg::float AS needed, coalesce(l.onhand,0)::float AS "onHand",
      (SELECT json_agg(json_build_object('job', j.no, 'product', j.product_code, 'due', j.due, 'kg', round((b.kg_per_100m * j.metres / 100 * (1 + $1::numeric / 100))::numeric, 1)) ORDER BY j.due NULLS LAST) FROM ax_jobs j JOIN ax_bom b ON b.product_code = j.product_code AND b.material_code = m.code WHERE j.kind = 'main' AND j.status IN ('queued','draft','planned','ready','running','stopped')) AS jobs
      FROM (${NEED_SQL}) n JOIN ax_materials m ON m.code = n.code LEFT JOIN (SELECT material_code, sum(qty) AS onhand FROM ax_mat_lots WHERE status <> 'quarantine' GROUP BY material_code) l ON l.material_code = m.code WHERE n.kg > coalesce(l.onhand,0) ORDER BY (n.kg - coalesce(l.onhand,0)) DESC`, [allow]);
    const noBom = await query("SELECT j.product_code AS code, count(*)::int AS jobs FROM ax_jobs j WHERE j.kind = 'main' AND j.status IN ('queued','draft','planned','ready','running','stopped') AND NOT EXISTS (SELECT 1 FROM ax_bom b WHERE b.product_code = j.product_code) GROUP BY j.product_code ORDER BY 2 DESC LIMIT 50");
    res.json({ shortages: rows.map((r: any) => ({ ...r, short: r2(r.needed - r.onHand), needed: r2(r.needed), onHand: r2(r.onHand) })), unchecked: noBom, note: "Only products with a bill of materials can be checked. The others are listed so someone can fill them in." });
  } catch (e) { fail(res, e); }
});

// How much could be made from what is on hand, for each product that has a bill of materials (the limiting material and the metres). Whole product list when no q.
router.get("/capacity", view, async (req, res) => {
  try {
    const q = text(req.query.q, 60); const st = await settings(); const allow = settingNum(st, "yarnAllowancePct", 5);
    const rows = await query(`SELECT p.code, p.name, b.material_code AS mat, m.name AS "matName", b.kg_per_100m::float AS per100, coalesce(l.onhand,0)::float - coalesce(n.kg,0)::float AS free
      FROM ax_bom b JOIN ax_products p ON p.code = b.product_code JOIN ax_materials m ON m.code = b.material_code
      LEFT JOIN (SELECT material_code, sum(qty) AS onhand FROM ax_mat_lots WHERE status = 'in_stock' GROUP BY material_code) l ON l.material_code = b.material_code
      LEFT JOIN (${NEED_SQL}) n ON n.code = b.material_code
      WHERE $2::text = '' OR p.code ILIKE '%' || $2 || '%' OR p.name ILIKE '%' || $2 || '%'`, [allow, q]);
    const by = new Map<string, any>();
    for (const r of rows) { const m = metresFromKg(Math.max(0, r.free) / (1 + allow / 100), r.per100); const cur = by.get(r.code); if (!cur || m < cur.metres) by.set(r.code, { code: r.code, name: r.name, metres: Number.isFinite(m) ? Math.floor(m) : 0, limitedBy: r.mat, limitedByName: r.matName }); }
    res.json([...by.values()].sort((a, b) => a.metres - b.metres).slice(0, 200));
  } catch (e) { fail(res, e); }
});

router.get("/:code", view, async (req, res) => {
  try {
    const m = (await query("SELECT * FROM ax_materials WHERE code = $1", [req.params.code]))[0]; if (!m) throw missing("Material");
    const [lots, txns, uses] = await Promise.all([
      query("SELECT id, label, lot, qty::float AS qty, qty_in::float AS \"qtyIn\", location, supplier, po, status, received_at AS \"receivedAt\", received_by AS \"receivedBy\" FROM ax_mat_lots WHERE material_code = $1 ORDER BY (qty > 0) DESC, received_at", [m.code]),
      query("SELECT t.id, t.kind, t.qty::float AS qty, t.by, t.at, t.note, t.machine, j.no AS \"jobNo\", l.label FROM ax_mat_txns t LEFT JOIN ax_jobs j ON j.id = t.job_id LEFT JOIN ax_mat_lots l ON l.id = t.lot_id WHERE t.material_code = $1 ORDER BY t.at DESC LIMIT 100", [m.code]),
      query("SELECT b.product_code AS code, p.name, b.kg_per_100m::float AS \"kgPer100m\" FROM ax_bom b JOIN ax_products p ON p.code = b.product_code WHERE b.material_code = $1 ORDER BY 1 LIMIT 100", [m.code]),
    ]);
    res.json({ code: m.code, name: m.name, kind: m.kind, unit: m.unit, min: m.min_qty === null ? null : Number(m.min_qty), max: m.max_qty === null ? null : Number(m.max_qty), supplier: m.supplier, lots, txns, uses, onHand: r2(lots.filter((l: any) => l.status !== "quarantine").reduce((s: number, l: any) => s + l.qty, 0)) });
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

// Receive a delivery: one lot with its own label. Print as many copies as there are pallets or cartons.
router.post("/receive", stock, async (req, res) => {
  try {
    const b = req.body || {}; const who = actor(req);
    const m = (await query("SELECT code, name FROM ax_materials WHERE code = $1", [text(b.code, 60)]))[0]; if (!m) throw bad("Choose a material from the list. A new one can be added first.");
    const qty = num(b.qty); if (!qty || qty <= 0) throw bad("Enter the weight received in kg.");
    const lot = await withTx(async (q: Q) => {
      const label = await nextDocNo("RM", q, 6);
      const l = (await q("INSERT INTO ax_mat_lots (material_code, lot, label, qty_in, qty, location, supplier, po, received_by) VALUES ($1,$2,$3,$4,$4,$5,$6,$7,$8) RETURNING id, label", [m.code, text(b.lot, 60) || label, label, qty, text(b.location, 60) || "Raw store", text(b.supplier, 80), text(b.po, 60), who]))[0];
      await q("INSERT INTO ax_mat_txns (material_code, lot_id, kind, qty, by, note) VALUES ($1,$2,'receive',$3,$4,$5)", [m.code, l.id, qty, who, text(b.note, 200)]);
      await event("material", who, qty + " kg of " + m.code + " received (lot " + (text(b.lot, 60) || label) + ")", {}, q);
      return l;
    });
    res.status(201).json({ id: lot.id, label: lot.label, code: m.code, name: m.name, qty, lot: text(b.lot, 60) || lot.label });
  } catch (e) { fail(res, e); }
});

// Issue to a job (or a machine). With no lot chosen the oldest lots go first, splitting across lots; never more than is on hand.
router.post("/issue", stock, async (req, res) => {
  try {
    const b = req.body || {}; const who = text(b.by, 80) || actor(req);
    const code = text(b.code, 60), qty = num(b.qty); if (!code || !qty || qty <= 0) throw bad("Choose the material and enter the kg.");
    const job = b.jobId ? (await query("SELECT id, no, order_id, machine FROM ax_jobs WHERE id = $1", [int(b.jobId)]))[0] : null; if (b.jobId && !job) throw missing("Job");
    const taken = await withTx(async (q: Q) => {
      const lots = await q("SELECT id, label, qty::float AS qty FROM ax_mat_lots WHERE material_code = $1 AND status = 'in_stock' AND qty > 0 AND ($2::int IS NULL OR id = $2) ORDER BY received_at, id FOR UPDATE", [code, b.lotId ? int(b.lotId) : null]);
      const have = lots.reduce((s: number, l: any) => s + l.qty, 0);
      if (have + 1e-9 < qty) throw bad("Only " + r2(have) + " kg of " + code + " is on hand" + (b.lotId ? " in that lot" : "") + ".");
      let left = qty; const used: any[] = [];
      for (const l of lots) { if (left <= 1e-9) break; const t = Math.min(l.qty, left); left -= t;
        await q("UPDATE ax_mat_lots SET qty = qty - $2, status = CASE WHEN qty - $2 <= 0.0005 THEN 'empty' ELSE status END WHERE id = $1", [l.id, t]);
        await q("INSERT INTO ax_mat_txns (material_code, lot_id, kind, qty, job_id, order_id, machine, by, note) VALUES ($1,$2,'issue',$3,$4,$5,$6,$7,$8)", [code, l.id, -t, job ? job.id : null, job ? job.order_id : null, job ? job.machine : text(b.machine, 40), who, text(b.note, 200)]);
        used.push({ lot: l.label, kg: r2(t) }); }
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
      await q("UPDATE ax_mat_lots SET qty = qty + $2, status = 'in_stock' WHERE id = $1", [l.id, qty]);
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
        await q("UPDATE ax_mat_lots SET qty = $2, status = CASE WHEN $2 <= 0.0005 THEN 'empty' ELSE 'in_stock' END WHERE id = $1", [l.id, qty]);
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
    const j = (await query("SELECT id, no, product_code, metres, setup FROM ax_jobs WHERE id = $1", [int(req.params.id)]))[0]; if (!j) throw missing("Job");
    const bom = await query(`SELECT b.material_code AS code, m.name, b.kg_per_100m::float AS per100, coalesce((SELECT sum(qty) FROM ax_mat_lots l WHERE l.material_code = b.material_code AND l.status = 'in_stock'),0)::float AS "onHand",
      coalesce((SELECT -sum(qty) FROM ax_mat_txns t WHERE t.job_id = $1 AND t.material_code = b.material_code AND t.kind IN ('issue','return')),0)::float AS issued
      FROM ax_bom b JOIN ax_materials m ON m.code = b.material_code WHERE b.product_code = $2 ORDER BY 1`, [j.id, j.product_code]);
    const lines = bom.map((r: any) => { const need = yarnKg(Number(j.metres), r.per100 * 10, allow); return { code: r.code, name: r.name, needKg: r2(need), issuedKg: r2(r.issued), toIssueKg: r2(Math.max(0, need - r.issued)), onHand: r2(r.onHand), short: r.onHand + 1e-9 < Math.max(0, need - r.issued) }; });
    res.json({ job: j.no, lines, hasBom: lines.length > 0, setupYarnKg: j.setup && j.setup.yarnKg ? Number(j.setup.yarnKg) : null });
  } catch (e) { fail(res, e); }
});

export default router;
