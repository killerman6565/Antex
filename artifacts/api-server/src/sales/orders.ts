import type { IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { audit } from "../lib/audit";
import { nextDocNo } from "../lib/docNumbers";
import { skuFor, skusOfJob } from "../fg/skus";
import { text, num, fail, bad, missing, isDay, saToday, round2 } from "../purchasing/util";

// Sales orders by SKU: the customer's order (customer PO, sub-customer or store, required date, DC booking) with a line for each style, colour and size, allocation
// of finished goods stock to them, and the status that follows from what has been allocated, shipped and invoiced. Registered on the /api/sales router.
type Q = (text: string, params?: unknown[]) => Promise<any[]>;
const money = round2;

// Available to sell: finished goods firsts on hand less what is already allocated to orders.
export async function atsOf(skuIds: string[], q: Q = query): Promise<Map<string, { onHand: number; allocated: number; ats: number }>> {
  const out = new Map<string, { onHand: number; allocated: number; ats: number }>();
  if (!skuIds.length) return out;
  const hand = await q("SELECT sku_id, COALESCE(SUM(qty),0)::int AS q FROM stock_txns WHERE sku_id = ANY($1::text[]) AND grade = 'first' GROUP BY sku_id", [skuIds]);
  const al = await q("SELECT sku_id, COALESCE(SUM(qty),0)::int AS q FROM allocations WHERE sku_id = ANY($1::text[]) GROUP BY sku_id", [skuIds]);
  for (const id of skuIds) {
    const h = Number((hand.find((x) => x.sku_id === id) || { q: 0 }).q), a = Number((al.find((x) => x.sku_id === id) || { q: 0 }).q);
    out.set(id, { onHand: h, allocated: a, ats: Math.max(0, h - a) });
  }
  return out;
}

export async function recomputeSo(id: number, q: Q = query): Promise<string> {
  const so = (await q("SELECT status FROM sales_orders WHERE id = $1", [id]))[0];
  if (!so) return "";
  if (["cancelled", "closed"].includes(so.status)) return so.status;
  const ls = await q("SELECT qty_ordered, qty_allocated, qty_shipped, qty_invoiced FROM sales_order_lines WHERE sales_order_id = $1", [id]);
  let st = "open";
  if (ls.length) {
    const allShipped = ls.every((l) => l.qty_shipped >= l.qty_ordered), anyShipped = ls.some((l) => l.qty_shipped > 0);
    if (allShipped) st = ls.every((l) => l.qty_invoiced >= l.qty_shipped) && ls.some((l) => l.qty_invoiced > 0) ? "invoiced" : "shipped";
    else if (anyShipped) st = "part_shipped";
    else if (ls.every((l) => l.qty_allocated >= l.qty_ordered)) st = "allocated";
    else if (ls.some((l) => l.qty_allocated > 0)) st = "part_allocated";
  }
  await q("UPDATE sales_orders SET status = $2 WHERE id = $1", [id, st]);
  return st;
}

const SKU_SQL = "SELECT s.id, s.sku_code, s.barcode, s.size, s.selling_price, st.style_no, st.name AS style_name, COALESCE(cw.name, cw.code, '') AS colour FROM skus s LEFT JOIN styles st ON st.id = s.style_id LEFT JOIN style_colourways cw ON cw.id = NULLIF(s.colourway_id,'')";

export function registerSalesOrders(router: IRouter) {
  const view = requirePerm("sales.view");
  const edit = requirePerm("sales.edit");
  const actor = (req: any) => text(req.body && req.body.by, 80) || "Demo user";

  const HEAD = "SELECT o.*, c.name AS customer_name, c.code AS customer_code, j.order_no AS job_no, to_char(o.required_by,'YYYY-MM-DD') AS required_s, to_char(o.ordered_at,'YYYY-MM-DD') AS ordered_s, (SELECT COALESCE(SUM(l.qty_ordered * l.unit_price),0) FROM sales_order_lines l WHERE l.sales_order_id = o.id) AS value, (SELECT COALESCE(SUM(l.qty_ordered),0)::int FROM sales_order_lines l WHERE l.sales_order_id = o.id) AS units, (SELECT COALESCE(SUM(l.qty_shipped),0)::int FROM sales_order_lines l WHERE l.sales_order_id = o.id) AS shipped FROM sales_orders o LEFT JOIN customers c ON c.id = o.customer_id LEFT JOIN orders j ON j.id = o.order_id";
  const headOut = (o: any) => ({ id: Number(o.id), soNo: o.so_no, customerId: o.customer_id, customerName: o.customer_name || "", customerCode: o.customer_code || "", subCustomer: o.sub_customer, customerPo: o.customer_po, jobId: o.order_id, jobNo: o.job_no || "", status: o.status, orderedAt: o.ordered_s, requiredBy: o.required_s, shipToCode: o.ship_to_code, dcBookingRef: o.dc_booking_ref, dcBookingAt: o.dc_booking_at, currency: o.currency, vatTreatment: o.vat_treatment, notes: o.notes, createdBy: o.created_by, value: money(Number(o.value)), units: o.units, shipped: o.shipped });

  router.get("/sales-orders", view, async (req, res) => {
    try {
      const where: string[] = []; const vals: unknown[] = [];
      if (text(req.query.status)) { vals.push(text(req.query.status, 20)); where.push("o.status = $" + vals.length); }
      if (text(req.query.customerId)) { vals.push(text(req.query.customerId, 60)); where.push("o.customer_id = $" + vals.length); }
      if (text(req.query.q)) { vals.push("%" + text(req.query.q, 60) + "%"); where.push("(o.so_no ILIKE $" + vals.length + " OR o.customer_po ILIKE $" + vals.length + " OR c.name ILIKE $" + vals.length + ")"); }
      res.json((await query(HEAD + (where.length ? " WHERE " + where.join(" AND ") : "") + " ORDER BY o.id DESC LIMIT 500", vals)).map(headOut));
    } catch (e) { fail(res, e); }
  });

  async function loadSo(id: number) {
    const o = (await query(HEAD + " WHERE o.id = $1", [id]))[0];
    if (!o) throw missing("Sales order");
    const lines = await query("SELECT l.*, s.sku_code, s.barcode, s.size, st.style_no, st.name AS style_name, COALESCE(cw.name, cw.code, '') AS colour FROM sales_order_lines l JOIN skus s ON s.id = l.sku_id LEFT JOIN styles st ON st.id = s.style_id LEFT JOIN style_colourways cw ON cw.id = NULLIF(s.colourway_id,'') WHERE l.sales_order_id = $1 ORDER BY st.style_no, colour, s.size, l.id", [id]);
    const ats = await atsOf(lines.map((l) => l.sku_id));
    return { o, lines: lines.map((l) => ({ id: Number(l.id), skuId: l.sku_id, skuCode: l.sku_code, barcode: l.barcode, style: l.style_no, styleName: l.style_name, colour: l.colour, size: l.size, qtyOrdered: l.qty_ordered, qtyAllocated: l.qty_allocated, qtyPicked: l.qty_picked, qtyShipped: l.qty_shipped, qtyInvoiced: l.qty_invoiced, unitPrice: Number(l.unit_price), customerSku: l.customer_sku, lineTotal: money(l.qty_ordered * Number(l.unit_price)), ats: (ats.get(l.sku_id) || { ats: 0 }).ats })) };
  }

  router.get("/sales-orders/:id", view, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const { o, lines } = await loadSo(id);
      const picks = await query("SELECT id, pick_no, status, created_at FROM fg_picks WHERE sales_order_id = $1 ORDER BY id", [id]);
      const ships = await query("SELECT DISTINCT s.id, s.ship_no, s.status, s.shipped_at FROM shipments s WHERE s.sales_order_ids @> to_jsonb($1::bigint) ORDER BY s.id", [id]);
      const goods = money(lines.reduce((a, l) => a + l.lineTotal, 0));
      // Same rule as the invoices: a zero-rated or exempt customer pays no VAT, everyone else 15%.
      const vatRate = /^[ze]/i.test(String(o.vat_treatment || "")) ? 0 : 0.15;
      res.json({ ...headOut(o), lines, picks:picks.map((p) => ({ id: Number(p.id), pickNo: p.pick_no, status: p.status, createdAt: p.created_at })), shipments: ships.map((s) => ({ id: Number(s.id), shipNo: s.ship_no, status: s.status, shippedAt: s.shipped_at })), goods, vat: money(goods * vatRate), total: money(goods * (1 + vatRate)) });
    } catch (e) { fail(res, e); }
  });

  type LineIn = { skuId?: string; styleId?: string; colourwayId?: string; size?: string; qty?: unknown; unitPrice?: unknown; customerSku?: string };
  async function writeLines(q: Q, soId: number, lines: LineIn[], existing: any[]) {
    const seen = new Set<string>();
    for (const [i, l] of lines.entries()) {
      const qty = Number(l.qty);
      if (!Number.isInteger(qty) || qty < 1) throw bad("Line " + (i + 1) + ": the quantity must be a whole number, 1 or more.");
      const skuId = l.skuId || (await skuFor(text(l.styleId, 60), text(l.colourwayId, 60), text(l.size, 12), num(l.unitPrice), q));
      if (!(await q("SELECT 1 FROM skus WHERE id = $1", [skuId])).length) throw bad("Line " + (i + 1) + ": that SKU does not exist.");
      if (seen.has(skuId)) throw bad("Line " + (i + 1) + ": that SKU is on this order twice. Add the quantities together.");
      seen.add(skuId);
      let price = num(l.unitPrice);
      if (price === null) price = Number((await q("SELECT selling_price FROM skus WHERE id = $1", [skuId]))[0].selling_price ?? 0);
      if (price < 0) throw bad("Line " + (i + 1) + ": the price cannot be negative.");
      const old = existing.find((x) => x.sku_id === skuId);
      if (old) {
        if (qty < old.qty_shipped) throw bad("Line " + (i + 1) + ": " + qty + " is less than the " + old.qty_shipped + " already shipped.");
        if (qty < old.qty_allocated) await q("DELETE FROM allocations WHERE so_line_id = $1", [old.id]), await q("UPDATE sales_order_lines SET qty_allocated = 0 WHERE id = $1", [old.id]);
        await q("UPDATE sales_order_lines SET qty_ordered = $2, unit_price = $3, customer_sku = $4 WHERE id = $1", [old.id, qty, price, text(l.customerSku, 60)]);
      } else await q("INSERT INTO sales_order_lines (sales_order_id, sku_id, qty_ordered, unit_price, customer_sku) VALUES ($1,$2,$3,$4,$5)", [soId, skuId, qty, price, text(l.customerSku, 60)]);
    }
    for (const old of existing) if (!seen.has(old.sku_id)) {
      if (old.qty_shipped > 0 || old.qty_picked > 0) throw bad("A line with stock picked or shipped cannot be removed.");
      await q("DELETE FROM sales_order_lines WHERE id = $1", [old.id]);
    }
  }

  async function createSo(b: any, by: string): Promise<number> {
    const customer = (await query("SELECT * FROM customers WHERE id = $1", [text(b.customerId, 60)]))[0];
    if (!customer) throw bad("Choose the customer.");
    const lines: LineIn[] = Array.isArray(b.lines) ? b.lines : [];
    if (!lines.length) throw bad("A sales order needs at least one line.");
    if (b.requiredBy && !isDay(b.requiredBy)) throw bad("The required date must be yyyy-mm-dd.");
    const jobId = num(b.orderId);
    if (jobId !== null && !(await query("SELECT 1 FROM orders WHERE id = $1", [jobId])).length) throw bad("That job does not exist.");
    return withTx(async (q) => {
      const no = await nextDocNo("SO", q);
      const ins = await q("INSERT INTO sales_orders (so_no, customer_id, sub_customer, customer_po, order_id, required_by, ship_to_code, dc_booking_ref, currency, vat_treatment, notes, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id", [no, customer.id, text(b.subCustomer, 120), text(b.customerPo, 60), jobId, b.requiredBy || null, text(b.shipToCode, 30), text(b.dcBookingRef, 60), customer.currency || "ZAR", customer.vat_treatment || "STANDARD", text(b.notes, 400), by]);
      await writeLines(q, Number(ins[0].id), lines, []);
      await recomputeSo(Number(ins[0].id), q);
      return Number(ins[0].id);
    });
  }

  router.post("/sales-orders", edit, async (req, res) => {
    try { const id = await createSo(req.body || {}, actor(req)); await audit(req, "create", "sales_order", id); const { o } = await loadSo(id); res.status(201).json(headOut(o)); } catch (e) { fail(res, e); }
  });

  // A sales order from a job: one line for each colour and size the job orders, at the job's price (or the SKU's).
  router.post("/sales-orders/from-job", edit, async (req, res) => {
    try {
      const b = req.body || {};
      const jobId = num(b.orderId);
      if (jobId === null) throw bad("Choose a job.");
      const job = (await query("SELECT id, customer_id, delivery_date FROM orders WHERE id = $1", [jobId]))[0];
      if (!job) throw missing("Job");
      if (!job.customer_id) throw bad("The job has no customer set.");
      if ((await query("SELECT 1 FROM sales_orders WHERE order_id = $1 AND status <> 'cancelled'", [jobId])).length && !b.another) throw bad("This job already has a sales order. Tick \"another\" to make a second.");
      const skus = (await skusOfJob(jobId)).filter((s) => s.ordered > 0);
      if (!skus.length) throw bad("The job has no units ordered.");
      const id = await createSo({ customerId: job.customer_id, orderId: jobId, customerPo: text(b.customerPo, 60), requiredBy: b.requiredBy || (isDay(job.delivery_date) ? job.delivery_date : null), shipToCode: b.shipToCode, lines: skus.map((s) => ({ skuId: s.skuId, qty: s.ordered, unitPrice: s.price })) }, actor(req));
      await audit(req, "create", "sales_order", id, null, { fromJob: jobId });
      const { o } = await loadSo(id); res.status(201).json(headOut(o));
    } catch (e) { fail(res, e); }
  });

  router.put("/sales-orders/:id", edit, async (req, res) => {
    try {
      const id = Number(req.params.id), b = req.body || {};
      const so = (await query("SELECT * FROM sales_orders WHERE id = $1", [id]))[0];
      if (!so) throw missing("Sales order");
      if (["shipped", "invoiced", "closed", "cancelled"].includes(so.status)) throw bad("A " + so.status + " order cannot be changed.");
      if (b.requiredBy && !isDay(b.requiredBy)) throw bad("The required date must be yyyy-mm-dd.");
      await withTx(async (q) => {
        await q("UPDATE sales_orders SET sub_customer = $2, customer_po = $3, required_by = $4, ship_to_code = $5, dc_booking_ref = $6, notes = $7 WHERE id = $1", [id, b.subCustomer === undefined ? so.sub_customer : text(b.subCustomer, 120), b.customerPo === undefined ? so.customer_po : text(b.customerPo, 60), b.requiredBy === undefined ? so.required_by : b.requiredBy || null, b.shipToCode === undefined ? so.ship_to_code : text(b.shipToCode, 30), b.dcBookingRef === undefined ? so.dc_booking_ref : text(b.dcBookingRef, 60), b.notes === undefined ? so.notes : text(b.notes, 400)]);
        if (Array.isArray(b.lines)) { if (!b.lines.length) throw bad("A sales order needs at least one line."); await writeLines(q, id, b.lines, await q("SELECT * FROM sales_order_lines WHERE sales_order_id = $1", [id])); }
        await recomputeSo(id, q);
      });
      await audit(req, "update", "sales_order", id);
      const { o } = await loadSo(id); res.json(headOut(o));
    } catch (e) { fail(res, e); }
  });

  router.post("/sales-orders/:id/cancel", edit, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const so = (await query("SELECT status FROM sales_orders WHERE id = $1", [id]))[0];
      if (!so) throw missing("Sales order");
      if (so.status === "cancelled") throw bad("It is already cancelled.");
      if ((await query("SELECT 1 FROM sales_order_lines WHERE sales_order_id = $1 AND (qty_shipped > 0 OR qty_picked > 0)", [id])).length) throw bad("Stock has been picked or shipped on this order, so it cannot be cancelled.");
      await withTx(async (q) => { await q("DELETE FROM allocations WHERE so_line_id IN (SELECT id FROM sales_order_lines WHERE sales_order_id = $1)", [id]); await q("UPDATE sales_order_lines SET qty_allocated = 0 WHERE sales_order_id = $1", [id]); await q("UPDATE sales_orders SET status = 'cancelled', notes = CASE WHEN $2 = '' THEN notes ELSE notes || E'\\nCancelled: ' || $2 END WHERE id = $1", [id, text(req.body && req.body.reason, 200)]); });
      await audit(req, "cancel", "sales_order", id);
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });

  // Allocation: reserve finished goods firsts for the order. { auto: true } takes what it can for every line, or { lines: [{ lineId, qty }] }.
  router.post("/sales-orders/:id/allocate", edit, async (req, res) => {
    try {
      const id = Number(req.params.id), b = req.body || {};
      if (!b.auto && !(Array.isArray(b.lines) && b.lines.length)) throw bad("Say what to allocate.");
      const result = await withTx(async (q) => {
        // Lock the order, then read its status and lines, so two overlapping allocations take turns and the second sees the first one's numbers.
        const so = (await q("SELECT status FROM sales_orders WHERE id = $1 FOR UPDATE", [id]))[0];
        if (!so) throw missing("Sales order");
        if (["cancelled", "closed", "shipped", "invoiced"].includes(so.status)) throw bad("A " + so.status + " order cannot be allocated.");
        const lines = await q("SELECT * FROM sales_order_lines WHERE sales_order_id = $1 ORDER BY id", [id]);
        const want = b.auto ? lines.map((l) => ({ lineId: Number(l.id), qty: l.qty_ordered - l.qty_shipped - l.qty_allocated })) : b.lines.map((x: any) => ({ lineId: Number(x.lineId), qty: Number(x.qty) }));
        if (!want.length) throw bad("Say what to allocate.");
        const done: { lineId: number; qty: number }[] = [];
        const takenByLine = new Map<number, number>();
        for (const w of want) {
          const l = lines.find((x) => Number(x.id) === w.lineId);
          if (!l) throw bad("Line " + w.lineId + " is not on this order.");
          if (!Number.isInteger(w.qty) || w.qty < 0) throw bad("The quantity must be a whole number, 0 or more.");
          const open = l.qty_ordered - l.qty_shipped - l.qty_allocated - (takenByLine.get(w.lineId) || 0);
          // One SKU is sold to one order at a time, so two orders cannot both claim the last units.
          await q("SELECT pg_advisory_xact_lock(hashtext($1))", ["fg-ats:" + l.sku_id]);
          const ats = (await atsOf([l.sku_id], q)).get(l.sku_id)!.ats;
          let take = Math.min(w.qty, open, ats);
          if (!b.auto && w.qty > Math.min(open, ats)) throw bad("Only " + Math.min(open, ats) + " of " + l.sku_id + " can be allocated (open on the order " + open + ", available to sell " + ats + ").");
          if (take <= 0) continue;
          await q("INSERT INTO allocations (so_line_id, sku_id, qty) VALUES ($1,$2,$3)", [l.id, l.sku_id, take]);
          const capped = await q("UPDATE sales_order_lines SET qty_allocated = qty_allocated + $2 WHERE id = $1 AND qty_allocated + $2 + qty_shipped <= qty_ordered RETURNING id", [l.id, take]);
          if (!capped.length) throw bad("That would allocate more than the order asks for.");
          takenByLine.set(w.lineId, (takenByLine.get(w.lineId) || 0) + take);
          done.push({ lineId: w.lineId, qty: take });
        }
        await recomputeSo(id, q);
        return done;
      });
      await audit(req, "allocate", "sales_order", id, null, { lines: result.length });
      res.json({ allocated: result, status: (await query("SELECT status FROM sales_orders WHERE id = $1", [id]))[0].status });
    } catch (e) { fail(res, e); }
  });

  router.post("/sales-orders/:id/unallocate", edit, async (req, res) => {
    try {
      const id = Number(req.params.id), lineId = Number(req.body && req.body.lineId), qty = Number(req.body && req.body.qty);
      const l = (await query("SELECT * FROM sales_order_lines WHERE id = $1 AND sales_order_id = $2", [lineId, id]))[0];
      if (!l) throw bad("That line is not on this order.");
      if (!Number.isInteger(qty) || qty < 1) throw bad("Enter how many to release.");
      if (qty > l.qty_allocated - l.qty_picked) throw bad("Only " + (l.qty_allocated - l.qty_picked) + " can be released: the rest is already picked.");
      await withTx(async (q) => {
        let left = qty;
        for (const a of await q("SELECT id, qty FROM allocations WHERE so_line_id = $1 ORDER BY id DESC", [lineId])) { if (left <= 0) break; const t = Math.min(left, a.qty); if (t === a.qty) await q("DELETE FROM allocations WHERE id = $1", [a.id]); else await q("UPDATE allocations SET qty = qty - $2 WHERE id = $1", [a.id, t]); left -= t; }
        await q("UPDATE sales_order_lines SET qty_allocated = qty_allocated - $2 WHERE id = $1", [lineId, qty]);
        await recomputeSo(id, q);
      });
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });

  router.get("/ats", view, async (req, res) => {
    try {
      const ids = text(req.query.skuIds, 2000).split(",").filter(Boolean);
      const m = await atsOf(ids);
      res.json(Array.from(m.entries()).map(([skuId, v]) => ({ skuId, ...v })));
    } catch (e) { fail(res, e); }
  });

  // ---- order import with the customer's own codes ----
  // rows: [{ customerPo, theirStyle, theirColour, theirSize, qty, price, shipToCode, requiredBy, customerSku }]. The customer's styles, colours and sizes are turned into
  // ours through the cross-references (kind STYLE, COLOUR, SIZE); a value with no cross-reference must already be ours. All rows are checked first: nothing is made if any fail.
  router.post("/sales-orders/import", edit, async (req, res) => {
    try {
      const b = req.body || {};
      const customer = (await query("SELECT id FROM customers WHERE id = $1", [text(b.customerId, 60)]))[0];
      if (!customer) throw bad("Choose the customer.");
      const rows: any[] = Array.isArray(b.rows) ? b.rows : [];
      if (!rows.length) throw bad("There are no rows to import.");
      const xr = await query("SELECT kind, our_value, their_value FROM xrefs WHERE customer_id = $1 AND active", [customer.id]);
      const ours = (kind: string, v: string) => { const x = xr.find((r) => r.kind === kind && r.their_value.toLowerCase() === v.toLowerCase()); return x ? x.our_value : v; };
      const rejected: { row: number; error: string }[] = [];
      const groups = new Map<string, { customerPo: string; shipToCode: string; requiredBy: string | null; lines: Map<string, LineIn> }>();
      for (const [i, r] of rows.entries()) {
        const rowNo = i + 1;
        const styleNo = ours("STYLE", text(r.theirStyle, 60)), colour = ours("COLOUR", text(r.theirColour, 60)), size = ours("SIZE", text(r.theirSize, 12));
        const qty = Number(r.qty), price = num(r.price);
        if (!styleNo || !size) { rejected.push({ row: rowNo, error: "The style and the size are required." }); continue; }
        if (!Number.isInteger(qty) || qty < 1) { rejected.push({ row: rowNo, error: "The quantity must be a whole number, 1 or more." }); continue; }
        if (r.requiredBy && !isDay(r.requiredBy)) { rejected.push({ row: rowNo, error: "The required date must be yyyy-mm-dd." }); continue; }
        const st = (await query("SELECT id FROM styles WHERE lower(style_no) = lower($1) AND (customer_id = $2 OR customer_id = '')", [styleNo, customer.id]))[0];
        if (!st) { rejected.push({ row: rowNo, error: "No style " + styleNo + (styleNo !== text(r.theirStyle, 60) ? " (their " + text(r.theirStyle, 60) + ")" : "") + " for this customer. Add a cross-reference or the style." }); continue; }
        let cw = "";
        if (colour) { const c = (await query("SELECT id FROM style_colourways WHERE style_id = $1 AND (lower(code) = lower($2) OR lower(name) = lower($2))", [st.id, colour]))[0]; if (!c) { rejected.push({ row: rowNo, error: "Style " + styleNo + " has no colour " + colour + "." }); continue; } cw = c.id; }
        const key = [text(r.customerPo, 60), text(r.shipToCode, 30)].join("|");
        const g = groups.get(key) || { customerPo: text(r.customerPo, 60), shipToCode: text(r.shipToCode, 30), requiredBy: r.requiredBy || null, lines: new Map<string, LineIn>() };
        const lk = st.id + "|" + cw + "|" + size.toLowerCase();
        if (g.lines.has(lk)) { rejected.push({ row: rowNo, error: "That style, colour and size is on the file twice for the same PO." }); continue; }
        g.lines.set(lk, { styleId: st.id, colourwayId: cw, size, qty, unitPrice: price, customerSku: text(r.customerSku, 60) });
        groups.set(key, g);
      }
      if (rejected.length) { res.status(400).json({ error: rejected.length + " row(s) have problems. Nothing was imported.", rejected }); return; }
      const made: { soNo: string; id: number; lines: number }[] = [];
      for (const g of groups.values()) { const id = await createSo({ customerId: customer.id, customerPo: g.customerPo, shipToCode: g.shipToCode, requiredBy: g.requiredBy, lines: Array.from(g.lines.values()), notes: "Imported" }, actor(req)); const { o } = await loadSo(id); made.push({ soNo: o.so_no, id, lines: g.lines.size }); }
      await audit(req, "import", "sales_order", made.map((m) => m.soNo).join(","));
      res.status(201).json({ created: made });
    } catch (e) { fail(res, e); }
  });

  // Cross-references: what a customer calls our styles, colours and sizes.
  router.get("/customers/:id/xrefs", view, async (req, res) => {
    try { res.json((await query("SELECT id, kind, our_value, their_value, active FROM xrefs WHERE customer_id = $1 ORDER BY kind, our_value", [String(req.params.id)])).map((x) => ({ id: Number(x.id), kind: x.kind, ourValue: x.our_value, theirValue: x.their_value, active: x.active }))); } catch (e) { fail(res, e); }
  });
  router.post("/customers/:id/xrefs", edit, async (req, res) => {
    try {
      const kind = text(req.body && req.body.kind, 10).toUpperCase(), our = text(req.body && req.body.ourValue, 80), their = text(req.body && req.body.theirValue, 80);
      if (!["SIZE", "COLOUR", "STYLE", "SKU", "BARCODE"].includes(kind)) throw bad("The kind must be SIZE, COLOUR, STYLE, SKU or BARCODE.");
      if (!our || !their) throw bad("Both values are required.");
      if (!(await query("SELECT 1 FROM customers WHERE id = $1", [String(req.params.id)])).length) throw missing("Customer");
      if ((await query("SELECT 1 FROM xrefs WHERE customer_id = $1 AND kind = $2 AND lower(their_value) = lower($3) AND active", [String(req.params.id), kind, their])).length) throw bad("The customer's " + their + " is already cross-referenced.");
      const r = await query("INSERT INTO xrefs (customer_id, kind, our_value, their_value) VALUES ($1,$2,$3,$4) RETURNING id", [String(req.params.id), kind, our, their]);
      res.status(201).json({ id: Number(r[0].id) });
    } catch (e) { fail(res, e); }
  });
  router.delete("/customers/:id/xrefs/:xid", edit, async (req, res) => {
    try { const r = await query("DELETE FROM xrefs WHERE id = $1 AND customer_id = $2 RETURNING id", [Number(req.params.xid), String(req.params.id)]); if (!r.length) throw missing("Cross-reference"); res.json({ ok: true }); } catch (e) { fail(res, e); }
  });
}
