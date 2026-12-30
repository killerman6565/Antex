import { Router, type IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { nextDocNo } from "../lib/docNumbers";
import { deliveryScore, saToday, addDays } from "@workspace/production-calc/antex";
import { text, num, fail, bad, missing, int, bool, actor, event, settings, settingNum, dayStr, r1, r2, type Q } from "./util";
import { receiveLot, inspect } from "./materials";

// Purchasing: suppliers, purchase orders (draft, sent, part received, received, cancelled), goods received against a PO, the supplier scorecard, price history,
// and the raw material stock take with supervisor approval. Mounted at /api/ax/purchasing.
const router: IRouter = Router();
const view = requirePerm("ax.view");
const stock = requirePerm("ax.stock");
const edit = requirePerm("ax.edit");
const sup = requirePerm("ax.plan"); // supervisors approve counts and release quarantine

// A question the person must answer (HTTP 409 with needsConfirm): the page asks and sends the request again with confirm: true.
const failC = (res: any, e: any) => { if (e && e.needsConfirm) { res.status(409).json({ error: e.message, message: e.message, needsConfirm: true }); return; } fail(res, e); };
const conflict = (msg: string, flag: string) => Object.assign(new Error(msg), { status: 409, needsConfirm: flag });

// ---------------------------------------------------------------- suppliers
router.get("/suppliers", view, async (_req, res) => {
  try {
    res.json(await query(`SELECT s.id, s.name, s.contact, s.phone, s.terms, s.lead_days AS "leadDays", s.rating, s.notes, s.active,
      (SELECT count(*)::int FROM ax_materials m WHERE m.supplier = s.name AND m.active) AS materials, (SELECT count(*)::int FROM ax_purchase_orders p WHERE p.supplier = s.name AND p.status IN ('sent','part')) AS "openPos"
      FROM ax_suppliers s ORDER BY s.active DESC, s.name`));
  } catch (e) { failC(res, e); }
});
const supplierFields = (b: any) => ({ contact: text(b.contact, 80), phone: text(b.phone, 40), terms: text(b.terms, 120), lead: b.leadDays === undefined || b.leadDays === "" ? null : int(b.leadDays, -1), rating: b.rating === undefined || b.rating === "" || b.rating === null ? null : int(b.rating, 0), notes: text(b.notes, 300) });
const checkSupplier = (f: ReturnType<typeof supplierFields>) => {
  if (f.lead !== null && (f.lead < 0 || f.lead > 365)) throw bad("The lead time is a number of days from 0 to 365.");
  if (f.rating !== null && (f.rating < 1 || f.rating > 5)) throw bad("The rating is from 1 to 5, or leave it empty.");
};
router.post("/suppliers", edit, async (req, res) => {
  try {
    const b = req.body || {}; const name = text(b.name, 80); if (!name) throw bad("A supplier name is required."); const f = supplierFields(b); checkSupplier(f);
    const r = await query("INSERT INTO ax_suppliers (name, contact, phone, terms, lead_days, rating, notes) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (name) DO NOTHING RETURNING id", [name, f.contact, f.phone, f.terms, f.lead ?? 14, f.rating, f.notes]);
    if (!r.length) throw bad("There is already a supplier called " + name + ".");
    res.status(201).json({ id: r[0].id });
  } catch (e) { failC(res, e); }
});
router.put("/suppliers/:id", edit, async (req, res) => {
  try {
    const b = req.body || {}; const f = supplierFields(b); checkSupplier(f);
    const r = await query(`UPDATE ax_suppliers SET name = coalesce(nullif($2,''), name), contact = CASE WHEN $3::boolean THEN $4 ELSE contact END, phone = CASE WHEN $5::boolean THEN $6 ELSE phone END, terms = CASE WHEN $7::boolean THEN $8 ELSE terms END,
      lead_days = coalesce($9, lead_days), rating = CASE WHEN $10::boolean THEN $11 ELSE rating END, notes = CASE WHEN $12::boolean THEN $13 ELSE notes END, active = coalesce($14, active) WHERE id = $1 RETURNING id`,
      [int(req.params.id), text(b.name, 80), "contact" in b, f.contact, "phone" in b, f.phone, "terms" in b, f.terms, f.lead, "rating" in b, f.rating, "notes" in b, f.notes, "active" in b ? bool(b.active) : null]);
    if (!r.length) throw missing("Supplier");
    res.json({ ok: true });
  } catch (e) { failC(res, e); }
});

// ---------------------------------------------------------------- purchase orders
const poRow = `SELECT p.id, p.no, p.supplier, p.status, p.expected, p.notes, p.created_by AS "createdBy", p.created_at AS "createdAt", p.sent_at AS "sentAt", p.closed_at AS "closedAt",
  (SELECT count(*)::int FROM ax_po_lines l WHERE l.po_id = p.id) AS lines, (SELECT coalesce(sum(qty_kg),0)::float FROM ax_po_lines l WHERE l.po_id = p.id) AS "orderedKg", (SELECT coalesce(sum(received_kg),0)::float FROM ax_po_lines l WHERE l.po_id = p.id) AS "receivedKg",
  (SELECT coalesce(sum(qty_kg * price_per_kg),0)::float FROM ax_po_lines l WHERE l.po_id = p.id) AS value, (SELECT count(*)::int FROM ax_po_lines l WHERE l.po_id = p.id AND l.price_per_kg IS NULL) AS "unpriced"
  FROM ax_purchase_orders p`;
router.get("/pos", view, async (req, res) => {
  try {
    const st = text(req.query.status, 12); const open = st === "open";
    res.json(await query(poRow + ` WHERE ($1 = '' OR p.status = $1) AND ($2 = false OR p.status IN ('draft','sent','part')) AND ($3 = '' OR p.supplier = $3) ORDER BY p.id DESC LIMIT 200`, [open ? "" : st, open, text(req.query.supplier, 80)]));
  } catch (e) { failC(res, e); }
});
async function poDetail(id: number) {
  const p = (await query(poRow + " WHERE p.id = $1", [id]))[0]; if (!p) throw missing("Purchase order");
  const lines = await query(`SELECT l.id, l.material_code AS code, m.name, l.qty_kg::float AS kg, l.price_per_kg::float AS price, l.received_kg::float AS "receivedKg" FROM ax_po_lines l LEFT JOIN ax_materials m ON m.code = l.material_code WHERE l.po_id = $1 ORDER BY l.id`, [id]);
  const receipts = await query(`SELECT r.id, r.line_id AS "lineId", r.kg::float AS kg, r.received_at AS "receivedAt", r.by, l.label, l.lot, l.dye_lot AS "dyeLot", l.inspection AS "lotInsp" FROM ax_po_receipts r LEFT JOIN ax_mat_lots l ON l.id = r.lot_id WHERE r.po_id = $1 ORDER BY r.id`, [id]);
  const s = (await query("SELECT contact, phone, terms, lead_days AS \"leadDays\" FROM ax_suppliers WHERE name = $1", [p.supplier]))[0] || null;
  return { ...p, lineList: lines, receipts, supplierInfo: s };
}
router.get("/pos/:id", view, async (req, res) => { try { res.json(await poDetail(int(req.params.id))); } catch (e) { failC(res, e); } });

type Line = { code: string; kg: number; price: number | null };
async function cleanLines(raw: any, q: Q): Promise<Line[]> {
  const lines: Line[] = (Array.isArray(raw) ? raw : []).map((l: any) => ({ code: text(l && l.code, 60), kg: num(l && l.kg) as number, price: l && l.price !== undefined && l.price !== null && l.price !== "" ? num(l.price) : null }));
  if (!lines.length) throw bad("Add at least one line.");
  if (lines.length > 100) throw bad("A purchase order can have at most 100 lines.");
  const seen = new Set<string>();
  for (const l of lines) {
    if (!l.code) throw bad("Every line needs a material."); if (!(l.kg > 0) || l.kg > 100000) throw bad("Enter kg above 0 and up to 100 000 for " + l.code + ".");
    if (l.price !== null && (l.price <= 0 || l.price > 100000)) throw bad("The price for " + l.code + " must be more than 0, or left empty.");
    if (seen.has(l.code)) throw bad(l.code + " is on the order twice: combine the kg."); seen.add(l.code);
  }
  const have = await q("SELECT code, price_per_kg::float AS price FROM ax_materials WHERE code = ANY($1::text[])", [lines.map((l) => l.code)]);
  for (const l of lines) { const m = have.find((h: any) => h.code === l.code); if (!m) throw bad("Material " + l.code + " is not in the raw material list."); if (l.price === null && m.price) l.price = m.price; }
  return lines;
}
async function supplierName(name: unknown, q: Q) { // a supplier typed in for the first time is added, so an order never waits on set-up
  const n = text(name, 80); if (!n) throw bad("Choose the supplier.");
  await q("INSERT INTO ax_suppliers (name) VALUES ($1) ON CONFLICT (name) DO NOTHING", [n]); return n;
}
router.post("/pos", stock, async (req, res) => {
  try {
    const b = req.body || {}; const who = actor(req); const expected = b.expected ? dayStr(b.expected) : null; if (b.expected && !expected) throw bad("The expected date is not a date.");
    const id = await withTx(async (q: Q) => {
      const supplier = await supplierName(b.supplier, q); const lines = await cleanLines(b.lines, q);
      const no = await nextDocNo("AXPO", q, 5);
      const p = (await q("INSERT INTO ax_purchase_orders (no, supplier, expected, notes, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id", [no, supplier, expected, text(b.notes, 300), who]))[0];
      for (const l of lines) await q("INSERT INTO ax_po_lines (po_id, material_code, qty_kg, price_per_kg) VALUES ($1,$2,$3,$4)", [p.id, l.code, l.kg, l.price]);
      await event("purchasing", who, "Purchase order " + no + " drafted for " + supplier + " (" + lines.length + " lines)", {}, q);
      return p.id;
    });
    res.status(201).json(await poDetail(id));
  } catch (e) { failC(res, e); }
});
// From the reorder suggestions: lines = [{ code, kg }]. One draft order for each supplier the materials name; materials with no supplier are listed as skipped.
router.post("/pos/from-reorder", stock, async (req, res) => {
  try {
    const raw: any[] = Array.isArray(req.body && req.body.lines) ? req.body.lines : []; if (!raw.length) throw bad("Choose at least one material.");
    const who = actor(req); const mats = await query("SELECT code, supplier FROM ax_materials WHERE code = ANY($1::text[])", [raw.map((l) => text(l && l.code, 60))]);
    const by = new Map<string, any[]>(); const skipped: string[] = [];
    for (const l of raw) { const m = mats.find((x: any) => x.code === text(l && l.code, 60)); if (!m) throw bad("Material " + text(l && l.code, 60) + " is not in the raw material list."); if (!m.supplier) { skipped.push(m.code); continue; } by.set(m.supplier, [...(by.get(m.supplier) || []), { code: m.code, kg: l.kg }]); }
    const made: any[] = [];
    await withTx(async (q: Q) => {
      for (const [name, lines] of by) {
        await supplierName(name, q); const clean = await cleanLines(lines, q); const no = await nextDocNo("AXPO", q, 5);
        const p = (await q("INSERT INTO ax_purchase_orders (no, supplier, notes, created_by) VALUES ($1,$2,'From the reorder suggestions',$3) RETURNING id", [no, name, who]))[0];
        for (const l of clean) await q("INSERT INTO ax_po_lines (po_id, material_code, qty_kg, price_per_kg) VALUES ($1,$2,$3,$4)", [p.id, l.code, l.kg, l.price]);
        await event("purchasing", who, "Purchase order " + no + " drafted from reorder suggestions for " + name, {}, q); made.push({ id: p.id, no, supplier: name });
      }
    });
    res.status(201).json({ made, skipped });
  } catch (e) { failC(res, e); }
});
router.put("/pos/:id", stock, async (req, res) => {
  try {
    const b = req.body || {}; const expected = "expected" in b ? (b.expected ? dayStr(b.expected) : null) : undefined; if (b.expected && !expected) throw bad("The expected date is not a date.");
    await withTx(async (q: Q) => {
      const p = (await q("SELECT id, status FROM ax_purchase_orders WHERE id = $1 FOR UPDATE", [int(req.params.id)]))[0]; if (!p) throw missing("Purchase order");
      if (p.status !== "draft") throw bad("Only a draft can be changed. This order is " + p.status.replace("part", "part received") + ".");
      const supplier = b.supplier ? await supplierName(b.supplier, q) : null;
      await q("UPDATE ax_purchase_orders SET supplier = coalesce($2, supplier), expected = CASE WHEN $3::boolean THEN $4::date ELSE expected END, notes = coalesce($5, notes) WHERE id = $1", [p.id, supplier, expected !== undefined, expected ?? null, "notes" in b ? text(b.notes, 300) : null]);
      if (b.lines) { const lines = await cleanLines(b.lines, q); await q("DELETE FROM ax_po_lines WHERE po_id = $1", [p.id]); for (const l of lines) await q("INSERT INTO ax_po_lines (po_id, material_code, qty_kg, price_per_kg) VALUES ($1,$2,$3,$4)", [p.id, l.code, l.kg, l.price]); }
    });
    res.json(await poDetail(int(req.params.id)));
  } catch (e) { failC(res, e); }
});
router.post("/pos/:id/send", stock, async (req, res) => {
  try {
    const who = actor(req);
    await withTx(async (q: Q) => {
      const p = (await q("SELECT id, no, supplier, status FROM ax_purchase_orders WHERE id = $1 FOR UPDATE", [int(req.params.id)]))[0]; if (!p) throw missing("Purchase order");
      if (p.status !== "draft") throw bad("This order is already " + p.status.replace("part", "part received") + ".");
      if (!(await q("SELECT 1 FROM ax_po_lines WHERE po_id = $1", [p.id])).length) throw bad("The order has no lines.");
      const lead = (await q("SELECT lead_days FROM ax_suppliers WHERE name = $1", [p.supplier]))[0]; // expected date defaults to today plus the supplier's lead time
      await q("UPDATE ax_purchase_orders SET status = 'sent', sent_at = now(), expected = coalesce(expected, $2::date) WHERE id = $1", [p.id, addDays(saToday(), lead ? Number(lead.lead_days) : 14)]);
      await event("purchasing", who, "Purchase order " + p.no + " sent to " + p.supplier, {}, q);
    });
    res.json(await poDetail(int(req.params.id)));
  } catch (e) { failC(res, e); }
});
router.post("/pos/:id/cancel", stock, async (req, res) => {
  try {
    const who = actor(req);
    await withTx(async (q: Q) => {
      const p = (await q("SELECT id, no, status FROM ax_purchase_orders WHERE id = $1 FOR UPDATE", [int(req.params.id)]))[0]; if (!p) throw missing("Purchase order");
      if (p.status === "cancelled") throw bad("This order is already cancelled.");
      if (p.status === "part" || p.status === "received") throw bad("Goods have been received against this order, so it cannot be cancelled.");
      if (!bool(req.body && req.body.confirm)) throw conflict("Cancel purchase order " + p.no + "?", "confirm");
      await q("UPDATE ax_purchase_orders SET status = 'cancelled', closed_at = now() WHERE id = $1", [p.id]);
      await event("purchasing", who, "Purchase order " + p.no + " cancelled", {}, q);
    });
    res.json({ ok: true });
  } catch (e) { failC(res, e); }
});
// Goods received against a line: makes a lot (the same code as the plain receive), with dye lot, delivery note and the optional incoming inspection.
// More than 10% over what was ordered asks for a confirm first. The order becomes part received, then received when every line is in.
router.post("/pos/:id/receive", stock, async (req, res) => {
  try {
    const b = req.body || {}; const who = actor(req); const qty = num(b.qty); if (!qty || qty <= 0) throw bad("Enter the weight received in kg.");
    if (qty > 100000) throw bad("That is more than 100 000 kg in one lot. Check the weight.");
    const price = b.pricePerKg === undefined || b.pricePerKg === "" || b.pricePerKg === null ? null : num(b.pricePerKg); if (b.pricePerKg !== undefined && b.pricePerKg !== "" && b.pricePerKg !== null && (price === null || price <= 0 || price > 100000)) throw bad("The price per kg must be more than 0, or left empty.");
    const insp = inspect(b.inspection, qty, settingNum(await settings(), "weightTolerancePct", 1.5));
    const out = await withTx(async (q: Q) => {
      const p = (await q("SELECT id, no, supplier, status FROM ax_purchase_orders WHERE id = $1 FOR UPDATE", [int(req.params.id)]))[0]; if (!p) throw missing("Purchase order");
      if (p.status === "draft") throw bad("Send the order first, then receive against it."); if (p.status === "cancelled") throw bad("This order is cancelled.");
      const l = (await q("SELECT id, material_code, qty_kg::float AS kg, received_kg::float AS got, price_per_kg::float AS price FROM ax_po_lines WHERE id = $1 AND po_id = $2 FOR UPDATE", [int(b.lineId), p.id]))[0]; if (!l) throw bad("Choose the line that arrived.");
      if (l.got + qty > l.kg * 1.1 + 1e-9 && !bool(b.confirm)) throw conflict("That makes " + r2(l.got + qty) + " kg against " + r2(l.kg) + " kg ordered, more than 10% over. Receive it anyway?", "confirm");
      const lot = await receiveLot(q, { code: l.material_code, qty, lot: b.lot, dyeLot: b.dyeLot, location: b.location, supplier: p.supplier, po: p.no, poId: p.id, pricePerKg: price ?? l.price, who, note: b.note, deliveryNote: b.deliveryNote, inspection: insp });
      await q("UPDATE ax_po_lines SET received_kg = received_kg + $2 WHERE id = $1", [l.id, qty]);
      await q("INSERT INTO ax_po_receipts (po_id, line_id, lot_id, kg, by) VALUES ($1,$2,$3,$4,$5)", [p.id, l.id, lot.id, qty, who]);
      const open = (await q("SELECT count(*)::int AS n FROM ax_po_lines WHERE po_id = $1 AND received_kg < qty_kg * 0.98", [p.id]))[0].n;
      await q("UPDATE ax_purchase_orders SET status = $2, closed_at = CASE WHEN $2 = 'received' THEN now() ELSE NULL END WHERE id = $1", [p.id, open ? "part" : "received"]);
      return { ...lot, code: l.material_code as string, poStatus: open ? "part" : "received" };
    });
    res.status(201).json({ id: out.id, label: out.label, lot: out.lot, code: out.code, qty, poStatus: out.poStatus, quarantine: out.quarantine, problems: insp ? insp.problems : [] });
  } catch (e) { failC(res, e); }
});
// An order that will never arrive in full can be closed short: it then counts as received.
router.post("/pos/:id/close", stock, async (req, res) => {
  try {
    const who = actor(req);
    await withTx(async (q: Q) => {
      const p = (await q("SELECT id, no, status FROM ax_purchase_orders WHERE id = $1 FOR UPDATE", [int(req.params.id)]))[0]; if (!p) throw missing("Purchase order");
      if (p.status !== "part") throw bad("Only a part received order can be closed short.");
      await q("UPDATE ax_purchase_orders SET status = 'received', closed_at = now() WHERE id = $1", [p.id]); await event("purchasing", who, "Purchase order " + p.no + " closed short", {}, q);
    });
    res.json({ ok: true });
  } catch (e) { failC(res, e); }
});

// ---------------------------------------------------------------- scorecard, price history and lead times
router.get("/scorecard", view, async (req, res) => {
  try {
    const to = dayStr(req.query.to) || saToday(); const from = dayStr(req.query.from) || addDays(to, -179);
    const pos = await query(`SELECT p.id, p.no, p.supplier, to_char(p.expected, 'YYYY-MM-DD') AS expected, p.sent_at AS "sentAt", (SELECT coalesce(sum(qty_kg),0)::float FROM ax_po_lines l WHERE l.po_id = p.id) AS ordered
      FROM ax_purchase_orders p WHERE p.status IN ('sent','part','received') AND p.created_at >= $1::date::timestamp AT TIME ZONE 'Africa/Johannesburg' AND p.created_at < ($2::date + 1)::timestamp AT TIME ZONE 'Africa/Johannesburg'`, [from, to]);
    const rec = pos.length ? await query(`SELECT r.po_id, r.kg::float AS kg, to_char(r.received_at AT TIME ZONE 'Africa/Johannesburg', 'YYYY-MM-DD') AS day, l.inspection AS "lotInsp" FROM ax_po_receipts r LEFT JOIN ax_mat_lots l ON l.id = r.lot_id WHERE r.po_id = ANY($1::int[]) ORDER BY r.id`, [pos.map((p: any) => p.id)]) : [];
    const sups = await query("SELECT name, lead_days AS \"leadDays\", rating FROM ax_suppliers");
    const by = new Map<string, any>();
    for (const p of pos) {
      const g = by.get(p.supplier) || { supplier: p.supplier, pos: 0, delivered: 0, onTime: 0, inFull: 0, receipts: 0, failed: 0, leadSum: 0, leadN: 0, daysLateSum: 0 }; by.set(p.supplier, g); g.pos++;
      const rs = rec.filter((r: any) => r.po_id === p.id); g.receipts += rs.length; g.failed += rs.filter((r: any) => r.lotInsp === "fail").length;
      if (!rs.length) continue;
      const got = rs.reduce((s: number, r: any) => s + r.kg, 0);
      // on time is judged on the first delivery of each order, in full on everything received against it
      const first = deliveryScore(p.expected, rs[0].day, p.ordered, got); g.delivered++; g.onTime += first.onTime ? 1 : 0; g.inFull += first.inFull ? 1 : 0; g.daysLateSum += first.daysLate;
      if (p.sentAt) { g.leadSum += Math.max(0, Math.round((new Date(rs[0].day + "T12:00:00Z").getTime() - new Date(p.sentAt).getTime()) / 86400000)); g.leadN++; }
    }
    const rows = [...by.values()].map((g) => { const s = sups.find((x: any) => x.name === g.supplier); return { supplier: g.supplier, rating: s ? s.rating : null, pos: g.pos, delivered: g.delivered, onTimePct: g.delivered ? Math.round((g.onTime / g.delivered) * 100) : null, quantityAccuracyPct: g.delivered ? Math.round((g.inFull / g.delivered) * 100) : null, avgDaysLate: g.delivered ? r1(g.daysLateSum / g.delivered) : null, receipts: g.receipts, inspectionFails: g.failed, leadDaysSet: s ? s.leadDays : null, leadDaysMeasured: g.leadN ? r1(g.leadSum / g.leadN) : null }; }).sort((a, b) => (a.onTimePct ?? 101) - (b.onTimePct ?? 101));
    res.json({ from, to, rows, note: "On time is the first delivery against each order compared with its expected date. Quantity accuracy is orders that arrived at 98% or more of what was ordered. Measured lead time is days from sending the order to the first delivery." });
  } catch (e) { failC(res, e); }
});
router.get("/price-history", requirePerm("ax.money"), async (req, res) => {
  try {
    const code = text(req.query.code, 60); if (!code) throw bad("Choose a material.");
    const [prices, lots] = await Promise.all([
      query("SELECT price_per_kg::float AS price, source, to_char(effective_from, 'YYYY-MM-DD') AS \"effectiveFrom\", at, by, note FROM ax_material_prices WHERE material_code = $1 ORDER BY effective_from DESC, id DESC LIMIT 100", [code]),
      query("SELECT l.price_per_kg::float AS price, l.supplier, l.received_at AS at, l.lot, l.qty_in::float AS kg FROM ax_mat_lots l WHERE l.material_code = $1 AND l.price_per_kg IS NOT NULL ORDER BY l.received_at DESC LIMIT 100", [code]),
    ]);
    res.json({ code, prices, paid: lots });
  } catch (e) { failC(res, e); }
});

// ---------------------------------------------------------------- stock take with approval (raw materials)
// A sheet lists the lots in a location (or all) with what the system expects. Counting writes only on the sheet. Nothing changes in stock until a supervisor approves.
const takeRow = `SELECT t.id, t.no, t.status, t.scope, t.note, t.created_by AS "createdBy", t.created_at AS "createdAt", t.submitted_by AS "submittedBy", t.submitted_at AS "submittedAt", t.decided_by AS "decidedBy", t.decided_at AS "decidedAt", t.decision_note AS "decisionNote",
  (SELECT count(*)::int FROM ax_stock_take_lines l WHERE l.take_id = t.id) AS lines, (SELECT count(*)::int FROM ax_stock_take_lines l WHERE l.take_id = t.id AND l.counted_kg IS NOT NULL) AS counted,
  (SELECT count(*)::int FROM ax_stock_take_lines l WHERE l.take_id = t.id AND l.counted_kg IS NOT NULL AND abs(l.counted_kg - l.expected_kg) >= 0.0005) AS differences FROM ax_stock_takes t`;
router.get("/stocktakes", view, async (_req, res) => { try { res.json(await query(takeRow + " ORDER BY t.id DESC LIMIT 100")); } catch (e) { failC(res, e); } });
router.get("/stocktakes/:id", view, async (req, res) => {
  try {
    const t = (await query(takeRow + " WHERE t.id = $1", [int(req.params.id)]))[0]; if (!t) throw missing("Stock take");
    const lines = await query(`SELECT l.id, l.lot_id AS "lotId", l.material_code AS code, m.name, l.label, l.lot, ml.dye_lot AS "dyeLot", l.location, l.expected_kg::float AS expected, l.counted_kg::float AS counted, l.counted_by AS "countedBy", ml.qty::float AS "nowKg",
      CASE WHEN l.counted_kg IS NULL THEN NULL ELSE (l.counted_kg - l.expected_kg)::float END AS variance, coalesce(m.price_per_kg, 0)::float AS price
      FROM ax_stock_take_lines l LEFT JOIN ax_materials m ON m.code = l.material_code LEFT JOIN ax_mat_lots ml ON ml.id = l.lot_id WHERE l.take_id = $1 ORDER BY l.location, l.material_code, l.lot`, [t.id]);
    res.json({ ...t, lineList: lines });
  } catch (e) { failC(res, e); }
});
router.post("/stocktakes", stock, async (req, res) => {
  try {
    const b = req.body || {}; const who = actor(req); const loc = text(b.location, 60), kind = text(b.kind, 20), code = text(b.code, 60);
    const id = await withTx(async (q: Q) => {
      const lots = await q("SELECT id, material_code, label, lot, location, qty::float AS qty FROM ax_mat_lots l WHERE l.qty > 0 AND l.status IN ('in_stock','quarantine') AND ($1 = '' OR l.location = $1) AND ($2 = '' OR l.material_code = $2) AND ($3 = '' OR EXISTS (SELECT 1 FROM ax_materials m WHERE m.code = l.material_code AND m.kind = $3)) ORDER BY l.location, l.material_code LIMIT 2000", [loc, code, kind]);
      if (!lots.length) throw bad("There are no lots to count" + (loc ? " in " + loc : "") + ".");
      const no = await nextDocNo("AXST", q, 5);
      const t = (await q("INSERT INTO ax_stock_takes (no, scope, note, created_by) VALUES ($1,$2,$3,$4) RETURNING id", [no, [loc || "All locations", kind, code].filter(Boolean).join(", "), text(b.note, 200), who]))[0];
      for (const l of lots) await q("INSERT INTO ax_stock_take_lines (take_id, lot_id, material_code, label, lot, location, expected_kg) VALUES ($1,$2,$3,$4,$5,$6,$7)", [t.id, l.id, l.material_code, l.label, l.lot, l.location, l.qty]);
      await event("stocktake", who, "Stock take " + no + " started with " + lots.length + " lots", {}, q);
      return t.id;
    });
    res.status(201).json({ id });
  } catch (e) { failC(res, e); }
});
// Save counts: counts = [{ lineId, countedKg }] (empty clears a count). Only while the sheet is open.
router.put("/stocktakes/:id/counts", stock, async (req, res) => {
  try {
    const who = actor(req); const counts: any[] = Array.isArray(req.body && req.body.counts) ? req.body.counts : []; if (!counts.length) throw bad("Enter at least one count.");
    await withTx(async (q: Q) => {
      const t = (await q("SELECT id, status FROM ax_stock_takes WHERE id = $1 FOR UPDATE", [int(req.params.id)]))[0]; if (!t) throw missing("Stock take");
      if (t.status !== "open") throw bad("This count is " + t.status + " and can no longer be changed.");
      for (const c of counts) {
        const kg = c.countedKg === null || c.countedKg === "" || c.countedKg === undefined ? null : num(c.countedKg); if (kg !== null && (kg < 0 || kg > 1000000)) throw bad("A count is kg from 0 up.");
        await q("UPDATE ax_stock_take_lines SET counted_kg = $3, counted_by = CASE WHEN $3::numeric IS NULL THEN '' ELSE $4::text END WHERE id = $2 AND take_id = $1", [t.id, int(c.lineId), kg, who]);
      }
    });
    res.json({ ok: true });
  } catch (e) { failC(res, e); }
});
router.post("/stocktakes/:id/submit", stock, async (req, res) => {
  try {
    const who = actor(req);
    await withTx(async (q: Q) => {
      const t = (await q("SELECT id, no, status FROM ax_stock_takes WHERE id = $1 FOR UPDATE", [int(req.params.id)]))[0]; if (!t) throw missing("Stock take");
      if (t.status !== "open") throw bad("This count is already " + t.status + ".");
      const c = (await q("SELECT count(*)::int AS n, count(counted_kg)::int AS done FROM ax_stock_take_lines WHERE take_id = $1", [t.id]))[0];
      if (!c.done) throw bad("Count at least one lot first.");
      if (c.done < c.n && !bool(req.body && req.body.confirm)) throw conflict((c.n - c.done) + " lot" + (c.n - c.done === 1 ? " is" : "s are") + " not counted and will stay as they are. Send it for approval anyway?", "confirm");
      await q("UPDATE ax_stock_takes SET status = 'submitted', submitted_by = $2, submitted_at = now() WHERE id = $1", [t.id, who]); await event("stocktake", who, "Stock take " + t.no + " sent for approval", {}, q);
    });
    res.json({ ok: true });
  } catch (e) { failC(res, e); }
});
// A supervisor approves: each counted lot is adjusted by (counted - expected), applied to what is there now, and written to the ledger as a count.
router.post("/stocktakes/:id/approve", sup, async (req, res) => {
  try {
    const who = actor(req); const b = req.body || {};
    const done = await withTx(async (q: Q) => {
      const t = (await q("SELECT id, no, status, submitted_by FROM ax_stock_takes WHERE id = $1 FOR UPDATE", [int(req.params.id)]))[0]; if (!t) throw missing("Stock take");
      if (t.status !== "submitted") throw bad("Only a count that was sent for approval can be approved. This one is " + t.status + ".");
      if (t.submitted_by && t.submitted_by === who && !bool(b.confirm)) throw conflict("You counted this yourself. A second person should approve it. Approve it anyway?", "confirm");
      const lines = await q("SELECT l.id, l.lot_id, l.material_code, l.expected_kg::float AS expected, l.counted_kg::float AS counted FROM ax_stock_take_lines l WHERE l.take_id = $1 AND l.counted_kg IS NOT NULL", [t.id]);
      let changed = 0, net = 0;
      for (const l of lines) {
        const diff = l.counted - l.expected; if (Math.abs(diff) < 0.0005) continue;
        const lot = (await q("SELECT qty::float AS qty FROM ax_mat_lots WHERE id = $1 FOR UPDATE", [l.lot_id]))[0]; if (!lot) continue;
        const next = Math.max(0, lot.qty + diff); const applied = next - lot.qty;
        await q("UPDATE ax_mat_lots SET qty = $2, status = CASE WHEN $2 <= 0.0005 THEN 'empty' WHEN status = 'empty' THEN 'in_stock' ELSE status END WHERE id = $1", [l.lot_id, next]);
        await q("INSERT INTO ax_mat_txns (material_code, lot_id, kind, qty, by, note) VALUES ($1,$2,'count',$3,$4,$5)", [l.material_code, l.lot_id, applied, who, "Stock take " + t.no + ": counted " + r2(l.counted) + " kg, expected " + r2(l.expected) + " kg"]);
        changed++; net += applied;
      }
      await q("UPDATE ax_stock_takes SET status = 'approved', decided_by = $2, decided_at = now(), decision_note = $3 WHERE id = $1", [t.id, who, text(b.note, 200)]);
      await event("stocktake", who, "Stock take " + t.no + " approved: " + changed + " lots adjusted, net " + r2(net) + " kg", {}, q);
      return { changed, netKg: r2(net) };
    });
    res.json({ ok: true, ...done });
  } catch (e) { failC(res, e); }
});
// Send it back for a recount (reopens the sheet with a note). Nothing was posted.
router.post("/stocktakes/:id/reject", sup, async (req, res) => {
  try {
    const who = actor(req); const note = text(req.body && req.body.note, 200); if (!note) throw bad("Say why it is going back for a recount.");
    await withTx(async (q: Q) => {
      const t = (await q("SELECT id, no, status FROM ax_stock_takes WHERE id = $1 FOR UPDATE", [int(req.params.id)]))[0]; if (!t) throw missing("Stock take"); if (t.status !== "submitted") throw bad("Only a count that was sent for approval can be sent back.");
      await q("UPDATE ax_stock_takes SET status = 'open', decided_by = $2, decided_at = now(), decision_note = $3 WHERE id = $1", [t.id, who, note]); await event("stocktake", who, "Stock take " + t.no + " sent back: " + note, {}, q);
    });
    res.json({ ok: true });
  } catch (e) { failC(res, e); }
});
router.post("/stocktakes/:id/cancel", stock, async (req, res) => {
  try {
    const who = actor(req);
    await withTx(async (q: Q) => {
      const t = (await q("SELECT id, no, status FROM ax_stock_takes WHERE id = $1 FOR UPDATE", [int(req.params.id)]))[0]; if (!t) throw missing("Stock take"); if (!["open", "submitted"].includes(t.status)) throw bad("This count is already " + t.status + ".");
      if (!bool(req.body && req.body.confirm)) throw conflict("Cancel stock take " + t.no + "? The counts on it are lost.", "confirm");
      await q("UPDATE ax_stock_takes SET status = 'cancelled', decided_by = $2, decided_at = now() WHERE id = $1", [t.id, who]);
    });
    res.json({ ok: true });
  } catch (e) { failC(res, e); }
});

// ---------------------------------------------------------------- quarantine: lots from a failed incoming inspection, waiting for a supervisor
router.get("/quarantine", view, async (_req, res) => {
  try {
    res.json(await query(`SELECT l.id, l.material_code AS code, m.name, l.label, l.lot, l.dye_lot AS "dyeLot", l.qty::float AS qty, l.supplier, l.po, l.delivery_note AS "deliveryNote", l.inspection, l.inspection_detail AS "inspectionDetail", l.received_at AS "receivedAt",
      h.id AS "holdId", h.reason, h.held_at AS "heldAt" FROM ax_mat_lots l LEFT JOIN ax_materials m ON m.code = l.material_code LEFT JOIN ax_holds h ON h.target_kind = 'lot' AND h.target_id = l.id AND h.status = 'held' WHERE l.status = 'quarantine' AND l.qty > 0 ORDER BY l.received_at`));
  } catch (e) { failC(res, e); }
});
// decision: 'release' puts it in stock; 'return' sends it back to the supplier (the kg leave stock, the hold is closed as scrapped).
router.post("/quarantine/:id", sup, async (req, res) => {
  try {
    const who = actor(req); const decision = text(req.body && req.body.decision, 10); const note = text(req.body && req.body.note, 200);
    if (!["release", "return"].includes(decision)) throw bad("Choose release or return to supplier."); if (!note) throw bad("Write a short note saying why.");
    await withTx(async (q: Q) => {
      const l = (await q("SELECT id, material_code, label, qty::float AS qty, status FROM ax_mat_lots WHERE id = $1 FOR UPDATE", [int(req.params.id)]))[0]; if (!l) throw missing("Lot");
      if (l.status !== "quarantine") throw bad("That lot is not in quarantine.");
      await q("UPDATE ax_holds SET status = $2, released_by = $3, released_at = now(), release_note = $4 WHERE target_kind = 'lot' AND target_id = $1 AND status = 'held'", [l.id, decision === "release" ? "released" : "scrapped", who, note]);
      if (decision === "release") await q("UPDATE ax_mat_lots SET status = 'in_stock' WHERE id = $1", [l.id]);
      else { await q("UPDATE ax_mat_lots SET qty = 0, status = 'empty' WHERE id = $1", [l.id]); await q("INSERT INTO ax_mat_txns (material_code, lot_id, kind, qty, by, note) VALUES ($1,$2,'adjust',$3,$4,$5)", [l.material_code, l.id, -l.qty, who, "Returned to supplier: " + note]); }
      await event("material", who, "Lot " + l.label + (decision === "release" ? " released from quarantine: " : " returned to the supplier: ") + note, {}, q);
    });
    res.json({ ok: true });
  } catch (e) { failC(res, e); }
});

export default router;
