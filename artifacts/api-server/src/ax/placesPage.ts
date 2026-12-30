// Stock places. Mounted at /api/ax/places: the list kept under Settings, Stock places, and what each holds.
import { Router, type IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { nextDocNo } from "../lib/docNumbers";
import { saToday, metresOfPieces, piecesOf } from "@workspace/production-calc/antex";
import { refreshClosed } from "./close";
import { assertNotHeld } from "./holds";
import { requirePerm } from "../lib/authorization";
import { addMove, allPlaces, balances, quantityPlace } from "./places";
import { fail, bad, missing, text, bool, actor, event, int, num, dayStr, r1, type Q } from "./util";

const router: IRouter = Router();
const view = requirePerm("ax.view");
const admin = requirePerm("ax.admin");
const stock = requirePerm("ax.stock");
const post = requirePerm("ax.edit");       // a count is posted by a supervisor

router.get("/", view, async (_req, res) => {
  try {
    const [places, stock] = await Promise.all([allPlaces(), balances()]);
    res.json({ places, stock });
  } catch (e) { fail(res, e); }
});

const lenOf = (p: any): number => (p && p.unit === "each" ? Number(p.piece_len_cm) || 0 : 0);
const asMetres = (p: any, typed: number): number => (lenOf(p) ? metresOfPieces(typed, lenOf(p)) : typed);
/** A quantity as the person who typed it knows it: pieces, or metres. */
const words = (p: any, m: number): string => (lenOf(p) ? piecesOf(m, lenOf(p)) + " pieces" : r1(m) + " " + (p?.unit || "m"));

router.post("/", admin, async (req, res) => {
  try {
    const name = text(req.body && req.body.name, 40).trim(); if (!name) throw bad("Give the place a name.");
    const key = name.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 20); if (!key) throw bad("Use letters or numbers in the name.");
    if ((await query("SELECT 1 FROM ax_warehouses WHERE key = $1 OR lower(name) = lower($2)", [key, name])).length) throw bad("There is already a place called " + name + ".");
    await query("INSERT INTO ax_warehouses (key, name, mode, sort) VALUES ($1,$2,'quantity', (SELECT coalesce(max(sort), 0) + 1 FROM ax_warehouses))", [key, name]);
    await event("settings", actor(req), "Stock place " + name + " added (kept by quantity)");
    res.status(201).json({ key });
  } catch (e) { fail(res, e); }
});

router.put("/:key", admin, async (req, res) => {
  try {
    const p = (await query("SELECT key, name, mode, active FROM ax_warehouses WHERE key = $1", [text(req.params.key, 20)]))[0]; if (!p) throw missing("Stock place");
    const name = req.body && "name" in req.body ? text(req.body.name, 40).trim() : p.name; if (!name) throw bad("Give the place a name.");
    const active = req.body && "active" in req.body ? bool(req.body.active) : p.active;
    if (name !== p.name && (await query("SELECT 1 FROM ax_warehouses WHERE lower(name) = lower($1) AND key <> $2", [name, p.key])).length) throw bad("There is already a place called " + name + ".");
    if (!active && p.mode === "scan") throw bad(p.name + " is where goods are packed and scanned, so it stays on.");
    if (!active && (await balances(p.key)).length) throw bad(p.name + " still shows stock. Send it back or count it to nothing first.");
    await query("UPDATE ax_warehouses SET name = $2, active = $3 WHERE key = $1", [p.key, name, active]);
    await event("settings", actor(req), "Stock place " + p.name + (name !== p.name ? " renamed " + name : "") + (active !== p.active ? (active ? " switched on" : " switched off") : ""));
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// The agent's own despatch note, typed by quantity from their paper: it takes the quantity off that place's balance and, when
// it is for an order, counts as sent against the order's lines. A number typed once is refused the second time.
router.post("/:key/notes", stock, async (req, res) => {
  try {
    const b = req.body || {}; const who = actor(req);
    const place = await quantityPlace(text(req.params.key, 20));
    const customer = text(b.customer, 120).trim(); if (!customer) throw bad("Choose the customer.");
    const theirRef = text(b.theirRef, 40).trim(); if (!theirRef) throw bad("Type the number on the agent's note.");
    const leftOn = dayStr(b.leftOn); if (!leftOn) throw bad("Choose the day the goods left."); if (leftOn > saToday()) throw bad("The day the goods left cannot be in the future.");
    const twice = () => query("SELECT id, no FROM ax_dispatches WHERE warehouse = $1 AND upper(their_ref) = upper($2) AND cancelled_at IS NULL", [place.key, theirRef]);
    const dupe = (await twice())[0];
    if (dupe) { res.status(409).json({ error: "Note " + theirRef + " from " + place.name + " has already been typed, as " + dupe.no + ".", existingId: dupe.id }); return; }
    const typed: { code: string; qty: number }[] = (Array.isArray(b.lines) ? b.lines : []).map((l: any) => ({ code: text(l && l.productCode, 60).trim(), qty: num(l && l.qty) || 0 })).filter((l: any) => l.code || l.qty);
    if (!typed.length) throw bad("Add at least one product and quantity.");
    if (typed.length > 50) throw bad("No more than 50 lines on one note.");
    const found = await query("SELECT code, name, unit, piece_len_cm FROM ax_products WHERE upper(code) = ANY($1::text[])", [typed.map((l) => l.code.toUpperCase())]);
    const products = new Map<string, any>(found.map((p: any) => [p.code.toUpperCase(), p]));
    typed.forEach((l, i) => {
      if (!products.has(l.code.toUpperCase())) throw bad("Line " + (i + 1) + ": " + (l.code || "no product") + " is not a product on the list.");
      if (l.qty <= 0) throw bad("Line " + (i + 1) + ": type how much went.");
    });
    // a product sold by the piece is typed in pieces and kept, like everything else, in metres
    for (const l of typed) l.qty = asMetres(products.get(l.code.toUpperCase()), l.qty);

    const orderId = int(b.orderId) || null;
    let orderLines: any[] = [];
    if (orderId) {
      const o = (await query("SELECT id, no, customer FROM ax_orders WHERE id = $1 AND status <> 'cancelled' AND NOT stock_order", [orderId]))[0]; if (!o) throw bad("That order is not open.");
      if (o.customer !== customer) throw bad(o.no + " is " + o.customer + "'s order, not " + customer + "'s.");
      await assertNotHeld("order", o.id, "Order " + o.no);
      orderLines = await query("SELECT l.id, l.product_code AS code, l.qty::float AS qty, coalesce((SELECT sum(s.qty) FROM ax_line_sent s WHERE s.line_id = l.id), 0)::float AS sent FROM ax_order_lines l WHERE l.order_id = $1 AND NOT l.cancelled ORDER BY l.line_no", [orderId]);
    }
    // one typed line can cover two order lines of the same product: the first is filled, the rest goes on the next
    const out: { code: string; name: string; unit: string; qty: number; lineId: number | null }[] = [];
    const over: string[] = [];
    for (const l of typed) {
      const p = products.get(l.code.toUpperCase());
      const put = (qty: number, lineId: number | null) => out.push({ code: p.code, name: p.name, unit: lenOf(p) ? "m" : p.unit || "m", qty, lineId });
      if (!orderId) { put(l.qty, null); continue; }
      const mine = orderLines.filter((x) => x.code === p.code);
      if (!mine.length) throw bad(p.code + " is not on that order. Take the order off, or type it on a separate note.");
      let left = l.qty;
      for (let k = 0; k < mine.length && left > 0; k++) {
        const t = mine[k], take = k === mine.length - 1 ? left : Math.min(left, Math.max(0, t.qty - t.sent));
        if (take > 0) { put(take, t.id); t.sent += take; left -= take; }
      }
      const last = mine[mine.length - 1];
      if (last.sent > last.qty * 1.02 + 0.5) over.push(p.code + " would be " + words(p, last.sent - last.qty) + " over what was ordered");
    }
    // what the place holds against what this note takes
    const need = new Map<string, { code: string; unit: string; qty: number }>();
    for (const l of out) { const key = l.code + "|" + l.unit, n = need.get(key) || { code: l.code, unit: l.unit, qty: 0 }; n.qty += l.qty; need.set(key, n); }
    const held = new Map((await balances(place.key)).map((x) => [x.productCode + "|" + x.unit, x.qty]));
    const short = [...need].filter(([key, n]) => n.qty > (held.get(key) || 0) + 0.001).map(([key, n]) => { const p = products.get(n.code.toUpperCase()); return n.code + ": " + words(p, n.qty) + " going out, " + words(p, held.get(key) || 0) + " there"; });
    if ((short.length || over.length) && !bool(b.confirm)) {
      res.status(409).json({ needsConfirm: true, error: [short.length ? "Below zero at " + place.name + " (" + short.join("; ") + "). A transfer or a count is missing." : "", over.length ? over.join("; ") + "." : ""].filter(Boolean).join(" ") });
      return;
    }
    try {
      const d = await withTx(async (q: Q) => {
        const no = await nextDocNo("DN", q, 5);
        const dn = (await q("INSERT INTO ax_dispatches (no, customer, order_id, note, created_by, mode, kind, warehouse, their_ref, left_on) VALUES ($1,$2,$3,$4,$5,'delivery','agent',$6,$7,$8) RETURNING id, no", [no, customer, orderId, text(b.note, 300), who, place.key, theirRef, leftOn]))[0];
        for (const l of out) await q("INSERT INTO ax_dispatch_lines (dispatch_id, order_id, line_id, product_code, product_name, qty, unit) VALUES ($1,$2,$3,$4,$5,$6,$7)", [dn.id, orderId, l.lineId, l.code, l.name, l.qty, l.unit]);
        for (const n of need.values()) await addMove(q, { warehouse: place.key, productCode: n.code, qty: -n.qty, unit: n.unit, kind: "despatch", dispatchId: dn.id, day: leftOn, who });
        if (orderId) await refreshClosed(q, [orderId]);
        await event("dispatch", who, place.name + " note " + theirRef + " typed as " + no + " for " + customer, { orderId }, q);
        return dn;
      });
      res.status(201).json(d);
    } catch (e: any) { // two people typing the same note at once: the database lets one through
      if (e && e.code === "23505") { const was = (await twice())[0]; res.status(409).json({ error: "Note " + theirRef + " from " + place.name + " has just been typed" + (was ? " as " + was.no : "") + ".", existingId: was?.id }); return; }
      throw e;
    }
  } catch (e) { fail(res, e); }
});

// What to count at a place kept by quantity, and the counts already posted there.
router.get("/:key/count", view, async (req, res) => {
  try {
    const place = await quantityPlace(text(req.params.key, 20));
    const [rows, history] = await Promise.all([balances(place.key), query(`SELECT m.id, m.day::text AS day, m.at, m.who, m.reason, m.product_code AS "productCode", m.qty::float AS diff, m.unit, (SELECT p.piece_len_cm::float FROM ax_products p WHERE p.code = m.product_code AND p.unit = 'each') AS "pieceLenCm"
      FROM ax_stock_moves m WHERE m.warehouse = $1 AND m.kind = 'count' ORDER BY m.id DESC LIMIT 100`, [place.key])]);
    res.json({ place, rows, history });
  } catch (e) { fail(res, e); }
});

// The agent's count. Each product counted is set to what was found: the difference is kept as a move, with who and why. The first
// count is the opening stock. Type the agent's despatch notes first, because the count is compared with the balance as it is now.
router.post("/:key/counts", post, async (req, res) => {
  try {
    const b = req.body || {}; const who = actor(req);
    const place = await quantityPlace(text(req.params.key, 20));
    const reason = text(b.reason, 200).trim(); if (!reason) throw bad("Say why, or where the count came from.");
    const typed: { code: string; qty: number }[] = (Array.isArray(b.lines) ? b.lines : []).map((l: any) => ({ code: text(l && l.productCode, 60).trim(), qty: num(l && l.qty) })).filter((l: any) => l.code);
    if (!typed.length) throw bad("Type at least one count.");
    if (typed.length > 500) throw bad("No more than 500 products in one count.");
    const found = await query("SELECT code, unit, piece_len_cm FROM ax_products WHERE upper(code) = ANY($1::text[])", [typed.map((l) => l.code.toUpperCase())]);
    const products = new Map<string, any>(found.map((p: any) => [p.code.toUpperCase(), p]));
    const seen = new Set<string>();
    typed.forEach((l, i) => {
      const p = products.get(l.code.toUpperCase()); if (!p) throw bad("Line " + (i + 1) + ": " + l.code + " is not a product on the list.");
      if (l.qty === null || !(l.qty >= 0)) throw bad("Line " + (i + 1) + ": type how much was counted (0 if none).");
      if (seen.has(p.code)) throw bad(p.code + " is counted twice. Add the two together on one line."); seen.add(p.code);
    });
    const differences = await withTx(async (q: Q) => {
      await q("SELECT pg_advisory_xact_lock(hashtext('ax_count_' || $1))", [place.key]); // two counts posted at once cannot both work from the same balance
      const held = new Map((await balances(place.key, q)).map((x) => [x.productCode + "|" + x.unit, x.qty]));
      const out: { productCode: string; unit: string; was: number; counted: number; diff: number; pieceLenCm: number | null }[] = [];
      for (const l of typed) {
        const p = products.get(l.code.toUpperCase()), unit = lenOf(p) ? "m" : p.unit || "m", was = held.get(p.code + "|" + unit) || 0, counted = asMetres(p, l.qty!), diff = Math.round((counted - was) * 100) / 100;
        await addMove(q, { warehouse: place.key, productCode: p.code, qty: diff, unit, kind: "count", reason, who });
        out.push({ productCode: p.code, unit, was, counted, diff, pieceLenCm: lenOf(p) || null });
      }
      await event("dispatch", who, place.name + " counted: " + out.length + " products, " + out.filter((x) => x.diff !== 0).length + " different. " + reason, {}, q);
      return out;
    });
    res.status(201).json({ differences });
  } catch (e) { fail(res, e); }
});

export default router;
