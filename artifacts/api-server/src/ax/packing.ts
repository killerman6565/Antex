import { Router, type IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { can } from "../lib/authorization";
import { requirePerm } from "./perm";
import { nextDocNo } from "../lib/docNumbers";
import { targetGrossG, metresFromGross, weightCheck, stockState, saToday, piecesOf, metresOfPieces } from "@workspace/production-calc/antex";
import { heldAmong, activeHold, assertNotHeld } from "./holds";
import { text, num, fail, bad, missing, int, bool, actor, event, settings, settingNum, r1, type Q, perMetre } from "./util";
import { writeDispatchLines } from "./sent";
import { addMove, allPlaces, balances, quantityPlace, reverseNote } from "./places";
import { refreshClosed } from "./close";

// Packing and finished stock. The packer picks a line, says how it is packed, the scale checks the weight against metres x grams per metre + packaging, and one label is printed
// for each unit. Every unit has a unique barcode, so finished stock is one row per labelled spool, roll or box. Mounted at /api/ax/packing, /api/ax/units, /api/ax/dispatch and /api/ax/finished.
const router: IRouter = Router();
const view = requirePerm("ax.view");
const pack = requirePerm("ax.pack");
const stock = requirePerm("ax.stock");

/** Metres for the office, or pieces for a product sold by the piece. */
const qtyText = (m: number, lenCm?: number | null) => (lenCm ? piecesOf(m, lenCm) + " pieces" : r1(m) + " m");
const UNIT_COLS = "id, label, kind, product_code AS \"productCode\", product_name AS \"productName\", packaging, metres, gross_g AS \"grossG\", tare_g AS \"tareG\", net_g AS \"netG\", piece_weight_gpm AS \"pieceWeightGpm\", job_no AS \"jobNo\", order_id AS \"orderId\", line_id AS \"lineId\", order_no AS \"orderNo\", customer, machine, operator, packer, location, status, parent_id AS \"parentId\", dispatch_id AS \"dispatchId\", packed_at AS \"packedAt\", note, customer_code AS \"customerCode\", box_no AS \"boxNo\", box_of AS \"boxOf\", (SELECT ol.piece_len_cm::float FROM ax_order_lines ol WHERE ol.id = line_id) AS \"pieceLenCm\"";

// Lines with metres made and not yet packed, newest orders last. availableM = made - packed - packing rejects.
const READY_SQL = `
WITH made AS (SELECT line_id, sum(produced_m) AS m, max(machine) AS machine, string_agg(DISTINCT no, ', ') AS jobs, max(piece_weight_gpm) AS gpm FROM ax_jobs WHERE kind = 'main' AND status <> 'cancelled' GROUP BY line_id),
packed AS (SELECT line_id, sum(metres) AS m, count(*) AS n FROM ax_units WHERE kind = 'unit' AND (status <> 'void' OR void_outcome = 'lost') GROUP BY line_id),
rej AS (SELECT line_id, sum(metres) AS m FROM ax_rejects WHERE stage = 'packing' GROUP BY line_id)
SELECT l.id AS "lineId", o.id AS "orderId", o.no AS "orderNo", o.customer, o.due, o.stock_order AS "stockOrder", l.line_no AS "lineNo", l.product_code AS "productCode", l.product_name AS "productName", l.dept, l.qty AS "orderedM", l.unit, l.piece_len_cm::float AS "pieceLenCm", l.customer_code AS "customerCode",
  coalesce(made.m,0)::float AS "madeM", coalesce(packed.m,0)::float AS "packedM", coalesce(packed.n,0)::int AS "units", coalesce(rej.m,0)::float AS "rejectedM",
  greatest(0, coalesce(made.m,0) - coalesce(packed.m,0) - coalesce(rej.m,0))::float AS "availableM", made.machine, made.jobs,
  coalesce(nullif(made.gpm, 0), nullif(l.piece_weight_gpm, 0), nullif(p.piece_weight_gpm, 0))::float AS "pieceWeightGpm", coalesce(nullif(l.packaging,''), p.packaging) AS packaging, p.box_qty AS "boxQty"
FROM ax_order_lines l JOIN ax_orders o ON o.id = l.order_id JOIN made ON made.line_id = l.id LEFT JOIN packed ON packed.line_id = l.id LEFT JOIN rej ON rej.line_id = l.id LEFT JOIN ax_products p ON p.code = l.product_code
WHERE NOT l.cancelled AND o.status <> 'cancelled'`;

// The lines with something made and not yet packed, soonest due first. all=1 adds the ones with nothing left to pack, after them.
// line=<id> gets one line whatever its state: a scanned run label must find its line however many others there are.
router.get("/packing/ready", view, async (req, res) => {
  try {
    const dept = text(req.query.dept, 30), q = text(req.query.q, 60), line = int(req.query.line);
    const everything = text(req.query.all) === "1" || line > 0;
    const rows = await query("SELECT * FROM (" + READY_SQL + ") x WHERE (\"availableM\" > 0.0001 OR $3) AND ($1::text = '' OR dept = $1) AND ($2::text = '' OR \"orderNo\" ILIKE '%' || $2 || '%' OR customer ILIKE '%' || $2 || '%' OR \"productCode\" ILIKE '%' || $2 || '%') AND ($4 = 0 OR \"lineId\" = $4) ORDER BY (\"availableM\" > 0.0001) DESC, due NULLS LAST, \"orderNo\", \"lineNo\" LIMIT 300", [dept, q, everything, line]);
    const tares = await query("SELECT key, name, tare_g AS \"tareG\", default_m AS \"defaultM\", can_hold AS \"canHold\" FROM ax_packaging ORDER BY sort");
    res.json({ lines: rows, packaging: tares });
  } catch (e) { fail(res, e); }
});

// What goes on the run label of a job: printed when the set-up is signed, scanned at packing so only the scale reading is left to key in.
router.get("/packing/run-label/:jobId", view, async (req, res) => {
  try {
    const r = (await query(`SELECT j.no AS "jobNo", j.machine, j.line_id AS "lineId", l.product_code AS "productCode", l.product_name AS "productName", o.no AS "orderNo", o.customer, l.piece_len_cm AS len,
        coalesce(nullif(j.piece_weight_gpm, 0), nullif(l.piece_weight_gpm, 0), nullif(p.piece_weight_gpm, 0))::float AS "pieceWeightGpm", coalesce(nullif(l.packaging, ''), p.packaging) AS packaging
      FROM ax_jobs j LEFT JOIN ax_order_lines l ON l.id = j.line_id LEFT JOIN ax_orders o ON o.id = l.order_id LEFT JOIN ax_products p ON p.code = l.product_code WHERE j.id = $1`, [int(req.params.jobId)]))[0];
    if (!r) throw missing("Job");
    if (!r.lineId) return void res.json({ why: "This job is not on an order line, so it has no run label." });
    if (!r.pieceWeightGpm) return void res.json({ why: "No grams a metre yet. Weigh a sample on the set-up sheet first." });
    const pk = (await query("SELECT key, tare_g, default_m FROM ax_packaging WHERE NOT can_hold ORDER BY (key = $1) DESC, sort LIMIT 1", [r.packaging]))[0];
    const tol = settingNum(await settings(), "weightTolerancePct", 1.5);
    const { len, ...label } = r;
    res.json({ label: { ...label, packaging: pk ? pk.key : "", tareG: pk ? Number(pk.tare_g) : 0, tolerancePct: tol, metresPerPiece: len || !pk ? 0 : Number(pk.default_m) || 0 } });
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
    let check: any = null;
    if (gross && gpm) { check = weightCheck(gross, metres, gpm, tare, settingNum(st, "weightTolerancePct", 1.5)); if ((check.status === "low" || check.status === "high") && !bool(b.confirm)) throw Object.assign(new Error("The weight is " + (check.status === "low" ? "below" : "above") + " what " + metres + " m should weigh (" + check.lowG + " to " + check.highG + " g). Weigh again, or confirm to pack it as it is."), { status: 409, needsConfirm: true, check }); }
    const total = metres * copies;
    if (total > ln.availableM + Math.max(0.5, ln.availableM * 0.005) && !bool(b.force)) throw Object.assign(new Error("Only " + qtyText(ln.availableM, ln.pieceLenCm) + " has been made and not yet packed on this line, and you are packing " + qtyText(total, ln.pieceLenCm) + ". Ask the operator to enter the metres made, or confirm to pack it anyway."), { status: 409, needsConfirm: true });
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
        const r = (await q("INSERT INTO ax_units (label, kind, product_code, product_name, packaging, metres, gross_g, tare_g, net_g, piece_weight_gpm, job_no, order_id, line_id, order_no, customer, machine, packer, location, status, note, customer_code) VALUES ($1,'unit',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING " + UNIT_COLS, [label, ln.productCode, ln.productName, pk.key, metres, gross, tare, gross ? Math.round((gross - tare) * 10) / 10 : net, gpm || null, ln.jobs || "", ln.orderId, ln.lineId, ln.stockOrder ? String((await settings()).stockOrderCustomer || "STOCK") : ln.orderNo, ln.customer, ln.machine || "", who, location, status, text(b.note, 200), ln.customerCode || ""]))[0];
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
    if (kids.some((k: any) => k.kind !== "unit" || k.parent_id || ["void", "dispatched", "transferred"].includes(k.status))) throw bad("A unit is already in a box, despatched, sent to another stock place or voided.");
    const same = new Set(kids.map((k: any) => k.product_code)).size === 1; const orders = new Set(kids.map((k: any) => k.order_id));
    const pk = (await query("SELECT * FROM ax_packaging WHERE key = $1 AND can_hold", [text(b.packaging, 30)]))[0]; if (!pk) throw bad("Choose a box type.");
    const gross = num(b.grossG); const net = kids.reduce((s: number, k: any) => s + Number(k.net_g || 0), 0);
    const box = await withTx(async (q: Q) => {
      const label = await nextDocNo("AX", q, 6);
      const f = kids[0];
      // box x of y: the packer may say which box this is and how many there will be; otherwise it is the next box for this order
      const prior = orders.size === 1 ? Number((await q("SELECT count(*)::int AS n FROM ax_units WHERE kind = 'box' AND order_id = $1 AND status <> 'void'", [f.order_id]))[0].n) : 0;
      const boxNo = int(b.boxNo) > 0 ? int(b.boxNo) : prior + 1, boxOf = Math.max(boxNo, int(b.boxOf) > 0 ? int(b.boxOf) : boxNo);
      const r = (await q("INSERT INTO ax_units (label, kind, product_code, product_name, packaging, metres, gross_g, tare_g, net_g, order_id, line_id, order_no, customer, packer, location, status, note, customer_code, box_no, box_of) VALUES ($1,'box',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING " + UNIT_COLS, [label, f.product_code, same ? f.product_name : "Mixed: " + f.product_name, pk.key, kids.reduce((s: number, k: any) => s + Number(k.metres), 0), gross, Number(pk.tare_g), gross ? Math.round((gross - Number(pk.tare_g)) * 10) / 10 : net, orders.size === 1 ? f.order_id : null, orders.size === 1 ? f.line_id : null, orders.size === 1 ? f.order_no : "Mixed", f.customer, who, f.location, f.status, text(b.note, 200), f.customer_code || "", boxNo, boxOf]))[0];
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
    if (text(req.query.status)) add("u.status = ?", text(req.query.status, 12)); else where.push("u.status NOT IN ('dispatched','transferred')");
    if (text(req.query.customer)) add("u.customer = ?", text(req.query.customer, 120)); if (text(req.query.product)) add("u.product_code = ?", text(req.query.product, 60));
    if (text(req.query.order)) add("u.order_no = ?", text(req.query.order, 30)); if (text(req.query.location)) add("u.location = ?", text(req.query.location, 60));
    if (text(req.query.kind)) add("u.kind = ?", text(req.query.kind, 6)); else if (text(req.query.top) !== "0") where.push("u.parent_id IS NULL");
    if (text(req.query.parent)) { where.length = 0; v.length = 0; add("u.parent_id = ?", int(req.query.parent)); }
    const rows = await query("SELECT " + UNIT_COLS.replace(/\b(\w+(?: AS)?)/g, (m) => m) + " FROM ax_units u WHERE " + where.join(" AND ") + " ORDER BY u.packed_at DESC, u.id DESC LIMIT " + Math.min(500, int(req.query.limit, 100)), v);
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
  try { const loc = text(req.body && req.body.location, 60); if (!loc) throw bad("Choose a location."); const u = await query("UPDATE ax_units SET location = $2 WHERE (id = $1 OR parent_id = $1) AND status NOT IN ('dispatched','transferred') RETURNING id", [int(req.params.id), loc]); if (!u.length) throw missing("Unit"); res.json({ ok: true }); } catch (e) { fail(res, e); }
});
// What happened to a voided pack decides where its metres go: wrong label and unpacked are ready to pack again, scrapped is booked as a packing reject.
const OUTCOMES: Record<string, string> = { wrong_label: "wrong label", unpacked: "unpacked", scrapped: "scrapped" };
router.post("/units/:id/void", stock, async (req, res) => {
  try {
    const why = text(req.body && req.body.reason, 200); if (!why) throw bad("Say why it is being voided.");
    const outcome = text(req.body && req.body.outcome, 12); if (!OUTCOMES[outcome]) throw bad("Say what happened to it: wrong label, unpacked or scrapped.");
    const u = (await query("SELECT * FROM ax_units WHERE id = $1", [int(req.params.id)]))[0]; if (!u) throw missing("Unit");
    if (u.status === "dispatched") throw bad("It has been despatched. Cancel the delivery note or book goods returned.");
    if (u.status === "transferred") throw bad("It has been sent to another stock place. Cancel the transfer note or bring it back first.");
    if (u.status === "void") throw bad("It has already been voided.");
    const who = actor(req);
    await withTx(async (q: Q) => {
      const gone = await q("UPDATE ax_units SET status = 'void', void_outcome = $3, note = note || $2 WHERE (id = $1 OR parent_id = $1) AND status <> 'void' RETURNING *", [u.id, " [voided, " + OUTCOMES[outcome] + ": " + why + "]", outcome]);
      let kg = 0;
      if (outcome === "scrapped") for (const x of gone.filter((g: any) => g.kind === "unit" && g.line_id)) {
        const net = x.net_g != null ? Number(x.net_g) : x.piece_weight_gpm ? Number(x.metres) * Number(x.piece_weight_gpm) : 0;
        const job = (await q("SELECT id, dept, machine FROM ax_jobs WHERE line_id = $1 AND kind = 'main' AND status <> 'cancelled' ORDER BY id DESC LIMIT 1", [x.line_id]))[0];
        await q("INSERT INTO ax_rejects (job_id, order_id, line_id, product_code, machine, dept, stage, kg, metres, reason, operator, note) VALUES ($1,$2,$3,$4,$5,$6,'packing',$7,$8,$9,$10,$11)",
          [job ? job.id : null, x.order_id, x.line_id, x.product_code, x.machine || (job ? job.machine : ""), job ? job.dept : "", Math.round(net) / 1000, x.metres, why, who, "Pack " + x.label + " scrapped"]);
        kg += net / 1000;
      }
      await refreshClosed(q, gone.map((g: any) => g.order_id));
      await event("pack", who, "Unit " + u.label + " voided, " + OUTCOMES[outcome] + (kg ? " (" + r1(kg) + " kg booked as packing reject)" : "") + ": " + why, { orderId: u.order_id }, q);
    });
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
// Stock made for Antex itself can be given to a customer order later.
router.post("/units/:id/allocate", stock, async (req, res) => {
  try {
    const o = (await query("SELECT o.id, o.no, o.customer, o.status, l.id AS line_id, l.cancelled, l.product_code FROM ax_orders o JOIN ax_order_lines l ON l.order_id = o.id WHERE o.id = $1 AND l.id = $2", [int(req.body && req.body.orderId), int(req.body && req.body.lineId)]))[0]; if (!o) throw bad("Choose the order line.");
    if (o.status === "cancelled" || o.cancelled) throw bad("That order line is cancelled. Choose another.");
    const u = (await query("SELECT * FROM ax_units WHERE id = $1", [int(req.params.id)]))[0]; if (!u) throw missing("Unit");
    if (u.status !== "stock") throw bad("Only unallocated stock can be given to an order.");
    const inside = await query("SELECT DISTINCT product_code FROM ax_units WHERE (id = $1 OR parent_id = $1) AND kind = 'unit'", [u.id]);
    const wrong = inside.map((x: any) => x.product_code).filter((c: string) => c !== o.product_code);
    const why = text(req.body && req.body.reason, 200);
    if (wrong.length) {
      if (!bool(req.body && req.body.substitute)) throw Object.assign(new Error("That pack is " + wrong.join(", ") + " and the order line is for " + o.product_code + ". A supervisor can send it as a substitute and must say why."), { status: 409, needsSubstitute: true });
      if (!(await can(req, "ax.plan"))) throw Object.assign(new Error("Only a supervisor or planner can send a different product as a substitute."), { status: 403 });
      if (!why) throw bad("Say why a different product is being sent.");
    }
    // only while it is still stock: two people allocating the same unit at once cannot both win
    const got = await query("UPDATE ax_units SET status = 'allocated', order_id = $2, line_id = $3, order_no = $4, customer = $5 WHERE (id = $1 OR parent_id = $1) AND status = 'stock' RETURNING id", [u.id, o.id, o.line_id, o.no, o.customer]);
    if (!got.some((x: any) => x.id === u.id)) throw Object.assign(new Error("Someone else just changed that unit. Refresh and try again."), { status: 409 });
    await refreshClosed((s, p) => query(s, p as unknown[]), [o.id]);
    await event("pack", actor(req), "Stock " + u.label + " allocated to " + o.no + (wrong.length ? " as a substitute for " + o.product_code + ": " + why : ""), { orderId: o.id });
    res.json({ ok: true });
  } catch (e: any) { if (e && e.needsSubstitute) { res.status(409).json({ message: e.message, needsSubstitute: true }); return; } fail(res, e); }
});
router.post("/units/:id/unallocate", stock, async (req, res) => {
  try { const u = await query("UPDATE ax_units SET status = 'stock', order_id = NULL, line_id = NULL, order_no = 'STOCK' WHERE (id = $1 OR parent_id = $1) AND status = 'allocated' RETURNING id", [int(req.params.id)]); if (!u.length) throw bad("That unit is not allocated."); res.json({ ok: true }); } catch (e) { fail(res, e); }
});

// By customer (boxes, units, metres, value), by product (on hand against min and max, age, slow moving) and the totals.
router.get("/finished/summary", view, async (_req, res) => {
  try {
    const st = await settings(); const slow = settingNum(st, "slowDays", 60);
    const byCustomer = await query(`SELECT u.customer, count(*) FILTER (WHERE u.kind = 'box')::int AS boxes, count(*) FILTER (WHERE u.kind = 'unit' AND u.parent_id IS NULL)::int AS loose, count(*) FILTER (WHERE u.kind = 'unit')::int AS units,
      sum(u.metres) FILTER (WHERE u.kind = 'unit')::float AS metres, sum(u.metres * ${perMetre("p")}) FILTER (WHERE u.kind = 'unit' AND p.price_per_m IS NOT NULL)::float AS value,
      sum(u.metres) FILTER (WHERE u.kind = 'unit' AND p.price_per_m IS NULL)::float AS "unpricedM", min(u.packed_at) AS oldest
      FROM ax_units u LEFT JOIN ax_products p ON p.code = u.product_code WHERE u.status IN ('stock','allocated') GROUP BY u.customer ORDER BY metres DESC NULLS LAST`);
    const byProduct = await query(`SELECT u.product_code AS code, max(u.product_name) AS name, sum(u.metres) FILTER (WHERE u.kind = 'unit')::float AS "onHandM", sum(u.metres) FILTER (WHERE u.kind = 'unit' AND u.status = 'stock')::float AS "freeM",
      sum(u.metres) FILTER (WHERE u.kind = 'unit' AND u.status = 'allocated')::float AS "allocatedM", count(*) FILTER (WHERE u.kind = 'unit')::int AS units, min(u.packed_at) AS oldest, max(u.packed_at) AS newest, max(p.min_stock_m)::float AS min, max(p.max_stock_m)::float AS max, max(${perMetre("p")})::float AS price, max(CASE WHEN p.unit = 'each' THEN p.piece_len_cm END)::float AS "pieceLenCm"
      FROM ax_units u LEFT JOIN ax_products p ON p.code = u.product_code WHERE u.status IN ('stock','allocated') GROUP BY u.product_code ORDER BY "onHandM" DESC`);
    const lastOut = new Map((await query("SELECT product_code, max(d.created_at) AS at FROM ax_units u JOIN ax_dispatches d ON d.id = u.dispatch_id GROUP BY product_code")).map((r: any) => [r.product_code, r.at]));
    // other stock places (kept by quantity) count too: moving goods there must not change the total or its value
    const [placeList, away] = await Promise.all([allPlaces(), balances()]);
    const today = saToday();
    const prod = byProduct.map((p: any) => { const ref = lastOut.get(p.code) || p.newest; const age = ref ? Math.floor((Date.now() - new Date(ref).getTime()) / 86400000) : 0; return { ...p, state: stockState(Number(p.freeM || 0), p.min, p.max), ageDays: age, slow: age >= slow && Number(p.freeM || 0) > 0 }; });
    // make-to-stock products with a minimum that have nothing on hand do not appear above, so add them
    const missing0 = await query("SELECT code, name, min_stock_m::float AS min, max_stock_m::float AS max FROM ax_products WHERE make_to_stock AND min_stock_m > 0 AND code <> ALL($1::text[])", [prod.map((p: any) => p.code)]);
    for (const m of missing0) prod.push({ code: m.code, name: m.name, onHandM: 0, freeM: 0, allocatedM: 0, units: 0, oldest: null, newest: null, min: m.min, max: m.max, price: null, state: "below_min", ageDays: 0, slow: false });
    for (const a of away) if (!prod.some((p: any) => p.code === a.productCode)) prod.push({ code: a.productCode, name: a.productName, onHandM: 0, freeM: 0, allocatedM: 0, units: 0, oldest: null, newest: null, min: null, max: null, price: a.price, state: "ok", ageDays: 0, slow: false });
    for (const p of prod) p.away = Object.fromEntries(away.filter((a) => a.productCode === p.code && a.unit === "m").map((a) => [a.warehouse, a.qty]));
    const others = placeList.filter((w) => w.mode === "quantity" && (w.active || away.some((a) => a.warehouse === w.key))).map((w) => {
      const mine = away.filter((a) => a.warehouse === w.key && a.unit === "m");
      return { key: w.key, name: w.name, metres: r1(mine.reduce((s, a) => s + a.qty, 0)), value: Math.round(mine.reduce((s, a) => s + a.qty * (a.price || 0), 0)), unpricedM: r1(mine.reduce((s, a) => s + (a.price ? 0 : a.qty), 0)), below: mine.filter((a) => a.qty < 0).length };
    });
    res.json({ today, slowDays: slow, places: others, byCustomer, byProduct: prod, totals: { boxes: byCustomer.reduce((s: number, c: any) => s + c.boxes, 0), units: byCustomer.reduce((s: number, c: any) => s + c.units, 0), metres: r1(byCustomer.reduce((s: number, c: any) => s + (c.metres || 0), 0) + others.reduce((s, w) => s + w.metres, 0)), value: Math.round(byCustomer.reduce((s: number, c: any) => s + (c.value || 0), 0) + others.reduce((s, w) => s + w.value, 0)), belowMin: prod.filter((p: any) => p.state === "below_min").length, slow: prod.filter((p: any) => p.slow).length } });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- dispatch
router.get("/dispatch", view, async (req, res) => {
  try { res.json(await query(`SELECT d.id, d.no, d.customer, d.courier, d.waybill, d.mode, d.kind, d.their_ref AS "theirRef", d.left_on::text AS "leftOn", coalesce(d.left_on, (d.created_at AT TIME ZONE 'Africa/Johannesburg')::date)::text AS day, d.created_by AS "createdBy", d.created_at AS "createdAt", d.order_id AS "orderId", (SELECT o.no FROM ax_orders o WHERE o.id = d.order_id) AS "orderNo", (d.signed_at IS NOT NULL) AS signed, (d.cancelled_at IS NOT NULL) AS cancelled,
      (SELECT count(*)::int FROM ax_units u WHERE u.dispatch_id = d.id) AS units,
      CASE WHEN d.cancelled_at IS NULL THEN (SELECT coalesce(sum(l.qty),0)::float FROM ax_dispatch_lines l WHERE l.dispatch_id = d.id AND l.unit = 'm') ELSE 0 END AS metres
      FROM ax_dispatches d ORDER BY d.created_at DESC LIMIT $1`, [Math.min(300, int(req.query.limit, 60))])); } catch (e) { fail(res, e); }
});

// Open orders of a customer with what is packed and waiting to go: the start of "dispatch against an order".
router.get("/dispatch/ready-orders", view, async (req, res) => {
  try {
    const c = text(req.query.customer, 120);
    res.json(await query(`SELECT o.id, o.no, o.customer, o.po, o.due::text AS due,
      coalesce((SELECT sum(l.qty) FROM ax_order_lines l WHERE l.order_id = o.id AND NOT l.cancelled),0)::float AS "orderedM",
      coalesce((SELECT sum(u.metres) FROM ax_units u WHERE u.order_id = o.id AND u.kind = 'unit' AND u.status IN ('stock','allocated')),0)::float AS "readyM",
      coalesce((SELECT sum(s.qty) FROM ax_line_sent s WHERE s.order_id = o.id),0)::float AS "dispatchedM"
      FROM ax_orders o WHERE o.status <> 'cancelled' AND NOT o.stock_order AND ($1 = '' OR o.customer = $1) AND ($1 <> '' OR EXISTS (SELECT 1 FROM ax_units u WHERE u.order_id = o.id AND u.kind = 'unit' AND u.status IN ('stock','allocated') AND u.metres > 0)) ORDER BY o.due NULLS LAST, o.id LIMIT 200`, [c]));
  } catch (e) { fail(res, e); }
});

// One order laid out for loading: each line with ordered, packed, already sent, what is waiting to go and what is still to make; plus the units waiting, with any quality hold.
router.get("/dispatch/order/:orderId", view, async (req, res) => {
  try {
    const o = (await query("SELECT id, no, customer, po, due::text AS due FROM ax_orders WHERE id = $1", [int(req.params.orderId)]))[0]; if (!o) throw missing("Order");
    const lines = await query(`SELECT l.id AS "lineId", l.line_no AS "lineNo", l.product_code AS "productCode", l.product_name AS "productName", l.customer_code AS "customerCode", l.piece_len_cm::float AS "pieceLenCm", l.qty::float AS "orderedM",
      coalesce(sum(u.metres) FILTER (WHERE u.kind = 'unit' AND u.status IN ('stock','allocated')),0)::float AS "readyM",
      coalesce((SELECT sum(s.qty) FROM ax_line_sent s WHERE s.line_id = l.id),0)::float AS "dispatchedM",
      coalesce(sum(u.metres) FILTER (WHERE u.kind = 'unit' AND u.status <> 'void'),0)::float AS "packedM",
      coalesce((SELECT sum(j.produced_m) FROM ax_jobs j WHERE j.line_id = l.id AND j.kind = 'main' AND j.status <> 'cancelled'),0)::float AS "madeM"
      FROM ax_order_lines l LEFT JOIN ax_units u ON u.line_id = l.id WHERE l.order_id = $1 AND NOT l.cancelled GROUP BY l.id ORDER BY l.line_no`, [o.id]);
    const units = await query("SELECT " + UNIT_COLS + " FROM ax_units WHERE order_id = $1 AND status IN ('stock','allocated') AND parent_id IS NULL ORDER BY id", [o.id]);
    const kids = await query("SELECT id, parent_id FROM ax_units WHERE order_id = $1 AND parent_id IS NOT NULL AND status IN ('stock','allocated')", [o.id]);
    const held = await heldAmong("unit", [...units.map((u: any) => u.id), ...kids.map((k: any) => k.id)]);
    const heldOrder = await activeHold("order", o.id);
    res.json({ order: o, orderHold: heldOrder ? heldOrder.reason : null,
      lines: lines.map((l: any) => ({ ...l, stillToLoadM: r1(l.readyM), stillToMakeM: r1(Math.max(0, l.orderedM - Math.max(l.madeM, l.packedM))), shortM: r1(Math.max(0, l.orderedM - l.dispatchedM)) })),
      units: units.map((u: any) => ({ ...u, held: held.get(u.id) || kids.filter((k: any) => k.parent_id === u.id).map((k: any) => held.get(k.id)).find(Boolean) || null })) });
  } catch (e) { fail(res, e); }
});

router.get("/dispatch/:id", view, async (req, res) => {
  try {
    const d = (await query("SELECT * FROM ax_dispatches WHERE id = $1", [int(req.params.id)]))[0]; if (!d) throw missing("Delivery note");
    const was: number[] = d.cancelled_at ? (d.cancelled_units || []) : [];
    const on = "(dispatch_id = $1 OR returned_from = $1 OR id = ANY($2::int[]))";
    const units = await query("SELECT " + UNIT_COLS + ", returned_from = $1 AS returned FROM ax_units WHERE " + on + " AND parent_id IS NULL ORDER BY id", [d.id, was]);
    const kids = await query("SELECT " + UNIT_COLS + " FROM ax_units WHERE " + on + " AND parent_id IS NOT NULL ORDER BY id", [d.id, was]);
    // ordered, loaded on this note, sent on earlier notes and still short, for each line of the order
    let lines: any[] = [];
    if (d.order_id) lines = await query(`SELECT l.line_no AS "lineNo", l.product_code AS "productCode", l.product_name AS "productName", l.customer_code AS "customerCode", l.piece_len_cm::float AS "pieceLenCm", l.qty::float AS "orderedM",
      coalesce((SELECT sum(x.qty) FROM ax_dispatch_lines x JOIN ax_dispatches e ON e.id = x.dispatch_id WHERE x.line_id = l.id AND e.id = $2 AND e.cancelled_at IS NULL),0)::float AS "loadedM",
      coalesce((SELECT sum(x.qty) FROM ax_dispatch_lines x JOIN ax_dispatches e ON e.id = x.dispatch_id WHERE x.line_id = l.id AND e.id < $2 AND e.cancelled_at IS NULL AND e.kind <> 'transfer'),0)::float AS "earlierM",
      l.closed_short_at IS NOT NULL AS "closedShort", l.closed_short_reason AS "closedReason"
      FROM ax_order_lines l LEFT JOIN ax_units u ON u.line_id = l.id WHERE l.order_id = $1 AND NOT l.cancelled GROUP BY l.id ORDER BY l.line_no`, [d.order_id, d.id]);
    const orderNo = d.order_id ? ((await query("SELECT no FROM ax_orders WHERE id = $1", [d.order_id]))[0] || {}).no || "" : "";
    const noteLines = await query("SELECT l.id, l.product_code AS \"productCode\", l.product_name AS \"productName\", l.qty::float AS qty, l.unit, (SELECT p.piece_len_cm::float FROM ax_products p WHERE p.code = l.product_code AND p.unit = 'each') AS \"pieceLenCm\", (SELECT o.no FROM ax_orders o WHERE o.id = l.order_id) AS \"orderNo\" FROM ax_dispatch_lines l WHERE l.dispatch_id = $1 ORDER BY l.id", [d.id]);
    res.json({ kind: d.kind, theirRef: d.their_ref, leftOn: d.left_on ? String(d.left_on).slice(0, 10) : null, toWarehouse: d.to_warehouse, warehouse: d.warehouse, noteLines, id: d.id, no: d.no, customer: d.customer, courier: d.courier, waybill: d.waybill, note: d.note, createdBy: d.created_by, createdAt: d.created_at, units, children: kids,
      cancelledAt: d.cancelled_at, cancelReason: d.cancel_reason, cancelledBy: d.cancelled_by,
      orderId: d.order_id, orderNo, mode: d.mode, vehicle: d.vehicle, driver: d.driver, address: d.address, signedBy: d.signed_by, signedAt: d.signed_at, signature: d.signature, signedCopyName: d.signed_copy_name,
      lines: lines.map((l: any) => ({ ...l, shortM: r1(Math.max(0, l.orderedM - l.earlierM - l.loadedM)), overM: r1(Math.max(0, l.earlierM + l.loadedM - l.orderedM)) })) });
  } catch (e) { fail(res, e); }
});
// Scan or pick the units (a box takes its children with it). One delivery note is for one customer. With orderId it is a delivery against that order: only that order's units, part deliveries allowed.
router.post("/dispatch", stock, async (req, res) => {
  try {
    const b = req.body || {}; const who = actor(req);
    const labels: string[] = (Array.isArray(b.labels) ? b.labels : []).map((x: unknown) => text(x, 40).toUpperCase()).filter(Boolean);
    const ids: number[] = (Array.isArray(b.unitIds) ? b.unitIds : []).map((x: unknown) => int(x)).filter(Boolean);
    if (!labels.length && !ids.length) throw bad("Scan or choose what is going.");
    const rows = await query("SELECT * FROM ax_units WHERE (upper(label) = ANY($1::text[]) OR id = ANY($2::int[])) AND parent_id IS NULL", [labels, ids]);
    if (rows.length < new Set([...labels, ...ids.map(String)]).size) throw bad("One of those labels is not a unit on the list, or it is inside a box (scan the box).");
    for (const r of rows) if (["dispatched", "void", "transferred"].includes(r.status)) throw bad(r.label + (r.status === "transferred" ? " has been sent to another stock place." : " is " + r.status + "."));
    // to another stock place (Cape Town), not to a customer: a transfer note
    const place = text(b.to, 30) ? await quantityPlace(text(b.to, 30)) : null;
    const orderId = place ? null : int(b.orderId) || null;
    if (orderId) {
      if (!(await query("SELECT 1 FROM ax_orders WHERE id = $1 AND status <> 'cancelled'", [orderId])).length) throw bad("That order is not open.");
      const other = rows.filter((r: any) => r.order_id !== orderId); if (other.length) throw bad(other.slice(0, 3).map((r: any) => r.label).join(", ") + (other.length > 3 ? " and others" : "") + " belong to another order. Load only this order's items, or dispatch by customer instead.");
    }
    // quality holds: a held unit, box or order cannot be loaded, and the reason is shown
    const kids = await query("SELECT id, label, metres, line_id, kind, order_id FROM ax_units WHERE parent_id = ANY($1::int[]) AND status <> 'void'", [rows.map((r: any) => r.id)]);
    const held = await heldAmong("unit", [...rows.map((r: any) => r.id), ...kids.map((k: any) => k.id)]);
    const nameOf = new Map<number, string>([...rows.map((r: any) => [r.id, r.label] as [number, string]), ...kids.map((k: any) => [k.id, k.label] as [number, string])]);
    if (held.size) throw Object.assign(new Error([...held].slice(0, 4).map(([id, why]) => nameOf.get(id) + " is on quality hold: " + why).join(". ") + ". A supervisor must release it before it can be loaded."), { status: 409 });
    for (const oid of new Set(rows.map((r: any) => r.order_id).filter(Boolean))) await assertNotHeld("order", oid as number, "Order " + (rows.find((r: any) => r.order_id === oid) || {}).order_no);
    const customers = [...new Set(rows.map((r: any) => r.customer))];
    if (!place && customers.length > 1 && !bool(b.mixed)) throw bad("These units are for " + customers.length + " different customers (" + customers.slice(0, 3).join(", ") + "). Despatch one customer at a time.");
    // more than ordered: say so before it leaves
    if (orderId && !bool(b.confirm)) {
      const loadByLine = new Map<number, number>();
      for (const r of rows) if (r.kind === "unit") loadByLine.set(r.line_id, (loadByLine.get(r.line_id) || 0) + Number(r.metres));
      for (const k of kids) if (k.kind === "unit") loadByLine.set(k.line_id, (loadByLine.get(k.line_id) || 0) + Number(k.metres));
      for (const [lineId, m] of loadByLine) {
        const l = (await query("SELECT l.line_no, l.qty::float AS qty, coalesce((SELECT sum(s.qty) FROM ax_line_sent s WHERE s.line_id = l.id),0)::float AS sent FROM ax_order_lines l WHERE l.id = $1", [lineId]))[0];
        if (l && l.sent + m > l.qty * 1.02 + 0.5) throw Object.assign(new Error("Line " + l.line_no + " would go out at " + r1(l.sent + m) + " m against " + r1(l.qty) + " m ordered (" + r1(l.sent + m - l.qty) + " m over). Take something off, or confirm to send it anyway."), { status: 409, needsConfirm: true });
      }
    }
    const mode = b.mode === "collection" ? "collection" : "delivery";
    const d = await withTx(async (q: Q) => {
      const no = await nextDocNo("DN", q, 5);
      const oneOrder = !place && rows.every((r: any) => r.order_id === rows[0].order_id) ? rows[0].order_id : null;
      const dn = (await q("INSERT INTO ax_dispatches (no, customer, order_id, courier, waybill, note, created_by, mode, vehicle, driver, address, kind, to_warehouse) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id, no",
        [no, place ? place.name : customers.join(", "), orderId || oneOrder, text(b.courier, 80), text(b.waybill, 60), text(b.note, 300), who, mode, text(b.vehicle, 40), text(b.driver, 80), text(b.address, 300), place ? "transfer" : "customer", place ? place.key : ""]))[0];
      // only units still in stock: a second delivery note for the same unit loses here and rolls back, so a unit is never on two notes
      const moved = await q("UPDATE ax_units SET status = $3, dispatch_id = $2 WHERE (id = ANY($1::int[]) OR parent_id = ANY($1::int[])) AND status IN ('stock','allocated') RETURNING id", [rows.map((r: any) => r.id), dn.id, place ? "transferred" : "dispatched"]);
      if (rows.some((r: any) => !moved.some((m: any) => m.id === r.id))) throw Object.assign(new Error("One of those units was despatched or changed while you were loading. Refresh and check the list."), { status: 409 });
      await writeDispatchLines(q, dn.id);
      if (place) for (const l of await q("SELECT product_code, unit, sum(qty)::float AS qty FROM ax_dispatch_lines WHERE dispatch_id = $1 GROUP BY product_code, unit", [dn.id]))
        await addMove(q, { warehouse: place.key, productCode: l.product_code, qty: l.qty, unit: l.unit, kind: "transfer_in", dispatchId: dn.id, who });
      await refreshClosed(q, [...rows, ...kids].map((r: any) => r.order_id));
      const what = place ? "Sent to " + place.name : mode === "collection" ? "Collected" : "Despatched";
      for (const oid of new Set(rows.map((r: any) => r.order_id).filter(Boolean))) await event("dispatch", who, what + " on " + no + " (" + rows.filter((r: any) => r.order_id === oid).length + " units)", { orderId: oid as number }, q);
      if (place && !rows.some((r: any) => r.order_id)) await event("dispatch", who, what + " on " + no + " (" + rows.length + " units)", {}, q);
      return dn;
    });
    res.status(201).json(d);
  } catch (e: any) { if (e && e.needsConfirm) { res.status(409).json({ message: e.message, needsConfirm: true }); return; } fail(res, e); }
});

// A delivery note made by mistake, or a load that did not leave: the number is kept, the packs go back where they were and the order is open again.
router.post("/dispatch/:id/cancel", stock, async (req, res) => {
  try {
    const why = text(req.body && req.body.reason, 200); if (!why) throw bad("Say why the delivery note is being cancelled.");
    const who = actor(req);
    await withTx(async (q: Q) => {
      const d = (await q("SELECT * FROM ax_dispatches WHERE id = $1 FOR UPDATE", [int(req.params.id)]))[0]; if (!d) throw missing("Delivery note");
      if (d.cancelled_at) throw bad(d.no + " is already cancelled.");
      if (d.signed_at || d.signed_copy_name) throw bad(d.no + " has been signed as received. Book goods returned instead.");
      if ((await q("SELECT 1 FROM ax_units WHERE returned_from = $1 LIMIT 1", [d.id])).length) throw bad("Goods from " + d.no + " have already been booked as returned.");
      const back = await q("UPDATE ax_units u SET dispatch_id = NULL, status = CASE WHEN u.order_id IS NULL OR EXISTS (SELECT 1 FROM ax_orders o WHERE o.id = u.order_id AND o.stock_order) THEN 'stock' ELSE 'allocated' END WHERE u.dispatch_id = $1 RETURNING u.id, u.order_id", [d.id]);
      await q("UPDATE ax_dispatches SET cancelled_at = now(), cancelled_by = $2, cancel_reason = $3, cancelled_units = $4 WHERE id = $1", [d.id, who, why, JSON.stringify(back.map((x: any) => x.id))]);
      const short = await reverseNote(q, d.id, who, why);
      if (short.length && !bool(req.body.confirm)) throw Object.assign(new Error("Cancelling " + d.no + " leaves " + short.map((x) => x.productCode + " at " + x.qty + " " + x.unit).join(", ") + " at the other stock place: something has already left from there. Confirm to cancel anyway."), { status: 409, needsConfirm: true });
      const touched = [...new Set([...back.map((x: any) => x.order_id), ...(await q("SELECT order_id FROM ax_dispatch_lines WHERE dispatch_id = $1", [d.id])).map((x: any) => x.order_id)].filter(Boolean))] as number[];
      await refreshClosed(q, touched);
      for (const oid of touched) await event("dispatch", who, "Delivery note " + d.no + " cancelled: " + why, { orderId: oid }, q);
      if (!touched.length) await event("dispatch", who, "Delivery note " + d.no + " cancelled: " + why, {}, q);
    });
    res.json({ ok: true });
  } catch (e: any) { if (e && e.needsConfirm) { res.status(409).json({ message: e.message, needsConfirm: true }); return; } fail(res, e); }
});

// Goods a customer brought back to the agent: the quantity goes back onto that place's balance and off the note, so the order counts it as not sent.
async function returnByQuantity(q: Q, d: any, b: any, why: string, who: string): Promise<number> {
  const picks: { id: number; qty: number }[] = (Array.isArray(b.lines) ? b.lines : []).map((x: any) => ({ id: int(x && x.id), qty: num(x && x.qty) || 0 })).filter((x: any) => x.id && x.qty > 0);
  if (!picks.length) throw bad("Type how much came back.");
  const orders = new Set<number>();
  for (const p of picks) {
    const l = (await q("SELECT id, order_id, product_code, qty::float AS qty, unit, (SELECT x.piece_len_cm::float FROM ax_products x WHERE x.code = product_code AND x.unit = 'each') AS len FROM ax_dispatch_lines WHERE id = $1 AND dispatch_id = $2 FOR UPDATE", [p.id, d.id]))[0];
    if (!l) throw bad("That line is not on " + d.no + ".");
    if (l.len) p.qty = metresOfPieces(p.qty, l.len); // typed in pieces, kept in metres
    if (p.qty > l.qty + 0.001) throw bad("More of " + l.product_code + " cannot come back than the note carried (" + qtyText(l.qty, l.len) + ").");
    if (l.qty - p.qty <= 0.001) await q("DELETE FROM ax_dispatch_lines WHERE id = $1", [l.id]);
    else await q("UPDATE ax_dispatch_lines SET qty = $2 WHERE id = $1", [l.id, l.qty - p.qty]);
    await addMove(q, { warehouse: d.warehouse, productCode: l.product_code, qty: p.qty, unit: l.unit, kind: "return", dispatchId: d.id, reason: why, who });
    if (l.order_id) orders.add(l.order_id);
  }
  await refreshClosed(q, [...orders]);
  for (const oid of orders) await event("dispatch", who, "Goods returned on " + d.no + ": " + why, { orderId: oid }, q);
  if (!orders.size) await event("dispatch", who, "Goods returned on " + d.no + ": " + why, {}, q);
  return picks.length;
}

// Goods that came back: chosen from the delivery note or scanned. They return on quality hold, and count as not sent, so the order is open again until they are replaced or closed short.
router.post("/dispatch/:id/return", stock, async (req, res) => {
  try {
    const b = req.body || {}; const why = text(b.reason, 200); if (!why) throw bad("Say why they came back.");
    const labels: string[] = (Array.isArray(b.labels) ? b.labels : []).map((x: unknown) => text(x, 40).toUpperCase()).filter(Boolean);
    const ids: number[] = (Array.isArray(b.unitIds) ? b.unitIds : []).map((x: unknown) => int(x)).filter(Boolean);
    const who = actor(req);
    const n = await withTx(async (q: Q) => {
      const d = (await q("SELECT * FROM ax_dispatches WHERE id = $1 FOR UPDATE", [int(req.params.id)]))[0]; if (!d) throw missing("Delivery note");
      if (d.cancelled_at) throw bad(d.no + " is cancelled, so nothing left on it.");
      if (d.kind === "agent") return returnByQuantity(q, d, b, why, who);
      if (!labels.length && !ids.length) throw bad("Scan or choose what came back.");
      const rows = await q("SELECT id, label FROM ax_units WHERE (upper(label) = ANY($1::text[]) OR id = ANY($2::int[])) AND dispatch_id = $3 AND parent_id IS NULL", [labels, ids, d.id]);
      if (rows.length < new Set([...labels, ...ids.map(String)]).size) throw bad("One of those is not on " + d.no + ", or it is inside a box (scan the box).");
      if (d.kind === "transfer") { // boxes brought back from the other stock place: back into Durban's stock, not a customer return
        const home = await q("UPDATE ax_units u SET dispatch_id = NULL, status = CASE WHEN u.order_id IS NULL OR EXISTS (SELECT 1 FROM ax_orders o WHERE o.id = u.order_id AND o.stock_order) THEN 'stock' ELSE 'allocated' END WHERE (u.id = ANY($1::int[]) OR u.parent_id = ANY($1::int[])) AND u.dispatch_id = $2 RETURNING u.kind, u.product_code, u.metres::float AS metres, u.order_id", [rows.map((r: any) => r.id), d.id]);
        const per = new Map<string, number>(); for (const u of home) if (u.kind === "unit") per.set(u.product_code, (per.get(u.product_code) || 0) + u.metres);
        for (const [code, m] of per) await addMove(q, { warehouse: d.to_warehouse, productCode: code, qty: -m, unit: "m", kind: "return", dispatchId: d.id, reason: why, who });
        await writeDispatchLines(q, d.id);
        await event("dispatch", who, "Brought back from " + d.customer + " on " + d.no + " (" + rows.map((r: any) => r.label).join(", ") + "): " + why, {}, q);
        return rows.length;
      }
      const back = await q("UPDATE ax_units u SET dispatch_id = NULL, returned_from = $2, returned_at = now(), status = CASE WHEN u.order_id IS NULL OR EXISTS (SELECT 1 FROM ax_orders o WHERE o.id = u.order_id AND o.stock_order) THEN 'stock' ELSE 'allocated' END WHERE (u.id = ANY($1::int[]) OR u.parent_id = ANY($1::int[])) AND u.dispatch_id = $2 RETURNING u.id, u.order_id", [rows.map((r: any) => r.id), d.id]);
      await writeDispatchLines(q, d.id);
      for (const x of back) await q("INSERT INTO ax_holds (target_kind, target_id, reason, held_by) VALUES ('unit',$1,$2,$3)", [x.id, "Returned on " + d.no + ": " + why, who]);
      await refreshClosed(q, back.map((x: any) => x.order_id));
      for (const oid of new Set(back.map((x: any) => x.order_id).filter(Boolean))) await event("dispatch", who, "Goods returned from " + d.no + " (" + rows.map((r: any) => r.label).join(", ") + "), on quality hold: " + why, { orderId: oid as number }, q);
      return rows.length;
    });
    res.json({ ok: true, returned: n });
  } catch (e) { fail(res, e); }
});

// The signature of whoever received it, drawn on the screen, and/or a scanned copy of the signed paper. Either can be added later.
router.post("/dispatch/:id/sign", stock, async (req, res) => {
  try {
    const b = req.body || {}; const sig = String(b.signature || ""), copy = String(b.signedCopy || "").replace(/^data:[^,]*,/, "");
    if (sig && (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(sig) || sig.length > 400000)) throw bad("The signature could not be read. Clear it and sign again.");
    if (copy && (!/^[A-Za-z0-9+/=\r\n]+$/.test(copy) || copy.length > 2_000_000)) throw bad("The signed copy is too big (about 1.5 MB at most) or could not be read.");
    if (!sig && !copy) throw bad("Sign on the screen or add a scan of the signed copy.");
    const by = text(b.signedBy, 80); if (!by) throw bad("Write the name of the person who received it.");
    const r = await query("UPDATE ax_dispatches SET signed_by = $2, signed_at = now(), signature = CASE WHEN $3 <> '' THEN $3 ELSE signature END, signed_copy = CASE WHEN $4 <> '' THEN $4 ELSE signed_copy END, signed_copy_name = CASE WHEN $4 <> '' THEN $5 ELSE signed_copy_name END WHERE id = $1 RETURNING no, order_id", [int(req.params.id), by, sig, copy, text(b.signedCopyName, 120).replace(/[\\/]/g, "_")]);
    if (!r.length) throw missing("Delivery note");
    await event("dispatch", actor(req), "Delivery note " + r[0].no + " signed by " + by, { orderId: r[0].order_id });
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
router.get("/dispatch/:id/signed-copy", view, async (req, res) => {
  try {
    const d = (await query("SELECT signed_copy, signed_copy_name FROM ax_dispatches WHERE id = $1", [int(req.params.id)]))[0]; if (!d || !d.signed_copy) throw missing("Signed copy");
    res.setHeader("Cache-Control", "no-store"); res.setHeader("Content-Type", "application/octet-stream"); res.setHeader("X-Content-Type-Options", "nosniff"); res.setHeader("Content-Disposition", "attachment; filename=\"" + String(d.signed_copy_name || "signed-copy").replace(/[^\w. -]/g, "_") + "\"");
    res.send(Buffer.from(d.signed_copy, "base64"));
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- find anything by its code (the scan box in the header)
// A unit or box label, a job card, an order, a delivery note, a raw material lot or a machine code: says what it is and where to open it.
router.get("/units/find/:code", view, async (req, res) => {
  try {
    const raw = text(req.params.code, 60); const code = raw.toUpperCase(); if (!code) throw bad("Scan or type a code.");
    const u = (await query("SELECT id, label, kind, product_code AS \"productCode\", customer, order_no AS \"orderNo\" FROM ax_units WHERE upper(label) = $1", [code]))[0];
    if (u) { res.json({ type: u.kind, title: (u.kind === "box" ? "Box " : "Piece ") + u.label + ", " + u.productCode + ", " + u.customer, to: "/stock?find=" + encodeURIComponent(u.label) }); return; }
    const j = (await query("SELECT id, no, product_code AS \"productCode\" FROM ax_jobs WHERE upper(no) = $1", [code]))[0];
    if (j) { res.json({ type: "job", title: "Job card " + j.no + ", " + j.productCode, to: "/planning/job/" + j.id }); return; }
    const o = (await query("SELECT id, no, customer FROM ax_orders WHERE upper(no) = $1", [code]))[0];
    if (o) { res.json({ type: "order", title: "Order " + o.no + ", " + o.customer, to: "/orders/" + o.id }); return; }
    const d = (await query("SELECT id, no, customer FROM ax_dispatches WHERE upper(no) = $1", [code]))[0];
    if (d) { res.json({ type: "dispatch", title: "Delivery note " + d.no + ", " + d.customer, to: "/dispatch/" + d.id }); return; }
    const l = (await query("SELECT l.label, l.material_code AS code, m.name FROM ax_mat_lots l LEFT JOIN ax_materials m ON m.code = l.material_code WHERE upper(l.label) = $1", [code]))[0];
    if (l) { res.json({ type: "lot", title: "Raw material lot " + l.label + ", " + (l.name || l.code), to: "/materials/" + encodeURIComponent(l.code) }); return; }
    const m = (await query("SELECT code, name, dept FROM ax_machines WHERE upper(code) = $1", [code]))[0];
    if (m) { res.json({ type: "machine", title: "Machine " + m.code + (m.name ? ", " + m.name : ""), to: "/planning?machine=" + encodeURIComponent(m.code) }); return; }
    throw missing("Code " + raw);
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- finished stock count by scanning
// Open a count (all finished stock, or one location), scan labels, see found, missing and unexpected, then a manager approves the adjustment.
// Missing items are voided with the count as the reason; nothing changes until approval.
async function countView(id: number) {
  const s = (await query("SELECT id, location, status, note, created_by AS \"createdBy\", created_at AS \"createdAt\", approved_by AS \"approvedBy\", approved_at AS \"approvedAt\", result FROM ax_count_sessions WHERE id = $1", [id]))[0]; if (!s) throw missing("Count");
  const scans = await query("SELECT s.label, s.unit_id AS \"unitId\", s.scanned_at AS \"at\", u.kind, u.status, u.location, u.product_code AS \"productCode\", u.metres::float AS metres, u.customer, u.parent_id AS \"parentId\", (SELECT p.label FROM ax_units p WHERE p.id = u.parent_id) AS \"boxLabel\" FROM ax_count_scans s LEFT JOIN ax_units u ON u.id = s.unit_id WHERE s.session_id = $1 ORDER BY s.scanned_at DESC", [id]);
  // what should be there: top-level items in stock or allocated (in the chosen location), a box with its pieces
  const expected = await query("SELECT id, label, kind, product_code AS \"productCode\", metres::float AS metres, customer, location, order_no AS \"orderNo\" FROM ax_units WHERE status IN ('stock','allocated') AND parent_id IS NULL AND ($1 = '' OR location = $1) ORDER BY label", [s.location]);
  const seen = new Set(scans.map((x: any) => x.label.toUpperCase()));
  const found = expected.filter((e: any) => seen.has(e.label.toUpperCase()));
  const missingList = expected.filter((e: any) => !seen.has(e.label.toUpperCase()));
  const expectedLabels = new Set(expected.map((e: any) => e.label.toUpperCase()));
  // unexpected: scanned but not on the expected list (already dispatched or voided, in another location, or not a label we know). A piece inside a box that was scanned counts as part of the box.
  const unexpected = scans.filter((x: any) => !expectedLabels.has(x.label.toUpperCase()) && !(x.parentId && seen.has(String(x.boxLabel || "").toUpperCase()))).map((x: any) => ({ ...x, why: !x.unitId ? "Not a label in the system" : x.status === "dispatched" ? "Already dispatched" : x.status === "transferred" ? "Sent to another stock place" : x.status === "void" ? "Voided" : x.parentId ? "Inside box " + x.boxLabel + " (scan the box)" : "In " + (x.location || "no location") + ", not " + (s.location || "this count") }));
  return { session: s, expectedCount: expected.length, foundCount: found.length, found, missing: missingList, unexpected, scanned: scans.length, scans: scans.slice(0, 20) };
}
router.get("/counts", view, async (_req, res) => {
  try { res.json(await query("SELECT s.id, s.location, s.status, s.created_by AS \"createdBy\", s.created_at AS \"createdAt\", (SELECT count(*)::int FROM ax_count_scans c WHERE c.session_id = s.id) AS scanned FROM ax_count_sessions s ORDER BY s.id DESC LIMIT 30")); } catch (e) { fail(res, e); }
});
router.post("/counts", stock, async (req, res) => {
  try {
    const loc = text((req.body || {}).location, 60);
    const r = await query("INSERT INTO ax_count_sessions (location, note, created_by) VALUES ($1,$2,$3) RETURNING id", [loc, text((req.body || {}).note, 200), actor(req)]);
    await event("stock", actor(req), "Finished stock count " + r[0].id + " opened" + (loc ? " for " + loc : ""));
    res.status(201).json({ id: r[0].id });
  } catch (e) { fail(res, e); }
});
router.get("/counts/:id", view, async (req, res) => { try { res.json(await countView(int(req.params.id))); } catch (e) { fail(res, e); } });
router.post("/counts/:id/scan", stock, async (req, res) => {
  try {
    const label = text((req.body || {}).label, 40).toUpperCase(); if (!label) throw bad("Scan or type a label.");
    const s = (await query("SELECT status FROM ax_count_sessions WHERE id = $1", [int(req.params.id)]))[0]; if (!s) throw missing("Count"); if (s.status !== "open") throw bad("This count is closed.");
    const u = (await query("SELECT id FROM ax_units WHERE upper(label) = $1", [label]))[0];
    const r = await query("INSERT INTO ax_count_scans (session_id, label, unit_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING label", [int(req.params.id), label, u ? u.id : null]);
    const v = await countView(int(req.params.id)); const um = v.unexpected.find((x: any) => x.label.toUpperCase() === label);
    res.json({ label, repeat: !r.length, result: um ? "unexpected" : "found", why: um ? um.why : "", foundCount: v.foundCount, expectedCount: v.expectedCount });
  } catch (e) { fail(res, e); }
});
router.post("/counts/:id/approve", requirePerm("ax.admin"), async (req, res) => {
  try {
    const b = req.body || {}; const who = actor(req);
    const out = await withTx(async (q: Q) => {
      const s = (await q("SELECT * FROM ax_count_sessions WHERE id = $1 FOR UPDATE", [int(req.params.id)]))[0]; if (!s) throw missing("Count"); if (s.status !== "open") throw bad("This count is already closed.");
      const v = await countView(s.id);
      const pick: number[] = b.voidIds === "all" || b.voidIds === undefined ? v.missing.map((m: any) => m.id) : (Array.isArray(b.voidIds) ? b.voidIds.map((x: unknown) => int(x)) : []);
      const ok = new Set(v.missing.map((m: any) => m.id)); const toVoid = pick.filter((x) => ok.has(x));
      if (toVoid.length) await q("UPDATE ax_units SET status = 'void', void_outcome = 'lost', note = note || $2 WHERE (id = ANY($1::int[]) OR parent_id = ANY($1::int[])) AND status IN ('stock','allocated')", [toVoid, " [voided: not found in stock count " + s.id + "]"]);
      // pieces found in the wrong place are moved to the counted location
      const moved = s.location ? v.unexpected.filter((x: any) => x.unitId && ["stock", "allocated"].includes(x.status) && !x.parentId).map((x: any) => x.unitId) : [];
      if (moved.length) await q("UPDATE ax_units SET location = $2 WHERE (id = ANY($1::int[]) OR parent_id = ANY($1::int[])) AND status IN ('stock','allocated')", [moved, s.location]);
      const result = { expected: v.expectedCount, found: v.foundCount, missing: v.missing.length, voided: toVoid.length, unexpected: v.unexpected.length, moved: moved.length };
      await q("UPDATE ax_count_sessions SET status = 'approved', approved_by = $2, approved_at = now(), result = $3 WHERE id = $1", [s.id, who, JSON.stringify(result)]);
      await event("stock", who, "Finished stock count " + s.id + " approved: " + result.found + " found, " + result.voided + " missing items voided, " + result.moved + " moved", {}, q);
      return result;
    });
    res.json(out);
  } catch (e) { fail(res, e); }
});
router.post("/counts/:id/cancel", stock, async (req, res) => {
  try { const r = await query("UPDATE ax_count_sessions SET status = 'cancelled' WHERE id = $1 AND status = 'open' RETURNING id", [int(req.params.id)]); if (!r.length) throw bad("That count is not open."); res.json({ ok: true }); } catch (e) { fail(res, e); }
});

export default router;
