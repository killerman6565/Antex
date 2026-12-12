import { Router, type IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { audit } from "../lib/audit";
import { newId } from "../ref/store";
import { customerIdFor } from "../ref/resolve";

// Styles (product development): organisation lists, size scales, styles with colourways, BOM, specification, samples.
// Mounted at /api/plm. Reading needs styles.view, changing needs styles.edit (everyone passes in the demo).
const router: IRouter = Router();
const view = requirePerm("styles.view");
const edit = requirePerm("styles.edit");

const text = (v: unknown, n = 200) => String(v === undefined || v === null ? "" : v).trim().slice(0, n);
const num = (v: unknown): number | null => { if (v === null || v === undefined || v === "") return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const date = (v: unknown): string | null => { const s = text(v, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null; };
const fail = (res: any, e: any) => res.status(e && e.status ? e.status : 500).json({ error: e && e.message ? e.message : "Server error" });
const bad = (message: string) => Object.assign(new Error(message), { status: 400 });
const missing = (what: string) => Object.assign(new Error(what + " not found"), { status: 404 });

export const STYLE_STATUSES = ["development", "sampling", "fit_approved", "sealed", "adopted", "dropped"] as const;
export const SAMPLE_KINDS = ["proto", "fit", "pp", "seal"] as const;
export const SAMPLE_OUTCOMES = ["pending", "approved", "rejected"] as const;

// ---- Organisation lists: seasons, divisions, departments, categories ----

const LISTS: Record<string, { table: string; extra: string[] }> = {
  seasons: { table: "seasons", extra: ["starts", "ends"] },
  divisions: { table: "divisions", extra: [] },
  departments: { table: "departments", extra: ["division_id"] },
  categories: { table: "categories", extra: ["cp_template_id"] },
};
// A short code from a name: the first letter of each word and any numbers (Winter 2026 gives W2026, Golf tops gives GT); one word
// keeps its first eight letters. A clash adds a number at the end.
const codeOf = (name: string) => {
  const words = name.toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  const code = words.length > 1 ? words.map((w) => (/^\d/.test(w) ? w : w[0])).join("") : (words[0] || "X").slice(0, 8);
  return code.slice(0, 12) || "X";
};

router.get("/organisation", view, async (_req, res) => {
  try {
    const out: Record<string, any[]> = {};
    for (const [k, def] of Object.entries(LISTS)) out[k] = await query("SELECT * FROM " + def.table + " ORDER BY active DESC, name");
    out.sizeScales = await sizeScales();
    res.json(out);
  } catch (e) { fail(res, e); }
});

router.post("/organisation/:kind", edit, async (req, res) => {
  try {
    const def = LISTS[String(req.params.kind)];
    if (!def) throw missing("List");
    const name = text(req.body && req.body.name, 120);
    if (!name) throw bad("A name is required.");
    if ((await query("SELECT 1 FROM " + def.table + " WHERE lower(name) = lower($1)", [name])).length) throw bad("There is already an entry called " + name + ".");
    const given = text(req.body && req.body.code, 20).toUpperCase();
    const base = given || codeOf(name);
    const id = newId();
    const extras = def.extra.map((x) => (x === "starts" || x === "ends" ? date(req.body[x]) : x === "cp_template_id" ? num(req.body[x]) : text(req.body[x])));
    const cols = ["id", "code", "name", ...def.extra];
    // A code that was typed must be free; a made-up one gets a number added until it is.
    for (let i = 1; i <= (given ? 1 : 50); i++) {
      const code = i === 1 ? base : base + i;
      const rows = await query("INSERT INTO " + def.table + " (" + cols.join(",") + ") VALUES (" + cols.map((_, k) => "$" + (k + 1)).join(",") + ") ON CONFLICT DO NOTHING RETURNING *", [id, code, name, ...extras]);
      if (rows.length) { await audit(req, "create", def.table, id, null, rows[0]); res.status(201).json(rows[0]); return; }
    }
    throw bad("The code " + base + " is already used.");
  } catch (e) { fail(res, e); }
});

router.put("/organisation/:kind/:id", edit, async (req, res) => {
  try {
    const def = LISTS[String(req.params.kind)];
    if (!def) throw missing("List");
    const sets: string[] = [], vals: unknown[] = [String(req.params.id)];
    const b = req.body || {};
    const put = (col: string, v: unknown) => { vals.push(v); sets.push(col + " = $" + vals.length); };
    if (b.name !== undefined) { const n = text(b.name, 120); if (!n) throw bad("A name is required."); put("name", n); }
    if (b.code !== undefined) { const c = text(b.code, 20).toUpperCase(); if (!c) throw bad("A code is required."); put("code", c); }
    if (b.active !== undefined) put("active", b.active === true);
    for (const x of def.extra) if (b[x] !== undefined) put(x, x === "starts" || x === "ends" ? date(b[x]) : x === "cp_template_id" ? num(b[x]) : text(b[x]));
    if (!sets.length) throw bad("Nothing to change.");
    const rows = await query("UPDATE " + def.table + " SET " + sets.join(", ") + " WHERE id = $1 RETURNING *", vals);
    if (!rows.length) throw missing("Item");
    await audit(req, "update", def.table, String(req.params.id), null, rows[0]);
    res.json(rows[0]);
  } catch (e: any) { if (e && e.code === "23505") { res.status(400).json({ error: "That code or name is already used." }); return; } fail(res, e); }
});

// ---- Size scales ----

async function sizeScales() {
  const scales = await query("SELECT * FROM size_scales ORDER BY name");
  const sizes = await query("SELECT * FROM size_scale_sizes ORDER BY scale_id, position, size");
  return scales.map((s) => ({ id: s.id, name: s.name, sizes: sizes.filter((x) => x.scale_id === s.id).map((x) => x.size) }));
}
const cleanSizes = (v: unknown): string[] => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of Array.isArray(v) ? v : String(v || "").split(/[,\n]/)) { const s = text(raw, 20); if (s && !seen.has(s.toLowerCase())) { seen.add(s.toLowerCase()); out.push(s); } }
  return out;
};

router.get("/size-scales", view, async (_req, res) => { try { res.json(await sizeScales()); } catch (e) { fail(res, e); } });

router.post("/size-scales", edit, async (req, res) => {
  try {
    const name = text(req.body && req.body.name, 80);
    const sizes = cleanSizes(req.body && req.body.sizes);
    if (!name || !sizes.length) throw bad("A name and at least one size are required.");
    const id = newId();
    await withTx(async (q) => {
      await q("INSERT INTO size_scales (id, name) VALUES ($1, $2)", [id, name]);
      for (let i = 0; i < sizes.length; i++) await q("INSERT INTO size_scale_sizes (scale_id, size, position) VALUES ($1,$2,$3)", [id, sizes[i], i]);
    });
    res.status(201).json({ id, name, sizes });
  } catch (e: any) { if (e && e.code === "23505") { res.status(400).json({ error: "A size scale with that name already exists." }); return; } fail(res, e); }
});

router.put("/size-scales/:id", edit, async (req, res) => {
  try {
    const sizes = cleanSizes(req.body && req.body.sizes);
    const name = text(req.body && req.body.name, 80);
    await withTx(async (q) => {
      if (!(await q("SELECT 1 FROM size_scales WHERE id = $1", [String(req.params.id)])).length) throw missing("Size scale");
      if (name) await q("UPDATE size_scales SET name = $2 WHERE id = $1", [String(req.params.id), name]);
      if (sizes.length) {
        await q("DELETE FROM size_scale_sizes WHERE scale_id = $1", [String(req.params.id)]);
        for (let i = 0; i < sizes.length; i++) await q("INSERT INTO size_scale_sizes (scale_id, size, position) VALUES ($1,$2,$3)", [String(req.params.id), sizes[i], i]);
      }
    });
    res.json((await sizeScales()).find((s) => s.id === String(req.params.id)));
  } catch (e) { fail(res, e); }
});

// ---- Styles ----

const styleRow = (s: any) => ({
  id: s.id, styleNo: s.style_no, name: s.name, description: s.description,
  customer: { id: s.customer_id, name: s.customer_name || "" },
  garmentTypeId: s.garment_type_id, seasonId: s.season_id, divisionId: s.division_id, departmentId: s.department_id, categoryId: s.category_id, sizeScaleId: s.size_scale_id,
  seasonName: s.season_name || "", categoryName: s.category_name || "",
  smv: s.smv === null ? null : Number(s.smv), smvSource: s.smv_source, royalty: s.royalty, status: s.status, revision: s.revision, isRepeat: s.is_repeat,
  imagePath: s.image_path, notes: s.notes, spec: s.spec || {}, createdAt: s.created_at, updatedAt: s.updated_at,
});

router.get("/styles", view, async (req, res) => {
  try {
    const where: string[] = [], vals: unknown[] = [];
    const q = text(req.query.q, 80); if (q) { vals.push("%" + q.toLowerCase() + "%"); where.push("(lower(s.style_no) LIKE $" + vals.length + " OR lower(s.name) LIKE $" + vals.length + ")"); }
    for (const [param, col] of [["customerId", "s.customer_id"], ["status", "s.status"], ["seasonId", "s.season_id"], ["categoryId", "s.category_id"]] as const) {
      const v = text(req.query[param], 60); if (v) { vals.push(v); where.push(col + " = $" + vals.length); }
    }
    const rows = await query(
      "SELECT s.*, c.name AS customer_name, se.name AS season_name, ca.name AS category_name, " +
        "(SELECT count(*)::int FROM style_colourways w WHERE w.style_id = s.id AND w.active) AS colourways, " +
        "(SELECT count(*)::int FROM orders o WHERE o.style_id = s.id) AS jobs " +
        "FROM styles s LEFT JOIN customers c ON c.id = s.customer_id LEFT JOIN seasons se ON se.id = s.season_id LEFT JOIN categories ca ON ca.id = s.category_id " +
        (where.length ? "WHERE " + where.join(" AND ") : "") + " ORDER BY s.updated_at DESC, s.style_no",
      vals,
    );
    res.json(rows.map((r) => ({ ...styleRow(r), colourways: r.colourways, jobs: r.jobs })));
  } catch (e) { fail(res, e); }
});

async function loadStyle(id: string) {
  const rows = await query(
    "SELECT s.*, c.name AS customer_name, se.name AS season_name, ca.name AS category_name FROM styles s LEFT JOIN customers c ON c.id = s.customer_id LEFT JOIN seasons se ON se.id = s.season_id LEFT JOIN categories ca ON ca.id = s.category_id WHERE s.id = $1",
    [id],
  );
  if (!rows.length) return null;
  const colourways = await query("SELECT * FROM style_colourways WHERE style_id = $1 ORDER BY position, code", [id]);
  const boms = await query("SELECT * FROM style_boms WHERE style_id = $1 ORDER BY colourway_id, version DESC", [id]);
  const lines = boms.length ? await query("SELECT * FROM style_bom_lines WHERE bom_id = ANY($1::bigint[]) ORDER BY bom_id, position, id", [boms.map((b) => b.id)]) : [];
  const points = await query("SELECT * FROM style_spec_points WHERE style_id = $1 ORDER BY position, id", [id]);
  const values = points.length ? await query("SELECT * FROM style_spec_values WHERE spec_point_id = ANY($1::bigint[])", [points.map((p) => p.id)]) : [];
  const samples = await query("SELECT * FROM style_samples WHERE style_id = $1 ORDER BY kind, round, id", [id]);
  const jobs = await query("SELECT id, order_no, client, colour, ordered_quantity, delivery_date, status FROM orders WHERE style_id = $1 ORDER BY id DESC", [id]);
  const scale = rows[0].size_scale_id ? (await sizeScales()).find((s) => s.id === rows[0].size_scale_id) || null : null;
  const lineView = (l: any) => ({ id: Number(l.id), position: l.position, kind: l.kind, itemId: l.item_id, itemCode: l.item_code, description: l.description, colour: l.colour, consumption: Number(l.consumption), wastagePct: Number(l.wastage_pct), uom: l.uom, width: l.width, positionOn: l.position_on, instruction: l.instruction, unitCost: l.unit_cost === null ? null : Number(l.unit_cost), sizeBreaks: l.size_breaks || {} });
  return {
    ...styleRow(rows[0]),
    sizeScale: scale,
    colourways: colourways.map((c) => ({ id: c.id, code: c.code, name: c.name, imagePath: c.image_path, position: c.position, active: c.active })),
    boms: boms.map((b) => ({ id: Number(b.id), colourwayId: b.colourway_id, version: b.version, status: b.status, approvedBy: b.approved_by, approvedAt: b.approved_at, lines: lines.filter((l) => Number(l.bom_id) === Number(b.id)).map(lineView) })),
    specPoints: points.map((p) => ({ id: Number(p.id), code: p.code, name: p.name, toleranceMinus: Number(p.tolerance_minus), tolerancePlus: Number(p.tolerance_plus), position: p.position, values: Object.fromEntries(values.filter((v) => Number(v.spec_point_id) === Number(p.id)).map((v) => [v.size, v.value === null ? null : Number(v.value)])) })),
    samples: samples.map((x) => ({ id: Number(x.id), kind: x.kind, round: x.round, requestedAt: x.requested_at, sentAt: x.sent_at, outcome: x.outcome, comments: x.comments, photoPath: x.photo_path, byUser: x.by_user })),
    jobs: jobs.map((o) => ({ id: String(o.id), orderNo: o.order_no, client: o.client, colour: o.colour, ordered: o.ordered_quantity, deliveryDate: o.delivery_date, status: o.status })),
  };
}

router.get("/styles/:id", view, async (req, res) => {
  try { const s = await loadStyle(String(req.params.id)); if (!s) throw missing("Style"); res.json(s); } catch (e) { fail(res, e); }
});

/** A number that may be left empty (null) but is never negative. */
const nonNeg = (v: unknown, label: string): number | null => { const n = num(v); if (n !== null && n < 0) throw bad(label + " cannot be negative."); return n; };
const checkStatus = (v: unknown) => { const s = text(v, 30); if (!(STYLE_STATUSES as readonly string[]).includes(s)) throw bad("Unknown style status."); return s; };

router.post("/styles", edit, async (req, res) => {
  try {
    const b = req.body || {};
    const styleNo = text(b.styleNo, 60);
    if (!styleNo) throw bad("A style number is required.");
    const customerId = b.customerId ? text(b.customerId, 60) : b.customerName ? await customerIdFor(b.customerName) : "";
    const id = newId();
    const rows = await query(
      "INSERT INTO styles (id, style_no, name, description, customer_id, garment_type_id, season_id, division_id, department_id, category_id, size_scale_id, smv, smv_source, royalty, status, is_repeat, notes) " +
        "VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) ON CONFLICT DO NOTHING RETURNING id",
      [id, styleNo, text(b.name, 160) || styleNo, text(b.description, 1000), customerId, text(b.garmentTypeId, 60), text(b.seasonId, 60), text(b.divisionId, 60), text(b.departmentId, 60), text(b.categoryId, 60), text(b.sizeScaleId, 60),
        nonNeg(b.smv, "The SMV"), text(b.smvSource, 60), text(b.royalty, 60), b.status ? checkStatus(b.status) : "development", b.isRepeat === true, text(b.notes, 2000)],
    );
    if (!rows.length) throw bad("This customer already has a style " + styleNo + ".");
    await audit(req, "create", "style", id, null, { styleNo });
    res.status(201).json(await loadStyle(id));
  } catch (e) { fail(res, e); }
});

router.put("/styles/:id", edit, async (req, res) => {
  try {
    const b = req.body || {};
    const sets: string[] = ["updated_at = now()"], vals: unknown[] = [String(req.params.id)];
    const put = (col: string, v: unknown) => { vals.push(v); sets.push(col + " = $" + vals.length); };
    if (b.styleNo !== undefined) { const n = text(b.styleNo, 60); if (!n) throw bad("A style number is required."); put("style_no", n); }
    for (const [key, col, max] of [["name", "name", 160], ["description", "description", 1000], ["garmentTypeId", "garment_type_id", 60], ["seasonId", "season_id", 60], ["divisionId", "division_id", 60], ["departmentId", "department_id", 60], ["categoryId", "category_id", 60], ["sizeScaleId", "size_scale_id", 60], ["smvSource", "smv_source", 60], ["royalty", "royalty", 60], ["notes", "notes", 2000], ["imagePath", "image_path", 300]] as const) {
      if (b[key] !== undefined) put(col, text(b[key], max));
    }
    if (b.customerId !== undefined) put("customer_id", text(b.customerId, 60));
    if (b.smv !== undefined) put("smv", nonNeg(b.smv, "The SMV"));
    if (b.isRepeat !== undefined) put("is_repeat", b.isRepeat === true);
    if (b.status !== undefined) put("status", checkStatus(b.status));
    if (b.revision !== undefined) put("revision", Math.max(1, Math.round(Number(b.revision)) || 1));
    const rows = await query("UPDATE styles SET " + sets.join(", ") + " WHERE id = $1 RETURNING id, category_id", vals);
    if (!rows.length) throw missing("Style");
    // The jobs of this style follow its category, which decides their critical path template.
    if (b.categoryId !== undefined) await query("UPDATE orders SET category_id = NULLIF($2, '') WHERE style_id = $1", [String(req.params.id), rows[0].category_id]);
    await audit(req, "update", "style", String(req.params.id), null, b);
    res.json(await loadStyle(String(req.params.id)));
  } catch (e: any) { if (e && e.code === "23505") { res.status(400).json({ error: "This customer already has a style with that number." }); return; } fail(res, e); }
});

// ---- Colourways ----

router.post("/styles/:id/colourways", edit, async (req, res) => {
  try {
    const code = text(req.body && req.body.code, 40), name = text(req.body && req.body.name, 120) || code;
    if (!code) throw bad("A colour code or name is required.");
    if (!(await query("SELECT 1 FROM styles WHERE id = $1", [String(req.params.id)])).length) throw missing("Style");
    const pos = (await query("SELECT COALESCE(MAX(position), -1) + 1 AS p FROM style_colourways WHERE style_id = $1", [String(req.params.id)]))[0].p;
    const rows = await query("INSERT INTO style_colourways (id, style_id, code, name, position) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING *", [newId(), String(req.params.id), code, name, pos]);
    if (!rows.length) throw bad("This style already has the colour " + code + ".");
    res.status(201).json(rows[0]);
  } catch (e) { fail(res, e); }
});

router.put("/colourways/:id", edit, async (req, res) => {
  try {
    const b = req.body || {};
    const sets: string[] = [], vals: unknown[] = [String(req.params.id)];
    const put = (col: string, v: unknown) => { vals.push(v); sets.push(col + " = $" + vals.length); };
    if (b.code !== undefined) { const c = text(b.code, 40); if (!c) throw bad("A colour code is required."); put("code", c); }
    if (b.name !== undefined) put("name", text(b.name, 120));
    if (b.imagePath !== undefined) put("image_path", text(b.imagePath, 300));
    if (b.active !== undefined) put("active", b.active === true);
    if (!sets.length) throw bad("Nothing to change.");
    const rows = await query("UPDATE style_colourways SET " + sets.join(", ") + " WHERE id = $1 RETURNING *", vals);
    if (!rows.length) throw missing("Colour");
    res.json(rows[0]);
  } catch (e: any) { if (e && e.code === "23505") { res.status(400).json({ error: "This style already has that colour." }); return; } fail(res, e); }
});

// ---- BOM ----

// Replaces the lines of the style's BOM (or one colourway's BOM), making the BOM when there is none. Saving a BOM that was approved
// starts the next version as a draft, so an approved BOM is never changed in place.
router.put("/styles/:id/bom", edit, async (req, res) => {
  try {
    const b = req.body || {};
    const colourwayId = text(b.colourwayId, 60);
    const input: any[] = Array.isArray(b.lines) ? b.lines : [];
    if (!(await query("SELECT 1 FROM styles WHERE id = $1", [String(req.params.id)])).length) throw missing("Style");
    const bomId = await withTx(async (q) => {
      const cur = (await q("SELECT * FROM style_boms WHERE style_id = $1 AND colourway_id = $2 ORDER BY version DESC LIMIT 1 FOR UPDATE", [String(req.params.id), colourwayId]))[0];
      let id: number;
      if (!cur) id = Number((await q("INSERT INTO style_boms (style_id, colourway_id) VALUES ($1,$2) RETURNING id", [String(req.params.id), colourwayId]))[0].id);
      else if (cur.status === "approved") id = Number((await q("INSERT INTO style_boms (style_id, colourway_id, version) VALUES ($1,$2,$3) RETURNING id", [String(req.params.id), colourwayId, cur.version + 1]))[0].id);
      else id = Number(cur.id);
      await q("DELETE FROM style_bom_lines WHERE bom_id = $1", [id]);
      let pos = 0;
      for (const l of input) {
        const kind = ["fabric", "trim", "outwork", "packaging"].includes(text(l && l.kind, 20)) ? text(l.kind, 20) : "fabric";
        const description = text(l && l.description, 200), code = text(l && l.itemCode, 60);
        if (!description && !code) throw bad("Every BOM line needs a description or an item code.");
        await q(
          "INSERT INTO style_bom_lines (bom_id, position, kind, item_id, item_code, description, colour, consumption, wastage_pct, uom, width, position_on, instruction, unit_cost, size_breaks) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb)",
          [id, pos++, kind, text(l.itemId, 60), code, description, text(l.colour, 80), Math.max(0, num(l.consumption) ?? 0), Math.min(100, Math.max(0, num(l.wastagePct) ?? 0)), text(l.uom, 12) || "m", text(l.width, 30), text(l.positionOn, 80), text(l.instruction, 300), l.unitCost === "" ? null : nonNeg(l.unitCost, "The unit cost"), JSON.stringify(l.sizeBreaks && typeof l.sizeBreaks === "object" ? l.sizeBreaks : {})],
        );
      }
      return id;
    });
    await audit(req, "update", "style_bom", bomId, null, { style: String(req.params.id), lines: input.length });
    res.json(await loadStyle(String(req.params.id)));
  } catch (e) { fail(res, e); }
});

router.post("/styles/:id/bom/approve", edit, async (req, res) => {
  try {
    const colourwayId = text(req.body && req.body.colourwayId, 60);
    const who = text(req.body && req.body.by, 80) || "demo";
    const rows = await query(
      "UPDATE style_boms SET status = 'approved', approved_by = $3, approved_at = now() WHERE id = (SELECT id FROM style_boms WHERE style_id = $1 AND colourway_id = $2 ORDER BY version DESC LIMIT 1) AND status <> 'approved' RETURNING id",
      [String(req.params.id), colourwayId, who],
    );
    if (!rows.length) throw bad("There is no draft BOM to approve.");
    await audit(req, "approve", "style_bom", rows[0].id, null, { style: String(req.params.id) });
    res.json(await loadStyle(String(req.params.id)));
  } catch (e) { fail(res, e); }
});

// ---- Specification and grading ----

router.put("/styles/:id/spec", edit, async (req, res) => {
  try {
    const input: any[] = Array.isArray(req.body && req.body.points) ? req.body.points : [];
    if (!(await query("SELECT 1 FROM styles WHERE id = $1", [String(req.params.id)])).length) throw missing("Style");
    await withTx(async (q) => {
      const old = await q("SELECT id FROM style_spec_points WHERE style_id = $1", [String(req.params.id)]);
      if (old.length) await q("DELETE FROM style_spec_values WHERE spec_point_id = ANY($1::bigint[])", [old.map((o) => o.id)]);
      await q("DELETE FROM style_spec_points WHERE style_id = $1", [String(req.params.id)]);
      let pos = 0;
      for (const p of input) {
        const name = text(p && p.name, 120);
        if (!name) throw bad("Every point of measure needs a name.");
        const r = await q("INSERT INTO style_spec_points (style_id, code, name, tolerance_minus, tolerance_plus, position) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [String(req.params.id), text(p.code, 20), name, Math.abs(num(p.toleranceMinus) ?? 0), Math.abs(num(p.tolerancePlus) ?? 0), pos++]);
        for (const [size, v] of Object.entries(p.values && typeof p.values === "object" ? p.values : {})) {
          if (text(size, 20)) await q("INSERT INTO style_spec_values (spec_point_id, size, value) VALUES ($1,$2,$3)", [r[0].id, text(size, 20), num(v)]);
        }
      }
    });
    res.json(await loadStyle(String(req.params.id)));
  } catch (e) { fail(res, e); }
});

// ---- Samples and approvals ----

router.post("/styles/:id/samples", edit, async (req, res) => {
  try {
    const b = req.body || {};
    const kind = text(b.kind, 10) || "proto";
    if (!(SAMPLE_KINDS as readonly string[]).includes(kind)) throw bad("Unknown sample kind.");
    if (!(await query("SELECT 1 FROM styles WHERE id = $1", [String(req.params.id)])).length) throw missing("Style");
    const round = Math.max(1, Math.round(Number(b.round)) || (Number((await query("SELECT COALESCE(MAX(round), 0) AS r FROM style_samples WHERE style_id = $1 AND kind = $2", [String(req.params.id), kind]))[0].r) + 1));
    const rows = await query("INSERT INTO style_samples (style_id, kind, round, requested_at, sent_at, comments, by_user) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id", [String(req.params.id), kind, round, date(b.requestedAt), date(b.sentAt), text(b.comments, 1000), text(b.byUser, 80)]);
    await audit(req, "create", "style_sample", rows[0].id, null, { style: String(req.params.id), kind, round });
    res.status(201).json(await loadStyle(String(req.params.id)));
  } catch (e) { fail(res, e); }
});

router.put("/samples/:id", edit, async (req, res) => {
  try {
    const b = req.body || {};
    const sets: string[] = [], vals: unknown[] = [String(req.params.id)];
    const put = (col: string, v: unknown) => { vals.push(v); sets.push(col + " = $" + vals.length); };
    if (b.outcome !== undefined) { const o = text(b.outcome, 10); if (!(SAMPLE_OUTCOMES as readonly string[]).includes(o)) throw bad("Unknown outcome."); put("outcome", o); }
    if (b.requestedAt !== undefined) put("requested_at", date(b.requestedAt));
    if (b.sentAt !== undefined) put("sent_at", date(b.sentAt));
    if (b.comments !== undefined) put("comments", text(b.comments, 1000));
    if (b.photoPath !== undefined) put("photo_path", text(b.photoPath, 300));
    if (b.byUser !== undefined) put("by_user", text(b.byUser, 80));
    if (!sets.length) throw bad("Nothing to change.");
    const rows = await query("UPDATE style_samples SET " + sets.join(", ") + " WHERE id = $1 RETURNING style_id", vals);
    if (!rows.length) throw missing("Sample");
    res.json(await loadStyle(rows[0].style_id));
  } catch (e) { fail(res, e); }
});

// ---- Range plan: options planned against styles adopted ----

router.get("/range-plans", view, async (_req, res) => {
  try {
    res.json(await query(
      "SELECT r.*, c.name AS customer_name, s.name AS season_name, ca.name AS category_name, " +
        "(SELECT count(*)::int FROM styles x WHERE x.customer_id = r.customer_id AND x.season_id = r.season_id AND (r.category_id = '' OR x.category_id = r.category_id) AND x.status IN ('adopted','sealed')) AS adopted " +
        "FROM range_plans r LEFT JOIN customers c ON c.id = r.customer_id LEFT JOIN seasons s ON s.id = r.season_id LEFT JOIN categories ca ON ca.id = r.category_id ORDER BY r.id DESC",
    ));
  } catch (e) { fail(res, e); }
});

router.post("/range-plans", edit, async (req, res) => {
  try {
    const b = req.body || {};
    const rows = await query("INSERT INTO range_plans (customer_id, season_id, category_id, planned_options, price_band, channel, notes) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *", [text(b.customerId, 60), text(b.seasonId, 60), text(b.categoryId, 60), Math.max(0, Math.round(Number(b.plannedOptions)) || 0), text(b.priceBand, 60), text(b.channel, 60), text(b.notes, 500)]);
    res.status(201).json(rows[0]);
  } catch (e) { fail(res, e); }
});


// ---- The operation bulletin of a style (round R8) ----
// One list of operations, each with its standard seconds and the machine type it needs. The sum is the style's SMV (stored on the style as smv_source = bulletin), so costing, line targets and
// efficiency use one number. It also tells the line what it needs: the machines (checked against the asset register) and the skills (checked against the skills matrix).
async function bulletinOf(styleId: string) {
  const st = (await query("SELECT id, style_no, name, smv, smv_source, garment_type_id FROM styles WHERE id = $1", [styleId]))[0];
  if (!st) throw missing("Style");
  const ops = await query("SELECT * FROM style_operations WHERE style_id = $1 ORDER BY position, id", [styleId]);
  const refv = async (key: string) => { const r = (await query("SELECT data FROM ref_data WHERE key = $1", [key]))[0]; return r ? r.data : null; };
  const [types, skills, operators] = await Promise.all([refv("machineTypes"), refv("skills"), refv("operators")]);
  const tname: Record<string, string> = Object.fromEntries((Array.isArray(types) ? types : []).map((t: any) => [t.id, t.name]));
  const levels: Record<string, Record<string, number>> = (skills && skills.levels) || {};
  const active = (Array.isArray(operators) ? operators : []).filter((o: any) => o && o.active !== false);
  const assets = await query("SELECT machine_type_id, count(*) FILTER (WHERE status = 'in_service')::int AS usable, count(*)::int AS total FROM machines GROUP BY 1");
  const have = new Map(assets.map((a: any) => [a.machine_type_id, a]));
  const totalSeconds = ops.reduce((a: number, o: any) => a + Number(o.seconds), 0);
  const byType = new Map<string, { typeId: string; ops: number; seconds: number }>();
  for (const o of ops) { if (!o.machine_type_id) continue; const g = byType.get(o.machine_type_id) || { typeId: o.machine_type_id, ops: 0, seconds: 0 }; g.ops++; g.seconds += Number(o.seconds); byType.set(o.machine_type_id, g); }
  return {
    style: { id: st.id, styleNo: st.style_no, name: st.name, smv: st.smv === null ? null : Number(st.smv), smvSource: st.smv_source, garmentTypeId: st.garment_type_id },
    operations: ops.map((o: any) => {
      const capable = o.operation_id ? active.filter((p: any) => Number((levels[p.id] || {})[o.operation_id] || 0) >= Number(o.skill_level)).length : null;
      return { id: Number(o.id), position: o.position, name: o.name, operationId: o.operation_id, machineTypeId: o.machine_type_id, machineTypeName: tname[o.machine_type_id] || "", seconds: Number(o.seconds), minutes: Math.round((Number(o.seconds) / 60) * 1000) / 1000, skillLevel: o.skill_level,
        instruction: o.instruction, photoPath: o.photo_path, source: o.source, operatorsAbleToDoIt: capable, onlyOne: capable !== null && capable < 2 };
    }),
    totalSeconds, smvFromBulletin: Math.round((totalSeconds / 60) * 100) / 100,
    machinesNeeded: Array.from(byType.values()).map((g) => { const a: any = have.get(g.typeId); return { typeId: g.typeId, name: tname[g.typeId] || g.typeId, operations: g.ops, minutes: Math.round((g.seconds / 60) * 100) / 100, usable: a ? a.usable : 0, owned: a ? a.total : 0 }; }),
  };
}
router.get("/styles/:id/operations", view, async (req, res) => { try { res.json(await bulletinOf(text(req.params.id, 40))); } catch (e) { fail(res, e); } });
// The operations a garment type's benchmark time study has (robot time study, kept per garment type).
async function benchmarkFor(garmentTypeId: string): Promise<any[]> {
  const t = (await query("SELECT data FROM robot_takt LIMIT 1").catch(() => []))[0];
  const list = t && t.data && t.data.garments ? t.data.garments[garmentTypeId] : null;
  return Array.isArray(list) ? list : [];
}
router.post("/styles/:id/operations/from-benchmark", edit, async (req, res) => {
  try {
    const id = text(req.params.id, 40); const st = (await query("SELECT garment_type_id FROM styles WHERE id = $1", [id]))[0]; if (!st) throw missing("Style");
    if ((await query("SELECT 1 FROM style_operations WHERE style_id = $1 LIMIT 1", [id])).length && !(req.body && req.body.replace === true)) throw bad("This style already has operations. Say replace to start again from the benchmark.");
    const bm = await benchmarkFor(st.garment_type_id || "");
    if (!bm.length) throw bad("This garment type has no benchmark time study to copy. Add the operations by hand, or time the garment in Production, Takt times.");
    await withTx(async (q) => {
      await q("DELETE FROM style_operations WHERE style_id = $1", [id]);
      let i = 0;
      for (const o of bm) await q("INSERT INTO style_operations (style_id, position, name, operation_id, machine_type_id, seconds, source) VALUES ($1,$2,$3,$4,$5,$6,'benchmark')", [id, i++, text(o.name, 160), text(o.operationId, 40), text(o.machineTypeId, 60), Math.max(0, Number(o.seconds) || 0)]);
    });
    await syncSmv(id); await audit(req, "bulletin.copy", "style", id, null, { from: "benchmark", operations: bm.length });
    res.json(await bulletinOf(id));
  } catch (e) { fail(res, e); }
});
router.put("/styles/:id/operations", edit, async (req, res) => {
  try {
    const id = text(req.params.id, 40); if (!(await query("SELECT 1 FROM styles WHERE id = $1", [id])).length) throw missing("Style");
    const list = Array.isArray(req.body && req.body.operations) ? req.body.operations : null; if (!list) throw bad("A list of operations is needed.");
    if (list.length > 200) throw bad("A style can have at most 200 operations.");
    for (const o of list) { if (!text(o.name, 160)) throw bad("Every operation needs a name."); const s = Number(o.seconds); if (!Number.isFinite(s) || s < 0 || s > 36000) throw bad("Seconds for " + text(o.name, 60) + " must be a number from 0 to 36000."); }
    await withTx(async (q) => {
      await q("DELETE FROM style_operations WHERE style_id = $1", [id]);
      let i = 0;
      for (const o of list) await q("INSERT INTO style_operations (style_id, position, name, operation_id, machine_type_id, seconds, skill_level, instruction, photo_path, source) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
        [id, i++, text(o.name, 160), text(o.operationId, 40), text(o.machineTypeId, 60), Number(o.seconds), Math.min(4, Math.max(1, Math.round(Number(o.skillLevel)) || 3)), text(o.instruction, 1000), text(o.photoPath, 300), text(o.source, 20) || "manual"]);
    });
    await syncSmv(id); await audit(req, "bulletin.save", "style", id, null, { operations: list.length });
    res.json(await bulletinOf(id));
  } catch (e) { fail(res, e); }
});
// The style's SMV is the sum of its bulletin: written to the style so every reader sees one number.
async function syncSmv(styleId: string) {
  const r = (await query("SELECT COALESCE(SUM(seconds),0) AS s, count(*)::int AS n FROM style_operations WHERE style_id = $1", [styleId]))[0];
  if (r.n > 0) await query("UPDATE styles SET smv = $2, smv_source = 'bulletin', updated_at = now() WHERE id = $1", [styleId, Math.round((Number(r.s) / 60) * 100) / 100]);
}
// For the balance and set-up screens: the operations of the style a job is making, in the time study's own shape.
router.get("/bulletin/by-order/:orderId", view, async (req, res) => {
  try {
    const o = (await query("SELECT style_id FROM orders WHERE id = $1", [Number(req.params.orderId)]))[0];
    const ops = o && o.style_id ? await query("SELECT * FROM style_operations WHERE style_id = $1 ORDER BY position, id", [o.style_id]) : [];
    const st = o && o.style_id ? (await query("SELECT image_path, style_no FROM styles WHERE id = $1", [o.style_id]))[0] : null;
    const spec = o && o.style_id ? await query("SELECT code, name, tolerance_minus AS tol_minus, tolerance_plus AS tol_plus FROM style_spec_points WHERE style_id = $1 ORDER BY position LIMIT 20", [o.style_id]).catch(() => []) : [];
    res.json({ styleNo: st ? st.style_no : "", imagePath: st ? st.image_path : "", specPoints: spec.map((p: any) => ({ code: p.code, name: p.name, tolMinus: p.tol_minus, tolPlus: p.tol_plus })), styleId: o ? o.style_id : null, operations: ops.map((x: any) => ({ id: String(x.id), name: x.name, seconds: String(Number(x.seconds)), operationId: x.operation_id, machineTypeId: x.machine_type_id, skillLevel: x.skill_level, instruction: x.instruction })) });
  } catch (e) { fail(res, e); }
});

export default router;
