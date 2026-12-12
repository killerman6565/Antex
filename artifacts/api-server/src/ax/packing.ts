import { Router, type IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { nextDocNo } from "../lib/docNumbers";
import { targetGrossG, metresFromGross, weightCheck, stockState, saToday } from "@workspace/production-calc/antex";
import { text, num, fail, bad, missing, int, bool, actor, event, settings, settingNum, r1, type Q } from "./util";

// Packing and finished stock. The packer picks a line, says how it is packed, the scale checks the weight against metres x grams per metre + packaging, and one label is printed
// for each unit. Every unit has a unique barcode, so finished stock is one row per labelled spool, roll or box. Mounted at /api/ax/packing, /api/ax/units, /api/ax/dispatch and /api/ax/finished.
const router: IRouter = Router();
const view = requirePerm("ax.view");
const pack = requirePerm("ax.pack");
const stock = requirePerm("ax.stock");

const UNIT_COLS = "id, label, kind, product_code AS \"productCode\", product_name AS \"productName\", packaging, metres, gross_g AS \"grossG\", tare_g AS \"tareG\", net_g AS \"netG\", piece_weight_gpm AS \"pieceWeightGpm\", job_no AS \"jobNo\", order_id AS \"orderId\", line_id AS \"lineId\", order_no AS \"orderNo\", customer, machine, operator, packer, location, status, parent_id AS \"parentId\", dispatch_id AS \"dispatchId\", packed_at AS \"packedAt\", note";

// Lines with metres made and not yet packed, newest orders last. availableM = made - packed - packing rejects.
const READY_SQL = `
WITH made AS (SELECT line_id, sum(produced_m) AS m, max(machine) AS machine, string_agg(DISTINCT no, ', ') AS jobs, max(piece_weight_gpm) AS gpm FROM ax_jobs WHERE kind = 'main' AND status <> 'cancelled' GROUP BY line_id),
packed AS (SELECT line_id, sum(metres) AS m, count(*) AS n FROM ax_units WHERE kind = 'unit' AND status <> 'void' GROUP BY line_id),
rej AS (SELECT line_id, sum(metres) AS m FROM ax_rejects WHERE stage = 'packing' GROUP BY line_id)
SELECT l.id AS "lineId", o.id AS "orderId", o.no AS "orderNo", o.customer, o.due, o.stock_order AS "stockOrder", l.line_no AS "lineNo", l.product_code AS "productCode", l.product_name AS "productName", l.dept, l.qty AS "orderedM", l.unit,
  coalesce(made.m,0)::float AS "madeM", coalesce(packed.m,0)::float AS "packedM", coalesce(packed.n,0)::int AS "units", coalesce(rej.m,0)::float AS "rejectedM",
  greatest(0, coalesce(made.m,0) - coalesce(packed.m,0) - coalesce(rej.m,0))::float AS "availableM", made.machine, made.jobs,
  coalesce(l.piece_weight_gpm, made.gpm, p.piece_weight_gpm)::float AS "pieceWeightGpm", coalesce(nullif(l.packaging,''), p.packaging) AS packaging, p.box_qty AS "boxQty"
FROM ax_order_lines l JOIN ax_orders o ON o.id = l.order_id JOIN made ON made.line_id = l.id LEFT JOIN packed ON packed.line_id = l.id LEFT JOIN rej ON rej.line_id = l.id LEFT JOIN ax_products p ON p.code = l.product_code
WHERE NOT l.cancelled AND o.status <> 'cancelled'`;

router.get("/packing/ready", view, async (req, res) => {
  try {
    const dept = text(req.query.dept, 30), q = text(req.query.q, 60);
    const rows = await query("SELECT * FROM (" + READY_SQL + ") x WHERE (\"availableM\" > 0.0001" + (text(req.query.all) === "1" ? " OR true" : "") + ") AND ($1::text = '' OR dept = $1) AND ($2::text = '' OR \"orderNo\" ILIKE '%' || $2 || '%' OR customer ILIKE '%' || $2 || '%' OR \"productCode\" ILIKE '%' || $2 || '%') ORDER BY due NULLS LAST, \"orderNo\", \"lineNo\" LIMIT 300", [dept, q]);
    const tares = await query("SELECT key, name, tare_g AS \"tareG\", default_m AS \"defaultM\", can_hold AS \"canHold\" FROM ax_packaging ORDER BY sort");
    res.json({ lines: rows, packaging: tares });
  } catch (e) { fail(res, e); }
});

// The scale: what a unit of this size should weigh, what a reading means in metres, and whether a reading is within tolerance. No data is saved.
router.post("/packing/calc", view, async (req, res) => {
  try {
    const b = req.body || {}; const st = await settings(); const tol = settingNum(st, "weightTolerancePct", 1.5);
    const gpm = num(b.pieceWeightGpm); const tare = num(b.tareG) ?? 0;
    if (!gpm || gpm <= 0) throw bad("This product has no weight per metre yet. Enter a sample weight first.");
    const out: Record<string, unknown> = { pieceWeightGpm: gpm, tareG: tare, toleranceG: 0 };
    const m = num(b.metres);
    if (m && m > 0) { const t = targetGrossG(m, gpm, tare); out.targetGrossG = Math.round(t * 10) / 10; out.toleranceG = Math.round(((m * gpm) * tol) / 100 * 10) / 10; if (num(b.grossG) !== null) out.check = weightCheck(num(b.grossG), m, gpm, tare, tol); }
    if (num(b.grossG) !== null && !(m && m > 0)) out.metres = Math.round(metresFromGross(num(b.grossG)!, tare, gpm) * 10) / 10;
    res.json(out);
  } catch (e) { fail(res, e); }
});

// Make units. "metres" packs that many metres in each unit; "grossG" without metres counts by weight (the metres come from the scale). copies = how many identical units.
router.post("/packing/units", pack, async (req, res) => {
  try {
    const b = req.body || {}; const who = text(b.packer, 80) || actor(req); const st = await settings();
    const ln = (await query("SELECT * FROM (" + READY_SQL + ") x WHERE \"lineId\" = $1", [int(b.lineId)]))[0]; if (!ln) throw bad("Nothing has been made on that line yet.");
    const pk = (await query("SELECT * FROM ax_packaging WHERE key = $1", [text(b.packaging, 30) || ln.packaging]))[0]; if (!pk) throw bad("Choose how it is packed.");
    const gpm = num(b.pieceWeightGpm) ?? ln.pieceWeightGpm; const tare = num(b.tareG) ?? Number(pk.tare_g);
    const copies = Math.max(1, Math.min(200, int(b.copies, 1)));
    const gross = num(b.grossG); let metres = num(b.metres);
    if (!metres || metres <= 0) { if (gross && gpm) metres = Math.round(metresFromGross(gross, tare, gpm) * 10) / 10; }
    if (!metres || metres <= 0) throw bad("Enter the metres in each unit, or weigh it.");
    if (!gpm || gpm <= 0) { if (gross) throw bad("This product has no weight per metre, so the scale cannot check it. Set a sample weight first."); }
    let check: any = null;
    if (gross && gpm) { check = weightCheck(gross, metres, gpm, tare, settingNum(st, "weightTolerancePct", 1.5)); if ((check.status === "low" || check.status === "high") && !bool(b.confirm)) throw Object.assign(new Error("The weight is " + (check.status === "low" ? "below" : "above") + " what " + metres + " m should weigh (" + check.lowG + " to " + check.highG + " g). Weigh again, or confirm to pack it as it is."), { status: 409, needsConfirm: true, check }); }
    const total = metres * copies;
    if (total > ln.availableM + Math.max(0.5, ln.availableM * 0.005) && !bool(b.force)) throw Object.assign(new Error("Only " + r1(ln.availableM) + " m has been made and not yet packed on this line, and you are packing " + r1(total) + " m. Ask the operator to enter the metres made, or confirm to pack it anyway."), { status: 409, needsConfirm: true });
    const location = text(b.location, 60) || (String(ln.dept) ? ((await query("SELECT name FROM ax_departments WHERE key = $1", [ln.dept]))[0] || { name: "" }).name + " packing" : "");
    const status = ln.stockOrder ? "stock" : "allocated";
    const made = await withTx(async (q: Q) => {
      // lock the line, then check again: two packers on one line cannot both pass the check above
      await q("SELECT 1 FROM ax_order_lines WHERE id = $1 FOR UPDATE", [ln.lineId]);
      const now = (await q("SELECT * FROM (" + READY_SQL + ") x WHERE \"lineId\" = $1", [ln.lineId]))[0];
      if (now && total > now.availableM + Math.max(0.5, now.availableM * 0.005) && !bool(b.force)) throw Object.assign(new Error("Only " + r1(now.availableM) + " m is left to pack on this line now (someone else may have just packed). Check the count, or confirm to pack it anyway."), { status: 409, needsConfirm: true });
      const rows: any[] = [];
      for (let i = 0; i < copies; i++) {
        const label = await nextDocNo("AX", q, 6);
        const net = gpm ? Math.round(metres! * gpm * 10) / 10 : null;
        const r = (await q("INSERT INTO ax_units (label, kind, product_code, product_name, packaging, metres, gross_g, tare_g, net_g, piece_weight_gpm, job_no, order_id, line_id, order_no, customer, machine, packer, location, status, note) VALUES ($1,'unit',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING " + UNIT_COLS, [label, ln.productCode, ln.productName, pk.key, metres, gross, tare, gross ? Math.round((gross - tare) * 10) / 10 : net, gpm || null, ln.jobs || "", ln.orderId, ln.lineId, ln.stockOrder ? String((await settings()).stockOrderCustomer || "STOCK") : ln.orderNo, ln.customer, ln.machine || "", who, location, status, text(b.note, 200)]))[0];
        rows.push(r);
      }
      await event("pack", who, copies + " " + pk.name + (copies === 1 ? "" : "s") + " of " + ln.productCode + " packed, " + r1(total) + " m", { orderId: ln.orderId }, q);
      return rows;
    });
    res.status(201).json({ units: made, check, availableM: r1(Math.max(0, ln.availableM - total)) });
  } catch (e: any) { if (e && e.needsConfirm) { res.status(409).json({ message: e.message, needsConfirm: true, check: e.check || null }); return; } fail(res, e); }
});

// Put units in a box: the box gets its own label and its children point at it. Metres add up. A box of mixed products carries the first product and the word "mixed" in the name.
router.post("/packing/box", pack, async (req, res) => {
  try {
    const b = req.body || {}; const who = text(b.packer, 80) || actor(req);
    const ids: number[] = (Array.isArray(b.unitIds) ? b.unitIds : []).map((x: unknown) => int(x)).filter(Boolean);
    if (!ids.length) throw bad("Choose the units that go in the box.");
    const kids = await query("SELECT * FROM ax_units WHERE id = ANY($1::int[])", [ids]);
    if (kids.length !== ids.length) throw bad("One of those units is not on the list.");
    if (kids.some((k: any) => k.kind !== "unit" || k.parent_id || ["void", "dispatched"].includes(k.status))) throw bad("A unit is already in a box, dispatched or voided.");
    const same = new Set(kids.map((k: any) => k.product_code)).size === 1; const orders = new Set(kids.map((k: any) => k.order_id));
    const pk = (await query("SELECT * FROM ax_packaging WHERE key = $1 AND can_hold", [text(b.packaging, 30)]))[0]; if (!pk) throw bad("Choose a box type.");
    const gross = num(b.grossG); const net = kids.reduce((s: number, k: any) => s + Number(k.net_g || 0), 0);
    const box = await withTx(async (q: Q) => {
      const label = await nextDocNo("AX", q, 6);
      const f = kids[0];
      const r = (await q("INSERT INTO ax_units (label, kind, product_code, product_name, packaging, metres, gross_g, tare_g, net_g, order_id, line_id, order_no, customer, packer, location, status, note) VALUES ($1,'box',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING " + UNIT_COLS, [label, f.product_code, same ? f.product_name : "Mixed: " + f.product_name, pk.key, kids.reduce((s: number, k: any) => s + Number(k.metres), 0), gross, Number(pk.tare_g), gross ? Math.round((gross - Number(pk.tare_g)) * 10) / 10 : net, orders.size === 1 ? f.order_id : null, orders.size === 1 ? f.line_id : null, orders.size === 1 ? f.order_no : "Mixed", f.customer, who, f.location, f.status, text(b.note, 200)]))[0];
      await q("UPDATE ax_units SET parent_id = $2 WHERE id = ANY($1::int[])", [ids, r.id]);
      await event("pack", who, "Box " + label + " made with " + ids.length + " units", { orderId: orders.size === 1 ? f.order_id : null }, q);
      return r;
    });
    res.status(201).json({ box, children: kids.map((k: any) => k.label) });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- finished stock
router.get("/units", view, async (req, res) => {
  try {
    const where: string[] = ["u.status <> 'void'"]; const v: unknown[] = [];
    const add = (cond: string, val: unknown) => { v.push(val); where.push(cond.replace("?", "$" + v.length)); };
    if (text(req.query.q)) add("(u.label ILIKE ? OR u.product_code ILIKE ? OR u.product_name ILIKE ? OR u.customer ILIKE ? OR u.order_no ILIKE ?)".replace(/\?/g, "$" + (v.length + 1)), "%" + text(req.query.q, 60).replace(/[%_]/g, "") + "%");
    if (text(req.query.status)) add("u.status = ?", text(req.query.status, 12)); else where.push("u.status <> 'dispatched'");
    if (text(req.query.customer)) add("u.customer = ?", text(req.query.customer, 120)); if (text(req.query.product)) add("u.product_code = ?", text(req.query.product, 60));
    if (text(req.query.order)) add("u.order_no = ?", text(req.query.order, 30)); if (text(req.query.location)) add("u.location = ?", text(req.query.location, 60));
    if (text(req.query.kind)) add("u.kind = ?", text(req.query.kind, 6)); else if (text(req.query.top) !== "0") where.push("u.parent_id IS NULL");
    if (text(req.query.parent)) { where.length = 0; v.length = 0; add("u.parent_id = ?", int(req.query.parent)); }
    const rows = await query("SELECT " + UNIT_COLS.replace(/\b(\w+(?: AS)?)/g, (m) => m) + " FROM ax_units u WHERE " + where.join(" AND ") + " ORDER BY u.packed_at DESC LIMIT " + Math.min(500, int(req.query.limit, 100)), v);
    res.json(rows);
  } catch (e) { fail(res, e); }
});
// Scan a label (unit, box or raw-material lot). Returns what it is and what is inside.
router.get("/units/scan/:label", view, async (req, res) => {
  try {
    const label = text(req.params.label, 40).toUpperCase();
    const u = (await query("SELECT " + UNIT_COLS + " FROM ax_units WHERE upper(label) = $1", [label]))[0];
    if (u) { const kids = u.kind === "box" ? await query("SELECT " + UNIT_COLS + " FROM ax_units WHERE parent_id = $1 ORDER BY id", [u.id]) : []; res.json({ type: "unit", unit: u, children: kids }); return; }
    const l = (await query("SELECT l.*, m.name FROM ax_mat_lots l LEFT JOIN ax_materials m ON m.code = l.material_code WHERE upper(l.label) = $1", [label]))[0];
    if (l) { res.json({ type: "lot", lot: { id: l.id, label: l.label, code: l.material_code, name: l.name, lot: l.lot, qty: Number(l.qty), location: l.location, status: l.status } }); return; }
    throw missing("Label");
  } catch (e) { fail(res, e); }
});
router.post("/units/:id/move", stock, async (req, res) => {
  try { const loc = text(req.body && req.body.location, 60); if (!loc) throw bad("Choose a location."); const u = await query("UPDATE ax_units SET location = $2 WHERE (id = $1 OR parent_id = $1) AND status <> 'dispatched' RETURNING id", [int(req.params.id), loc]); if (!u.length) throw missing("Unit"); res.json({ ok: true }); } catch (e) { fail(res, e); }
});
router.post("/units/:id/void", stock, async (req, res) => {
  try {
    const why = text(req.body && req.body.reason, 200); if (!why) throw bad("Say why it is being voided.");
    const u = (await query("SELECT * FROM ax_units WHERE id = $1", [int(req.params.id)]))[0]; if (!u) throw missing("Unit");
    if (u.status === "dispatched") throw bad("It has been dispatched.");
    await withTx(async (q: Q) => {
      await q("UPDATE ax_units SET status = 'void', note = note || $2 WHERE id = $1 OR parent_id = $1", [u.id, " [voided: " + why + "]"]);
      await event("pack", actor(req), "Unit " + u.label + " voided: " + why, { orderId: u.order_id }, q);
    });
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
// Stock made for Antex itself can be given to a customer order later.
router.post("/units/:id/allocate", stock, async (req, res) => {
  try {
    const o = (await query("SELECT o.id, o.no, o.customer, l.id AS line_id FROM ax_orders o JOIN ax_order_lines l ON l.order_id = o.id WHERE o.id = $1 AND l.id = $2", [int(req.body && req.body.orderId), int(req.body && req.body.lineId)]))[0]; if (!o) throw bad("Choose the order line.");
    const u = (await query("SELECT * FROM ax_units WHERE id = $1", [int(req.params.id)]))[0]; if (!u) throw missing("Unit");
    if (u.status !== "stock") throw bad("Only unallocated stock can be given to an order.");
    await query("UPDATE ax_units SET status = 'allocated', order_id = $2, line_id = $3, order_no = $4, customer = $5 WHERE id = $1 OR parent_id = $1", [u.id, o.id, o.line_id, o.no, o.customer]);
    await event("pack", actor(req), "Stock " + u.label + " allocated to " + o.no, { orderId: o.id });
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
router.post("/units/:id/unallocate", stock, async (req, res) => {
  try { const u = await query("UPDATE ax_units SET status = 'stock', order_id = NULL, line_id = NULL, order_no = 'STOCK' WHERE (id = $1 OR parent_id = $1) AND status = 'allocated' RETURNING id", [int(req.params.id)]); if (!u.length) throw bad("That unit is not allocated."); res.json({ ok: true }); } catch (e) { fail(res, e); }
});

// By customer (boxes, units, metres, value), by product (on hand against min and max, age, slow moving) and the totals.
router.get("/finished/summary", view, async (_req, res) => {
  try {
    const st = await settings(); const slow = settingNum(st, "slowDays", 60);
    const byCustomer = await query(`SELECT u.customer, count(*) FILTER (WHERE u.kind = 'box')::int AS boxes, count(*) FILTER (WHERE u.kind = 'unit' AND u.parent_id IS NULL)::int AS loose, count(*) FILTER (WHERE u.kind = 'unit')::int AS units,
      sum(u.metres) FILTER (WHERE u.kind = 'unit')::float AS metres, sum(u.metres * p.price_per_m) FILTER (WHERE u.kind = 'unit' AND p.price_per_m IS NOT NULL)::float AS value,
      sum(u.metres) FILTER (WHERE u.kind = 'unit' AND p.price_per_m IS NULL)::float AS "unpricedM", min(u.packed_at) AS oldest
      FROM ax_units u LEFT JOIN ax_products p ON p.code = u.product_code WHERE u.status IN ('stock','allocated') GROUP BY u.customer ORDER BY metres DESC NULLS LAST`);
    const byProduct = await query(`SELECT u.product_code AS code, max(u.product_name) AS name, sum(u.metres) FILTER (WHERE u.kind = 'unit')::float AS "onHandM", sum(u.metres) FILTER (WHERE u.kind = 'unit' AND u.status = 'stock')::float AS "freeM",
      sum(u.metres) FILTER (WHERE u.kind = 'unit' AND u.status = 'allocated')::float AS "allocatedM", count(*) FILTER (WHERE u.kind = 'unit')::int AS units, min(u.packed_at) AS oldest, max(u.packed_at) AS newest, max(p.min_stock_m)::float AS min, max(p.max_stock_m)::float AS max, max(p.price_per_m)::float AS price
      FROM ax_units u LEFT JOIN ax_products p ON p.code = u.product_code WHERE u.status IN ('stock','allocated') GROUP BY u.product_code ORDER BY "onHandM" DESC`);
    const lastOut = new Map((await query("SELECT product_code, max(d.created_at) AS at FROM ax_units u JOIN ax_dispatches d ON d.id = u.dispatch_id GROUP BY product_code")).map((r: any) => [r.product_code, r.at]));
    const today = saToday();
    const prod = byProduct.map((p: any) => { const ref = lastOut.get(p.code) || p.newest; const age = ref ? Math.floor((Date.now() - new Date(ref).getTime()) / 86400000) : 0; return { ...p, state: stockState(Number(p.freeM || 0), p.min, p.max), ageDays: age, slow: age >= slow && Number(p.freeM || 0) > 0 }; });
    // make-to-stock products with a minimum that have nothing on hand do not appear above, so add them
    const missing0 = await query("SELECT code, name, min_stock_m::float AS min, max_stock_m::float AS max FROM ax_products WHERE make_to_stock AND min_stock_m > 0 AND code <> ALL($1::text[])", [prod.map((p: any) => p.code)]);
    for (const m of missing0) prod.push({ code: m.code, name: m.name, onHandM: 0, freeM: 0, allocatedM: 0, units: 0, oldest: null, newest: null, min: m.min, max: m.max, price: null, state: "below_min", ageDays: 0, slow: false });
    res.json({ today, slowDays: slow, byCustomer, byProduct: prod, totals: { boxes: byCustomer.reduce((s: number, c: any) => s + c.boxes, 0), units: byCustomer.reduce((s: number, c: any) => s + c.units, 0), metres: r1(byCustomer.reduce((s: number, c: any) => s + (c.metres || 0), 0)), value: Math.round(byCustomer.reduce((s: number, c: any) => s + (c.value || 0), 0)), belowMin: prod.filter((p: any) => p.state === "below_min").length, slow: prod.filter((p: any) => p.slow).length } });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- dispatch
router.get("/dispatch", view, async (req, res) => {
  try { res.json(await query("SELECT d.id, d.no, d.customer, d.courier, d.waybill, d.created_by AS \"createdBy\", d.created_at AS \"createdAt\", (SELECT count(*)::int FROM ax_units u WHERE u.dispatch_id = d.id) AS units, (SELECT coalesce(sum(metres),0)::float FROM ax_units u WHERE u.dispatch_id = d.id AND u.kind = 'unit') AS metres FROM ax_dispatches d ORDER BY d.created_at DESC LIMIT $1", [Math.min(300, int(req.query.limit, 60))])); } catch (e) { fail(res, e); }
});
router.get("/dispatch/:id", view, async (req, res) => {
  try {
    const d = (await query("SELECT * FROM ax_dispatches WHERE id = $1", [int(req.params.id)]))[0]; if (!d) throw missing("Delivery note");
    const units = await query("SELECT " + UNIT_COLS + " FROM ax_units WHERE dispatch_id = $1 AND parent_id IS NULL ORDER BY id", [d.id]);
    const kids = await query("SELECT " + UNIT_COLS + " FROM ax_units WHERE dispatch_id = $1 AND parent_id IS NOT NULL ORDER BY id", [d.id]);
    res.json({ id: d.id, no: d.no, customer: d.customer, courier: d.courier, waybill: d.waybill, note: d.note, createdBy: d.created_by, createdAt: d.created_at, units, children: kids });
  } catch (e) { fail(res, e); }
});
// Scan or pick the units (a box takes its children with it). One delivery note is for one customer.
router.post("/dispatch", stock, async (req, res) => {
  try {
    const b = req.body || {}; const who = actor(req);
    const labels: string[] = (Array.isArray(b.labels) ? b.labels : []).map((x: unknown) => text(x, 40).toUpperCase()).filter(Boolean);
    const ids: number[] = (Array.isArray(b.unitIds) ? b.unitIds : []).map((x: unknown) => int(x)).filter(Boolean);
    if (!labels.length && !ids.length) throw bad("Scan or choose what is going.");
    const rows = await query("SELECT * FROM ax_units WHERE (upper(label) = ANY($1::text[]) OR id = ANY($2::int[])) AND parent_id IS NULL", [labels, ids]);
    if (rows.length < new Set([...labels, ...ids.map(String)]).size) throw bad("One of those labels is not a unit on the list, or it is inside a box (scan the box).");
    for (const r of rows) if (["dispatched", "void"].includes(r.status)) throw bad(r.label + " is " + r.status + ".");
    const customers = [...new Set(rows.map((r: any) => r.customer))];
    if (customers.length > 1 && !bool(b.mixed)) throw bad("These units are for " + customers.length + " different customers (" + customers.slice(0, 3).join(", ") + "). Dispatch one customer at a time.");
    const d = await withTx(async (q: Q) => {
      const no = await nextDocNo("DN", q, 5);
      const dn = (await q("INSERT INTO ax_dispatches (no, customer, order_id, courier, waybill, note, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, no", [no, customers.join(", "), rows.every((r: any) => r.order_id === rows[0].order_id) ? rows[0].order_id : null, text(b.courier, 80), text(b.waybill, 60), text(b.note, 300), who]))[0];
      await q("UPDATE ax_units SET status = 'dispatched', dispatch_id = $2 WHERE id = ANY($1::int[]) OR parent_id = ANY($1::int[])", [rows.map((r: any) => r.id), dn.id]);
      for (const oid of new Set(rows.map((r: any) => r.order_id).filter(Boolean))) await event("dispatch", who, "Dispatched on " + no + " (" + rows.filter((r: any) => r.order_id === oid).length + " units)", { orderId: oid as number }, q);
      return dn;
    });
    res.status(201).json(d);
  } catch (e) { fail(res, e); }
});

export default router;
