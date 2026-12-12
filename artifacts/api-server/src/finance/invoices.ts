import type { IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { audit } from "../lib/audit";
import { nextDocNo } from "../lib/docNumbers";
import { recomputeSo } from "../sales/orders";
import { cmtPosition, invoicedOnOp } from "./cmt";
import { text, num, fail, bad, missing, isDay, saToday, round2 } from "../purchasing/util";
import { getSettings } from "../appSettings";
import { accountingExport, FORMATS } from "./accountingFormats";
import { mergeLines, lineOfKind, SPECIAL, LEGACY, clearRateCache } from "../costing/rate";

type Q = (t: string, p?: unknown[]) => Promise<any[]>;
const money = round2;
const VAT: Record<string, number> = { S15: 0.15, Z0: 0, EX: 0 };
const vatCodeOf = (treatment: string) => (/^z/i.test(treatment || "") ? "Z0" : /^e/i.test(treatment || "") ? "EX" : "S15");
const addDays = (day: string, n: number) => { const d = new Date(day + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);

export async function settings(q: Q = query) {
  const r = await q("SELECT key, value FROM finance_settings");
  const m = new Map(r.map((x) => [x.key, Number(x.value)]));
  return { priceTolerancePct: m.get("price_tolerance_pct") ?? 1, qtyTolerancePct: m.get("qty_tolerance_pct") ?? 0 };
}

// Totals from lines: each line's VAT by its code.
function totalsOf(lines: { amount: number; vatCode: string }[]) {
  const subtotal = money(lines.reduce((a, l) => a + l.amount, 0));
  const vat = money(lines.reduce((a, l) => a + l.amount * (VAT[l.vatCode] ?? 0), 0));
  return { subtotal, vat, total: money(subtotal + vat) };
}

const INV_SQL = `SELECT i.*, to_char(i.date,'YYYY-MM-DD') AS date_s, to_char(i.due_date,'YYYY-MM-DD') AS due_s, to_char(i.approved_at,'YYYY-MM-DD HH24:MI') AS approved_s,
  COALESCE(c.name, v.name, '') AS cp_name, COALESCE(c.code, v.code, '') AS cp_code, COALESCE(c.vat_no, '') AS cp_vat_no, COALESCE(rc.name, '') AS dispute_reason,
  COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = i.id),0) AS paid,
  COALESCE((SELECT SUM(cn.total) FROM invoices cn WHERE cn.against_id = i.id AND cn.status <> 'void'),0) AS credited
  FROM invoices i LEFT JOIN customers c ON (i.counterparty_type = 'customer' AND c.id = i.counterparty_id) LEFT JOIN vendors v ON (i.counterparty_type = 'vendor' AND v.id = i.counterparty_id) LEFT JOIN reason_codes rc ON rc.id = i.dispute_reason_id`;
/** The rate to the base currency for a currency, 1 for the base itself. A currency with no rate set is refused, so nothing is converted by guesswork. */
async function fxFor(currency: string, q: Q = query): Promise<number> {
  const base = String((await getSettings())["finance.baseCurrency"] || "ZAR");
  if (!currency || currency === base) return 1;
  const r = await q("SELECT rate FROM fx_rates WHERE currency = $1", [currency]);
  if (!r.length) throw bad("There is no exchange rate for " + currency + " yet. Set it in Settings, Business rules.");
  return Number(r[0].rate);
}
/** Where a bill line can be allocated: a utility (also writes the meter reading), waste removal (also writes the waste entry), or any cost category in Costing settings. The wages lines are left out: they are payroll, not bills. */
export async function allocLabels(): Promise<Record<string, string>> {
  const r = (await query("SELECT data FROM costing_settings WHERE key = 'factory'").catch(() => [] as any[]))[0];
  const out: Record<string, string> = { utility: "Utility (meter reading)", waste: "Waste removal" };
  for (const l of mergeLines(r && r.data ? r.data.costLines : [])) if (l.group !== "Salaries and wages" && l.id !== "l4" && l.id !== "w1") out[l.id] = l.name;
  return out;
}
/** Legacy kinds from before the categories were the cost lines are shown under their line. */
const labelOf = (labels: Record<string, string>, k: string) => labels[k] || labels[LEGACY[k] || ""] || (SPECIAL[k] ? labels[k] : "") || k;
const isCredit = (k: string) => k === "customer_credit" || k === "vendor_credit";
const invOut = (i: any) => {
  const paid = Number(i.paid), credited = Number(i.credited), total = Number(i.total);
  return { id: Number(i.id), invNo: i.inv_no, direction: i.direction, kind: i.kind, counterpartyId: i.counterparty_id, counterparty: i.cp_name, counterpartyCode: i.cp_code, vatNo: i.cp_vat_no, orderId: i.order_id, shipmentId: i.shipment_id === null ? null : Number(i.shipment_id), cmtOpId: i.cmt_op_id === null ? null : Number(i.cmt_op_id), poId: i.po_id === null ? null : Number(i.po_id), againstId: i.against_id === null ? null : Number(i.against_id),
    date: i.date_s, dueDate: i.due_s, termsDays: i.terms_days, currency: i.currency, subtotal: Number(i.subtotal), vat: Number(i.vat), total, status: i.status, disputeReasonId: i.dispute_reason_id, disputeReason: i.dispute_reason, disputeNote: i.dispute_note,
    reference: i.reference, approvedBy: i.approved_by, approvedAt: i.approved_s, exportedAt: i.exported_at, accountingRef: i.accounting_ref, notes: i.notes, createdBy: i.created_by, paid, credited, balance: isCredit(i.kind) || i.status === "void" || i.status === "draft" ? 0 : money(total - paid - credited), fxRate: Number(i.fx_rate ?? 1), balanceBase: isCredit(i.kind) || i.status === "void" || i.status === "draft" ? 0 : money((total - paid - credited) * Number(i.fx_rate ?? 1)) };
};

async function refreshStatus(id: number, q: Q = query) {
  const i = (await q(INV_SQL + " WHERE i.id = $1", [id]))[0];
  if (!i || i.status === "void" || isCredit(i.kind)) return;
  const o = invOut(i);
  let st = i.status;
  if (o.balance <= 0.005 && (o.paid > 0 || o.credited > 0)) st = "paid";
  else if (o.paid > 0) st = "part_paid";
  else if (["paid", "part_paid"].includes(i.status)) st = i.direction === "out" ? "issued" : "approved";
  if (st !== i.status) await q("UPDATE invoices SET status = $2 WHERE id = $1", [id, st]);
}

export function registerInvoices(router: IRouter) {
  const view = requirePerm("finance.view");
  const issue = requirePerm("invoice.issue");
  const match = requirePerm("invoice.match");
  const edit = requirePerm("finance.edit");
  const actor = (req: any) => text(req.body && req.body.by, 80) || "Demo user";
  const dayOrToday = (v: unknown, label = "The date") => { const d = v ? String(v) : saToday(); if (!isDay(d)) throw bad(label + " must be yyyy-mm-dd."); if (d > saToday()) throw bad(label + " cannot be in the future."); if (d < addDays(saToday(), -400)) throw bad(label + " is more than a year back."); return d; };

  // Currency, its rate and whether the invoice starts as a draft: from the request, else the customer's currency and the factory's default.
  async function invoiceOptions(b: any, cust: any) {
    const st = await getSettings();
    const base = String(st["finance.baseCurrency"] || "ZAR");
    const currency = (text(b.currency, 3) || cust.currency || base).toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw bad("The currency must be a three-letter code such as ZAR or USD.");
    const status = b.status === "draft" ? "draft" : b.status === "issued" ? "issued" : String(st["invoice.defaultStatus"] || "issued") === "draft" ? "draft" : "issued";
    return { currency, fx: await fxFor(currency), status, base };
  }

  // ---------- lookups and settings ----------
  router.get("/lookups", view, async (_req, res) => {
    try {
      res.json({
        customers: (await query("SELECT id, code, name, payment_terms_days FROM customers WHERE active ORDER BY name")).map((c) => ({ id: c.id, code: c.code, name: c.name, termsDays: c.payment_terms_days })),
        vendors: (await query("SELECT id, code, name, kind FROM vendors WHERE active ORDER BY name")).map((v) => ({ id: v.id, code: v.code, name: v.name, kind: v.kind })),
        disputeReasons: (await query("SELECT id, code, name FROM reason_codes WHERE kind = 'invoice_dispute' AND active ORDER BY position")).map((r) => ({ id: r.id, code: r.code, name: r.name })),
        settings: await settings(),
        options: { baseCurrency: (await getSettings())["finance.baseCurrency"], defaultInvoiceStatus: (await getSettings())["invoice.defaultStatus"], accountingFormat: (await getSettings())["accounting.format"], currencies: (await query("SELECT currency, rate FROM fx_rates ORDER BY currency")).map((r) => ({ currency: r.currency, rate: Number(r.rate) })), formats: FORMATS },
      });
    } catch (e) { fail(res, e); }
  });
  router.get("/settings", view, async (_req, res) => { try { res.json(await settings()); } catch (e) { fail(res, e); } });
  router.put("/settings", requirePerm("invoice.match"), async (req, res) => {
    try {
      const b = req.body || {};
      for (const [k, key] of [["priceTolerancePct", "price_tolerance_pct"], ["qtyTolerancePct", "qty_tolerance_pct"]] as const) {
        if (b[k] === undefined) continue;
        const n = Number(b[k]);
        if (!Number.isFinite(n) || n < 0 || n > 50) throw bad("The " + (k === "priceTolerancePct" ? "price" : "quantity") + " tolerance must be from 0 to 50 percent.");
        await query("INSERT INTO finance_settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = $2", [key, n]);
      }
      await audit(req, "update", "finance_settings", "tolerance");
      res.json(await settings());
    } catch (e) { fail(res, e); }
  });

  // ---------- lists and detail ----------
  router.get("/invoices", view, async (req, res) => {
    try {
      const where: string[] = []; const vals: unknown[] = [];
      for (const [k, col] of [["direction", "i.direction"], ["kind", "i.kind"], ["status", "i.status"], ["counterpartyId", "i.counterparty_id"]] as const) if (text(req.query[k])) { vals.push(text(req.query[k], 40)); where.push(col + " = $" + vals.length); }
      if (text(req.query.q)) { vals.push("%" + text(req.query.q, 60) + "%"); where.push("(i.inv_no ILIKE $" + vals.length + " OR i.reference ILIKE $" + vals.length + " OR COALESCE(c.name, v.name, '') ILIKE $" + vals.length + ")"); }
      // The open test is done in the database before the 500 limit, so old unpaid invoices do not fall off the list.
      if (req.query.open === "1") where.push("i.status NOT IN ('void','draft') AND i.kind NOT IN ('customer_credit','vendor_credit') AND i.total - COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.invoice_id = i.id),0) - COALESCE((SELECT SUM(cn.total) FROM invoices cn WHERE cn.against_id = i.id AND cn.status <> 'void'),0) > 0.005");
      let rows = (await query(INV_SQL + (where.length ? " WHERE " + where.join(" AND ") : "") + " ORDER BY i.date DESC, i.id DESC LIMIT 500", vals)).map(invOut);
      if (req.query.open === "1") rows = rows.filter((r) => r.balance > 0.005);
      res.json(rows);
    } catch (e) { fail(res, e); }
  });
  async function detail(id: number) {
    const i = (await query(INV_SQL + " WHERE i.id = $1", [id]))[0];
    if (!i) throw missing("Invoice");
    const labels = await allocLabels();
    const lines = await query("SELECT l.*, s.sku_code FROM invoice_lines l LEFT JOIN skus s ON s.id = NULLIF(l.sku_id,'') WHERE l.invoice_id = $1 ORDER BY l.line_no", [id]);
    const pays = await query("SELECT id, pay_no, to_char(date,'YYYY-MM-DD') AS date_s, amount, method, reference, created_by FROM payments WHERE invoice_id = $1 ORDER BY date, id", [id]);
    const credits = await query("SELECT id, inv_no, total, to_char(date,'YYYY-MM-DD') AS date_s, status FROM invoices WHERE against_id = $1 ORDER BY id", [id]);
    return { ...invOut(i), lines: lines.map((l) => ({ id: Number(l.id), lineNo: l.line_no, description: l.description, skuCode: l.sku_code || "", qty: Number(l.qty), uom: l.uom, unitPrice: Number(l.unit_price), vatCode: l.vat_code, amount: Number(l.amount), expQty: l.exp_qty === null ? null : Number(l.exp_qty), expPrice: l.exp_price === null ? null : Number(l.exp_price), matchNote: l.match_note, allocKind: l.alloc_kind || "", allocLabel: l.alloc_kind ? labelOf(labels, l.alloc_kind) : "", meterId: l.alloc_meter_id === null || l.alloc_meter_id === undefined ? null : Number(l.alloc_meter_id), usage: l.alloc_usage === null || l.alloc_usage === undefined ? null : Number(l.alloc_usage), periodStart: l.alloc_from || "", periodEnd: l.alloc_to || "", stream: l.alloc_text || "" })),
      payments: pays.map((p) => ({ id: Number(p.id), payNo: p.pay_no, date: p.date_s, amount: Number(p.amount), method: p.method, reference: p.reference, by: p.created_by })), credits: credits.map((c) => ({ id: Number(c.id), invNo: c.inv_no, total: Number(c.total), date: c.date_s, status: c.status })) };
  }
  router.get("/invoices/:id", view, async (req, res) => { try { res.json(await detail(Number(req.params.id))); } catch (e) { fail(res, e); } });

  // ---------- invoices out ----------
  const SHIPPED_SQL = `SELECT s.id, s.ship_no, s.status, to_char(s.shipped_at,'YYYY-MM-DD') AS shipped_s, c.name AS customer, c.id AS customer_id,
      (SELECT COALESCE(SUM(cl.qty),0)::int FROM carton_lines cl JOIN cartons ct ON ct.id = cl.carton_id WHERE ct.shipment_id = s.id) AS units,
      (SELECT COALESCE(SUM(cl.qty * sl.unit_price),0) FROM carton_lines cl JOIN cartons ct ON ct.id = cl.carton_id JOIN fg_picks p ON p.id = ct.pick_id JOIN sales_order_lines sl ON sl.sales_order_id = p.sales_order_id AND sl.sku_id = cl.sku_id WHERE ct.shipment_id = s.id) AS goods
    FROM shipments s LEFT JOIN customers c ON c.id = s.customer_id WHERE s.status IN ('shipped','delivered') AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.shipment_id = s.id AND i.status <> 'void' AND i.kind = 'customer') ORDER BY s.id`;
  router.get("/shipments-to-invoice", view, async (_req, res) => {
    try { res.json((await query(SHIPPED_SQL)).map((s) => ({ id: Number(s.id), shipNo: s.ship_no, status: s.status, shippedAt: s.shipped_s, customer: s.customer || "", customerId: s.customer_id, units: s.units, goods: money(Number(s.goods)) }))); } catch (e) { fail(res, e); }
  });

  router.post("/invoices/from-shipment", issue, async (req, res) => {
    try {
      const b = req.body || {};
      const sh = (await query("SELECT s.*, to_char(s.shipped_at,'YYYY-MM-DD') AS shipped_s FROM shipments s WHERE s.id = $1", [num(b.shipmentId)]))[0];
      if (!sh) throw bad("Choose a shipment.");
      if (!["shipped", "delivered"].includes(sh.status)) throw bad("Only a shipped shipment can be invoiced.");
      if ((await query("SELECT 1 FROM invoices WHERE shipment_id = $1 AND kind = 'customer' AND status <> 'void'", [sh.id])).length) throw bad("This shipment already has an invoice.");
      const cust = (await query("SELECT * FROM customers WHERE id = $1", [sh.customer_id]))[0];
      if (!cust) throw bad("The shipment's customer is missing.");
      const date = dayOrToday(b.date, "The invoice date");
      if (date < sh.shipped_s) throw bad("The invoice date cannot be before the shipment date (" + sh.shipped_s + ").");
      const rows = await query(`SELECT p.sales_order_id AS so_id, cl.sku_id, SUM(cl.qty)::int AS qty, sl.id AS so_line_id, sl.unit_price, sl.qty_shipped, sl.qty_invoiced, so.customer_po, so.order_id, so.so_no, s.sku_code, st.style_no, COALESCE(cw.name, cw.code, '') AS colour, s.size
        FROM carton_lines cl JOIN cartons c ON c.id = cl.carton_id JOIN fg_picks p ON p.id = c.pick_id JOIN sales_orders so ON so.id = p.sales_order_id JOIN sales_order_lines sl ON sl.sales_order_id = so.id AND sl.sku_id = cl.sku_id JOIN skus s ON s.id = cl.sku_id
        LEFT JOIN styles st ON st.id = s.style_id LEFT JOIN style_colourways cw ON cw.id = NULLIF(s.colourway_id,'') WHERE c.shipment_id = $1
        GROUP BY p.sales_order_id, cl.sku_id, sl.id, sl.unit_price, sl.qty_shipped, sl.qty_invoiced, so.customer_po, so.order_id, so.so_no, s.sku_code, st.style_no, cw.name, cw.code, s.size ORDER BY so.so_no, s.sku_code`, [sh.id]);
      if (!rows.length) throw bad("The shipment has nothing in it.");
      const unpriced = rows.filter((r) => !(Number(r.unit_price) > 0));
      if (unpriced.length) throw bad("These lines have no price: " + unpriced.slice(0, 4).map((r) => r.sku_code).join(", ") + (unpriced.length > 4 ? " and more" : "") + ". Set the price on the sales order first.");
      for (const r of rows) if (r.qty > r.qty_shipped - r.qty_invoiced) throw bad(r.sku_code + ": " + r.qty + " is more than the " + (r.qty_shipped - r.qty_invoiced) + " shipped and not yet invoiced.");
      const vatCode = vatCodeOf(cust.vat_treatment), terms = Number(cust.payment_terms_days) || 0;
      const opts = await invoiceOptions(b, cust);
      const currency = opts.currency, fx = opts.fx, startStatus = opts.status;
      const lines = rows.map((r) => ({ description: [r.style_no, r.colour, r.size].filter(Boolean).join(" ") + " (" + r.so_no + ")", skuId: r.sku_id, qty: r.qty, unitPrice: Number(r.unit_price), amount: money(r.qty * Number(r.unit_price)), vatCode, soLineId: Number(r.so_line_id) }));
      const t = totalsOf(lines);
      const sos = Array.from(new Set(rows.map((r) => Number(r.so_id))));
      const jobIds = Array.from(new Set(rows.map((r) => r.order_id).filter((x) => x !== null)));
      const id = await withTx(async (q) => {
        // Lock the shipment and look again: a second click waits here, then finds the invoice the first one made.
        const shNow = (await q("SELECT status FROM shipments WHERE id = $1 FOR UPDATE", [sh.id]))[0];
        if (!shNow || !["shipped", "delivered"].includes(shNow.status)) throw bad("Only a shipped shipment can be invoiced.");
        if ((await q("SELECT 1 FROM invoices WHERE shipment_id = $1 AND kind = 'customer' AND status <> 'void'", [sh.id])).length) throw bad("This shipment already has an invoice.");
        const no = await nextDocNo("INV", q);
        const ins = await q("INSERT INTO invoices (inv_no, direction, kind, counterparty_type, counterparty_id, order_id, shipment_id, date, due_date, terms_days, currency, subtotal, vat, total, status, reference, created_by, fx_rate) VALUES ($1,'out','customer','customer',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$14,$12,$13,$15) RETURNING id",
          [no, cust.id, jobIds.length === 1 ? jobIds[0] : null, sh.id, date, addDays(date, terms), terms, currency, t.subtotal, t.vat, t.total, Array.from(new Set(rows.map((r) => r.customer_po).filter(Boolean))).join(", "), actor(req), startStatus, fx]);
        for (const [n, l] of lines.entries()) await q("INSERT INTO invoice_lines (invoice_id, line_no, description, sku_id, qty, unit_price, vat_code, amount, so_line_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)", [ins[0].id, n + 1, l.description, l.skuId, l.qty, l.unitPrice, l.vatCode, l.amount, l.soLineId]);
        for (const r of rows) {
          // Never invoice more than was shipped; if the live numbers no longer allow it, the whole save is undone.
          const ok = await q("UPDATE sales_order_lines SET qty_invoiced = qty_invoiced + $2 WHERE id = $1 AND qty_invoiced + $2 <= qty_shipped RETURNING id", [r.so_line_id, r.qty]);
          if (!ok.length) throw bad(r.sku_code + ": more than was shipped and not yet invoiced.");
        }
        for (const so of sos) await recomputeSo(so, q);
        return Number(ins[0].id);
      });
      await audit(req, "create", "invoice", id);
      res.status(201).json(await detail(id));
    } catch (e) { fail(res, e); }
  });

  // A customer invoice with no goods behind it (a sample charge, set-up fee, freight).
  router.post("/invoices", issue, async (req, res) => {
    try {
      const b = req.body || {};
      const cust = (await query("SELECT * FROM customers WHERE id = $1", [text(b.customerId, 60)]))[0];
      if (!cust) throw bad("Choose the customer.");
      const date = dayOrToday(b.date, "The invoice date");
      const lines: any[] = Array.isArray(b.lines) ? b.lines : [];
      if (!lines.length) throw bad("Add at least one line.");
      const terms = b.termsDays === undefined || b.termsDays === "" ? Number(cust.payment_terms_days) || 0 : Number(b.termsDays);
      if (!Number.isInteger(terms) || terms < 0 || terms > 180) throw bad("The terms must be from 0 to 180 days.");
      const prepared = lines.map((l, i) => {
        const qty = Number(l.qty), price = Number(l.unitPrice), code = text(l.vatCode, 4) || vatCodeOf(cust.vat_treatment);
        if (!text(l.description, 200)) throw bad("Line " + (i + 1) + ": describe what is being charged.");
        if (!(qty > 0)) throw bad("Line " + (i + 1) + ": the quantity must be more than 0.");
        if (!Number.isFinite(price) || price < 0) throw bad("Line " + (i + 1) + ": the price must be 0 or more.");
        if (!(code in VAT)) throw bad("Line " + (i + 1) + ": the VAT code must be S15, Z0 or EX.");
        return { description: text(l.description, 200), qty, unitPrice: price, vatCode: code, amount: money(qty * price) };
      });
      const t = totalsOf(prepared);
      const opts = await invoiceOptions(b, cust);
      const id = await withTx(async (q) => {
        const no = await nextDocNo("INV", q);
        const ins = await q("INSERT INTO invoices (inv_no, direction, kind, counterparty_type, counterparty_id, date, due_date, terms_days, currency, subtotal, vat, total, status, reference, notes, created_by, fx_rate) VALUES ($1,'out','customer','customer',$2,$3,$4,$5,$6,$7,$8,$9,$13,$10,$11,$12,$14) RETURNING id", [no, cust.id, date, addDays(date, terms), terms, opts.currency, t.subtotal, t.vat, t.total, text(b.reference, 80), text(b.notes, 300), actor(req), opts.status, opts.fx]);
        for (const [n, l] of prepared.entries()) await q("INSERT INTO invoice_lines (invoice_id, line_no, description, qty, unit_price, vat_code, amount) VALUES ($1,$2,$3,$4,$5,$6,$7)", [ins[0].id, n + 1, l.description, l.qty, l.unitPrice, l.vatCode, l.amount]);
        return Number(ins[0].id);
      });
      await audit(req, "create", "invoice", id);
      res.status(201).json(await detail(id));
    } catch (e) { fail(res, e); }
  });

  // ---------- bills in: matching ----------
  type Line = { description: string; qty: number; unitPrice: number; vatCode: string; poLineId: number | null; cmtOpId: number | null; itemId: string; expQty: number | null; expPrice: number | null; note: string; reason: string; alloc?: { kind: string; meterId: number | null; usage: number | null; from: string; to: string; text?: string } };
  // Compare each line with what was expected: a vendor line against its PO line (received less already invoiced, at the PO price), a contractor line against its CMT
  // operation (perfects returned less already invoiced, at the agreed rate). Anything beyond the tolerance is an exception with a reason. A line tied to nothing is one too.
  async function matchLines(kind: string, vendorId: string, lines: Line[], q: Q, excludeInvoiceId?: number) {
    const tol = await settings(q); const labels = await allocLabels();
    // Lock the order lines and contractor operations this bill touches (always in id order, so two bills cannot block each other), then count earlier lines of the same bill as already invoiced.
    const poIds = Array.from(new Set(lines.filter((l) => l.poLineId !== null && kind === "vendor" && !(l.alloc && l.alloc.kind)).map((l) => l.poLineId as number))).sort((a, b) => a - b);
    if (poIds.length) await q("SELECT id FROM purchase_order_lines WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE", [poIds]);
    const opIds = Array.from(new Set(lines.filter((l) => l.cmtOpId !== null && kind === "contractor" && !(l.alloc && l.alloc.kind)).map((l) => l.cmtOpId as number))).sort((a, b) => a - b);
    if (opIds.length) await q("SELECT id FROM cmt_operations WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE", [opIds]);
    const earlierPo = new Map<number, number>(), earlierOp = new Map<number, number>();
    for (const l of lines) {
      l.expQty = null; l.expPrice = null; l.note = ""; l.reason = "";
      if (l.alloc && l.alloc.kind) { l.note = "Allocated to " + labelOf(labels, l.alloc.kind) + ", so there is no order to check. Approval is the control."; continue; }
      if (l.poLineId !== null && kind === "vendor") {
        const pl = (await q("SELECT l.*, p.vendor_id FROM purchase_order_lines l JOIN purchase_orders p ON p.id = l.po_id WHERE l.id = $1", [l.poLineId]))[0];
        if (!pl || pl.vendor_id !== vendorId) { l.note = "That PO line is not this supplier's."; l.reason = "dsp_other"; continue; }
        const already = Number((await q("SELECT COALESCE(SUM(il.qty),0) AS n FROM invoice_lines il JOIN invoices i ON i.id = il.invoice_id WHERE il.po_line_id = $1 AND i.status <> 'void' AND i.kind = 'vendor' AND ($2::bigint IS NULL OR i.id <> $2)", [l.poLineId, excludeInvoiceId ?? null]))[0].n);
        const credited = Number((await q("SELECT COALESCE(SUM(il.qty),0) AS n FROM invoice_lines il JOIN invoices i ON i.id = il.invoice_id WHERE il.po_line_id = $1 AND i.status <> 'void' AND i.kind = 'vendor_credit'", [l.poLineId]))[0].n);
        const same = earlierPo.get(l.poLineId) || 0;
        l.expQty = Math.max(0, Number(pl.qty_received) - already - same + credited); l.expPrice = Number(pl.unit_price);
        earlierPo.set(l.poLineId, same + l.qty);
      } else if (l.cmtOpId !== null && kind === "contractor") {
        const op = (await q("SELECT * FROM cmt_operations WHERE id = $1", [l.cmtOpId]))[0];
        if (!op || op.vendor_id !== vendorId) { l.note = "That operation is not this contractor's."; l.reason = "dsp_other"; continue; }
        const pos = await cmtPosition(l.cmtOpId, q);
        const inv = await q("SELECT COALESCE(SUM(il.qty),0) AS n FROM invoice_lines il JOIN invoices i ON i.id = il.invoice_id WHERE il.cmt_op_id = $1 AND i.status <> 'void' AND i.kind = 'contractor' AND ($2::bigint IS NULL OR i.id <> $2)", [l.cmtOpId, excludeInvoiceId ?? null]);
        const same = earlierOp.get(l.cmtOpId) || 0;
        l.expQty = Math.max(0, pos.perfects - Number(inv[0].n) - same); l.expPrice = Number(op.rate_per_unit);
        earlierOp.set(l.cmtOpId, same + l.qty);
      } else { l.note = "Not tied to an order, so it cannot be checked."; l.reason = "dsp_notrcvd"; continue; }
      const notes: string[] = [];
      if (l.expQty !== null && l.qty > l.expQty * (1 + tol.qtyTolerancePct / 100) + 1e-9) {
        notes.push(l.expQty <= 0 ? "Nothing is waiting to be invoiced (received less invoiced is 0)." : "Invoiced " + l.qty + " but only " + l.expQty + " is waiting to be invoiced.");
        l.reason = l.expQty <= 0 ? "dsp_notrcvd" : "dsp_qty";
      }
      if (l.expPrice !== null && l.unitPrice > l.expPrice * (1 + tol.priceTolerancePct / 100) + 1e-9) {
        const pct = l.expPrice > 0 ? Math.round(((l.unitPrice - l.expPrice) / l.expPrice) * 1000) / 10 : 100;
        notes.push("Price " + l.unitPrice + " is " + pct + "% over the " + (kind === "contractor" ? "agreed rate " : "order price ") + l.expPrice + ".");
        if (!l.reason) l.reason = kind === "contractor" ? "dsp_rate" : "dsp_price";
      }
      l.note = notes.join(" ");
    }
    const bad1 = lines.filter((l) => l.reason);
    const order = ["dsp_notrcvd", "dsp_qty", "dsp_price", "dsp_rate", "dsp_other"];
    const reason = bad1.length ? order.find((r) => bad1.some((l) => l.reason === r)) || "dsp_other" : "";
    return { status: bad1.length ? "disputed" : "matched", reason, note: bad1.map((l) => l.description + ": " + l.note).join(" | ").slice(0, 500) };
  }

  router.post("/bills", match, async (req, res) => {
    try {
      const b = req.body || {};
      const kind = text(b.kind, 12) || "vendor";
      if (!["vendor", "contractor"].includes(kind)) throw bad("The kind must be vendor or contractor.");
      const vendor = (await query("SELECT id, kind FROM vendors WHERE id = $1 AND active", [text(b.vendorId, 60)]))[0];
      if (!vendor) throw bad("Choose the supplier.");
      const ref = text(b.supplierInvoiceNo, 60);
      if (!ref) throw bad("Enter the supplier's invoice number.");
      if ((await query("SELECT inv_no FROM invoices WHERE counterparty_id = $1 AND lower(reference) = lower($2) AND direction = 'in' AND kind IN ('vendor','contractor') AND status <> 'void'", [vendor.id, ref])).length) throw bad("Invoice " + ref + " from this supplier is already captured.");
      const date = dayOrToday(b.date, "The invoice date");
      const terms = b.termsDays === undefined || b.termsDays === "" ? 30 : Number(b.termsDays);
      if (!Number.isInteger(terms) || terms < 0 || terms > 180) throw bad("The terms must be from 0 to 180 days.");
      const raw: any[] = Array.isArray(b.lines) ? b.lines : [];
      if (!raw.length) throw bad("Add at least one line.");
      const labels = await allocLabels();
      const lines: Line[] = raw.map((l, i) => {
        const qty = Number(l.qty), price = Number(l.unitPrice), code = text(l.vatCode, 4) || "S15";
        if (!(qty > 0)) throw bad("Line " + (i + 1) + ": the quantity must be more than 0.");
        if (!Number.isFinite(price) || price < 0) throw bad("Line " + (i + 1) + ": the price must be 0 or more.");
        if (!(code in VAT)) throw bad("Line " + (i + 1) + ": the VAT code must be S15, Z0 or EX.");
        const ak = text(l.allocKind, 20); let alloc: Line["alloc"];
        if (ak) {
          if (!(ak in labels) && !(ak in LEGACY)) throw bad("Line " + (i + 1) + ": choose where it is allocated from the list.");
          if (num(l.poLineId) !== null || num(l.cmtOpId) !== null) throw bad("Line " + (i + 1) + ": a line tied to an order is not also allocated.");
          alloc = { kind: LEGACY[ak] || ak, meterId: null, usage: null, from: "", to: "" };
          if (ak === "utility") {
            const mid = num(l.meterId), use = num(l.usage);
            if (mid === null) throw bad("Line " + (i + 1) + ": choose the meter.");
            if (use === null || use < 0) throw bad("Line " + (i + 1) + ": enter the usage on the bill (kWh, kl and so on).");
            if (!isDay(l.periodStart) || !isDay(l.periodEnd)) throw bad("Line " + (i + 1) + ": give the start and end of the billing period.");
            if (String(l.periodStart) > String(l.periodEnd)) throw bad("Line " + (i + 1) + ": the period ends before it starts.");
            if (String(l.periodEnd) > saToday()) throw bad("Line " + (i + 1) + ": the period cannot end in the future.");
            alloc = { kind: ak, meterId: mid, usage: use, from: String(l.periodStart), to: String(l.periodEnd) };
          }
          if (ak === "waste") {
            const kg = num(l.usage), stream = text(l.stream, 40);
            if (!stream) throw bad("Line " + (i + 1) + ": name the waste stream (fabric off-cuts, general, cardboard...).");
            if (kg === null || kg <= 0) throw bad("Line " + (i + 1) + ": enter the weight removed in kg.");
            alloc = { kind: ak, meterId: null, usage: kg, from: "", to: "", text: stream };
          }
        }
        return { description: text(l.description, 200) || "Line " + (i + 1), qty, unitPrice: price, vatCode: code, poLineId: num(l.poLineId), cmtOpId: num(l.cmtOpId), itemId: text(l.itemId, 60), expQty: null, expPrice: null, note: "", reason: "", alloc };
      });
      const id = await withTx(async (q) => {
        // The same supplier invoice number sent twice at once: take a lock on it and look again.
        await q("SELECT pg_advisory_xact_lock(hashtext($1))", ["bill:" + vendor.id + ":" + ref.toLowerCase()]);
        if ((await q("SELECT 1 FROM invoices WHERE counterparty_id = $1 AND lower(reference) = lower($2) AND direction = 'in' AND kind IN ('vendor','contractor') AND status <> 'void'", [vendor.id, ref])).length) throw bad("Invoice " + ref + " from this supplier is already captured.");
        const m = await matchLines(kind, vendor.id, lines, q);
        const full = lines.map((l) => ({ ...l, amount: money(l.qty * l.unitPrice) }));
        const t = totalsOf(full);
        const no = await nextDocNo("BILL", q);
        const ins = await q("INSERT INTO invoices (inv_no, direction, kind, counterparty_type, counterparty_id, cmt_op_id, po_id, date, due_date, terms_days, currency, subtotal, vat, total, status, dispute_reason_id, dispute_note, reference, notes, created_by) VALUES ($1,'in',$2,'vendor',$3,$4,$5,$6,$7,$8,'ZAR',$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id",
          [no, kind, vendor.id, full.find((l) => l.cmtOpId !== null)?.cmtOpId ?? null, null, date, addDays(date, terms), terms, t.subtotal, t.vat, t.total, m.status, m.reason, m.note, ref, text(b.notes, 300), actor(req)]);
        for (const [n, l] of full.entries()) {
          let readingId: number | null = null;
          if (l.alloc && l.alloc.kind === "utility") {
            const m = (await q("SELECT * FROM meters WHERE id = $1 AND active", [l.alloc.meterId]))[0];
            if (!m) throw bad("Line " + (n + 1) + ": that meter does not exist or is switched off.");
            const clash = await q("SELECT 1 FROM meter_readings WHERE meter_id = $1 AND usage > 0 AND period_start < $3 AND period_end > $2 AND $4::numeric > 0", [m.id, l.alloc.from, l.alloc.to, l.alloc.usage]);
            if (clash.length) throw bad("Line " + (n + 1) + ": this overlaps a period already entered for " + m.name + ".");
            const r = await q("INSERT INTO meter_readings (meter_id, period_start, period_end, reading, usage, cost, replaced, note, entered_by) VALUES ($1,$2,$3,NULL,$4,$5,FALSE,$6,$7) RETURNING id", [m.id, l.alloc.from, l.alloc.to, l.alloc.usage, l.amount, "From bill " + no + " (" + ref + ")", actor(req)]);
            readingId = Number(r[0].id);
          }
          let wasteId: number | null = null;
          if (l.alloc && l.alloc.kind === "waste") {
            const w = await q("INSERT INTO waste_entries (month, stream, kg, disposal, amount, note, entered_by) VALUES ($1,$2,$3,'dumped',$4,$5,$6) RETURNING id", [date.slice(0, 7), l.alloc.text, l.alloc.usage, -Math.abs(l.amount), "From bill " + no + " (" + ref + ")", actor(req)]);
            wasteId = Number(w[0].id);
          }
          await q("INSERT INTO invoice_lines (invoice_id, line_no, description, item_id, qty, unit_price, vat_code, amount, po_line_id, cmt_op_id, exp_qty, exp_price, match_note, alloc_kind, alloc_meter_id, alloc_usage, alloc_from, alloc_to, reading_id, waste_id, alloc_text) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)", [ins[0].id, n + 1, l.description, l.itemId, l.qty, l.unitPrice, l.vatCode, l.amount, l.poLineId, l.cmtOpId, l.expQty, l.expPrice, l.note, l.alloc ? l.alloc.kind : "", l.alloc ? l.alloc.meterId : null, l.alloc ? l.alloc.usage : null, l.alloc ? l.alloc.from : "", l.alloc ? l.alloc.to : "", readingId, wasteId, l.alloc && l.alloc.text ? l.alloc.text : ""]);
          if (l.poLineId !== null && kind === "vendor") await q("UPDATE purchase_order_lines SET qty_invoiced = qty_invoiced + $2 WHERE id = $1 AND po_id IN (SELECT id FROM purchase_orders WHERE vendor_id = $3)", [l.poLineId, l.qty, vendor.id]);
        }
        return Number(ins[0].id);
      });
      clearRateCache();
      await audit(req, "create", "bill", id);
      res.status(201).json(await detail(id));
    } catch (e) { fail(res, e); }
  });

  // The list for the Allocated to dropdown on Bills in: grouped as in Costing settings, with the two that also write a meter reading or a waste entry first.
  router.get("/allocation-kinds", view, async (_req, res) => {
    try {
      const r = (await query("SELECT data FROM costing_settings WHERE key = 'factory'").catch(() => [] as any[]))[0];
      const lines = mergeLines(r && r.data ? r.data.costLines : []).filter((l) => l.group !== "Salaries and wages" && l.id !== "l4" && l.id !== "w1");
      res.json([{ kind: "utility", label: "Utility (electricity, water, gas...)", group: "Writes a meter reading" }, { kind: "waste", label: "Waste removal", group: "Writes a waste entry" }, ...lines.map((l) => ({ kind: l.id, label: l.name, group: l.group, inRate: l.include !== false }))]);
    } catch (e) { fail(res, e); }
  });

  // What the bills were allocated to, by month, before VAT. Bills for orders are not here: they are stock or contractor cost, already counted on the job.
  router.get("/allocations", view, async (req, res) => {
    try {
      const months = Math.min(24, Math.max(1, Number(req.query.months) || 6));
      const rows = await query(`SELECT l.alloc_kind AS kind, to_char(i.date,'YYYY-MM') AS month, SUM(l.amount * i.fx_rate)::float AS amount, COUNT(*)::int AS n
        FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id WHERE l.alloc_kind <> '' AND i.direction = 'in' AND i.status NOT IN ('void','draft') AND i.date >= (date_trunc('month', now()) - ($1::int - 1) * interval '1 month')::date
        GROUP BY 1, 2 ORDER BY 2, 1`, [months]);
      const labels = await allocLabels(); const disp = (k: string) => (k === "utility" || k === "waste" ? k : LEGACY[k] || k);
      const rr = rows.map((r) => ({ ...r, kind: disp(String(r.kind)) }));
      const kinds = Object.keys(labels).map((k) => ({ kind: k, label: labels[k], total: Math.round(rr.filter((r) => r.kind === k).reduce((a, r) => a + Number(r.amount), 0) * 100) / 100 }));
      res.json({ kinds, rows: rr.map((r) => ({ kind: r.kind, label: labels[r.kind] || r.kind, month: r.month, amount: Math.round(Number(r.amount) * 100) / 100, lines: r.n })) });
    } catch (e) { fail(res, e); }
  });

  // Run the matching again (a late goods received note or a contractor return can fix it). Only for a bill still waiting for approval.
  router.post("/invoices/:id/rematch", match, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const i = (await query("SELECT * FROM invoices WHERE id = $1", [id]))[0];
      if (!i) throw missing("Invoice");
      if (i.direction !== "in" || !["vendor", "contractor"].includes(i.kind)) throw bad("Only a supplier bill can be matched.");
      if (!["matched", "disputed"].includes(i.status)) throw bad("This bill is already " + i.status + ".");
      await withTx(async (q) => {
        const ls = (await q("SELECT * FROM invoice_lines WHERE invoice_id = $1 ORDER BY line_no", [id])).map((l): Line => ({ description: l.description, qty: Number(l.qty), unitPrice: Number(l.unit_price), vatCode: l.vat_code, poLineId: l.po_line_id === null ? null : Number(l.po_line_id), cmtOpId: l.cmt_op_id === null ? null : Number(l.cmt_op_id), itemId: l.item_id, expQty: null, expPrice: null, note: "", reason: "", alloc: l.alloc_kind ? { kind: l.alloc_kind, meterId: null, usage: null, from: "", to: "" } : undefined }));
        const m = await matchLines(i.kind, i.counterparty_id, ls, q, id);
        const rows = await q("SELECT id FROM invoice_lines WHERE invoice_id = $1 ORDER BY line_no", [id]);
        for (const [n, l] of ls.entries()) await q("UPDATE invoice_lines SET exp_qty = $2, exp_price = $3, match_note = $4 WHERE id = $1", [rows[n].id, l.expQty, l.expPrice, l.note]);
        await q("UPDATE invoices SET status = $2, dispute_reason_id = $3, dispute_note = $4 WHERE id = $1", [id, m.status, m.reason, m.note]);
      });
      res.json(await detail(id));
    } catch (e) { fail(res, e); }
  });

  // A draft customer invoice becomes a real one: the date can be set, the rate in force is taken again, and it counts from now on.
  router.post("/invoices/:id/finalise", issue, async (req, res) => {
    try {
      const id = Number(req.params.id), b = req.body || {};
      const i = (await query("SELECT * FROM invoices WHERE id = $1", [id]))[0];
      if (!i) throw missing("Invoice");
      if (i.status !== "draft") throw bad("Only a draft can be issued. This one is " + i.status + ".");
      const date = b.date ? dayOrToday(b.date, "The invoice date") : saToday();
      await query("UPDATE invoices SET status = 'issued', date = $2, due_date = $2::date + terms_days, fx_rate = $3 WHERE id = $1", [id, date, await fxFor(i.currency)]);
      await audit(req, "issue", "invoice", id, { status: "draft" }, { status: "issued" });
      res.json(await detail(id));
    } catch (e) { fail(res, e); }
  });

  // ---------- exchange rates ----------
  router.get("/fx", view, async (_req, res) => {
    try { res.json({ base: (await getSettings())["finance.baseCurrency"], rates: (await query("SELECT currency, rate, to_char(as_of,'YYYY-MM-DD') AS as_of FROM fx_rates ORDER BY currency")).map((r) => ({ currency: r.currency, rate: Number(r.rate), asOf: r.as_of })) }); } catch (e) { fail(res, e); }
  });
  router.put("/fx/:currency", edit, async (req, res) => {
    try {
      const cur = String(req.params.currency || "").toUpperCase(), rate = Number(req.body && req.body.rate);
      const base = String((await getSettings())["finance.baseCurrency"] || "ZAR");
      if (!/^[A-Z]{3}$/.test(cur)) throw bad("A currency is a three-letter code such as USD.");
      if (cur === base) throw bad(cur + " is the base currency, so its rate is always 1.");
      if (!(rate > 0) || rate > 1000000) throw bad("The rate must be more than 0.");
      await query("INSERT INTO fx_rates (currency, rate, as_of, updated_by) VALUES ($1,$2,CURRENT_DATE,$3) ON CONFLICT (currency) DO UPDATE SET rate = $2, as_of = CURRENT_DATE, updated_by = $3", [cur, rate, actor(req)]);
      await audit(req, "update", "fx_rate", cur, null, { rate });
      res.json({ currency: cur, rate });
    } catch (e) { fail(res, e); }
  });
  router.delete("/fx/:currency", edit, async (req, res) => {
    try {
      const cur = String(req.params.currency || "").toUpperCase();
      if ((await query("SELECT 1 FROM invoices WHERE currency = $1 AND status <> 'void' LIMIT 1", [cur])).length) throw bad("There are invoices in " + cur + ", so its rate stays.");
      const r = await query("DELETE FROM fx_rates WHERE currency = $1 RETURNING currency", [cur]);
      if (!r.length) throw missing("Rate");
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });

  // Approve for payment. A matched bill needs nothing more; a disputed bill needs a note saying why it is being paid anyway.
  router.post("/invoices/:id/approve", match, async (req, res) => {
    try {
      const id = Number(req.params.id), note = text(req.body && req.body.note, 300);
      const i = (await query("SELECT * FROM invoices WHERE id = $1", [id]))[0];
      if (!i) throw missing("Invoice");
      if (i.direction !== "in" || !["vendor", "contractor"].includes(i.kind)) throw bad("Only a supplier bill is approved here.");
      if (!["matched", "disputed"].includes(i.status)) throw bad("This bill is " + i.status + ", so it cannot be approved.");
      const second = Number((await getSettings())["bill.secondApprovalOver"] || 0);
      if (second > 0 && Number(i.total) >= second && actor(req).toLowerCase() === String(i.created_by || "").toLowerCase()) throw bad("A bill of this size needs a second person to approve it. " + actor(req) + " captured it, so someone else must approve (enter their name in Approved by).");
      if (i.status === "disputed" && !note) throw bad("This bill is disputed (" + i.dispute_note.slice(0, 120) + "). Say why it is being paid anyway.");
      await query("UPDATE invoices SET status = 'approved', approved_by = $2, approved_at = now(), dispute_note = CASE WHEN $3 <> '' THEN 'Approved anyway: ' || $3 || ' | ' || dispute_note ELSE dispute_note END WHERE id = $1", [id, actor(req), note]);
      await audit(req, "approve", "invoice", id, { status: i.status }, { status: "approved" });
      res.json(await detail(id));
    } catch (e) { fail(res, e); }
  });
  router.post("/invoices/:id/dispute", match, async (req, res) => {
    try {
      const id = Number(req.params.id), b = req.body || {};
      const i = (await query("SELECT * FROM invoices WHERE id = $1", [id]))[0];
      if (!i) throw missing("Invoice");
      if (i.direction !== "in") throw bad("Only a supplier bill can be disputed.");
      if (!["matched", "approved", "disputed"].includes(i.status)) throw bad("This bill is " + i.status + ".");
      const reason = (await query("SELECT id, code FROM reason_codes WHERE id = $1 AND kind = 'invoice_dispute' AND active", [text(b.reasonId, 40)]))[0];
      if (!reason) throw bad("Choose a reason.");
      if (reason.code === "OTHER" && !text(b.note, 300)) throw bad("\"Other\" needs a note.");
      await query("UPDATE invoices SET status = 'disputed', dispute_reason_id = $2, dispute_note = $3, approved_by = '', approved_at = NULL WHERE id = $1", [id, reason.id, text(b.note, 300)]);
      res.json(await detail(id));
    } catch (e) { fail(res, e); }
  });

  // ---------- void and credit notes ----------
  router.post("/invoices/:id/void", issue, async (req, res) => {
    try {
      const id = Number(req.params.id), why = text(req.body && req.body.reason, 200);
      if (!why) throw bad("Say why it is being voided.");
      const i = (await query("SELECT * FROM invoices WHERE id = $1", [id]))[0];
      if (!i) throw missing("Invoice");
      if (i.status === "void") throw bad("Already void.");
      if ((await query("SELECT 1 FROM payments WHERE invoice_id = $1", [id])).length) throw bad("Payments are against this invoice. Void it only before anything is paid.");
      if ((await query("SELECT 1 FROM invoices WHERE against_id = $1 AND status <> 'void'", [id])).length) throw bad("A credit note is against this invoice. Void that first.");
      if (i.exported_at) throw bad("This invoice has been exported to the accounts. Raise a credit note instead.");
      await withTx(async (q) => {
        // Lock the invoice and check again, so a void cannot run twice or slip in beside a payment.
        const cur = (await q("SELECT status FROM invoices WHERE id = $1 FOR UPDATE", [id]))[0];
        if (!cur || cur.status === "void") throw bad("Already void.");
        if ((await q("SELECT 1 FROM payments WHERE invoice_id = $1", [id])).length) throw bad("Payments are against this invoice. Void it only before anything is paid.");
        const ls = await q("SELECT * FROM invoice_lines WHERE invoice_id = $1", [id]);
        if (i.kind === "customer") { for (const l of ls) if (l.so_line_id !== null) await q("UPDATE sales_order_lines SET qty_invoiced = GREATEST(0, qty_invoiced - $2) WHERE id = $1", [l.so_line_id, l.qty]); for (const so of await q("SELECT DISTINCT sales_order_id FROM sales_order_lines WHERE id = ANY($1::bigint[])", [ls.map((l) => l.so_line_id).filter((x) => x !== null)])) await recomputeSo(Number(so.sales_order_id), q); }
        if (i.kind === "vendor") for (const l of ls) if (l.po_line_id !== null) await q("UPDATE purchase_order_lines SET qty_invoiced = GREATEST(0, qty_invoiced - $2) WHERE id = $1 AND po_id IN (SELECT id FROM purchase_orders WHERE vendor_id = $3)", [l.po_line_id, l.qty, i.counterparty_id]);
        await q("DELETE FROM waste_entries WHERE id IN (SELECT waste_id FROM invoice_lines WHERE invoice_id = $1 AND waste_id IS NOT NULL)", [id]);
        await q("DELETE FROM meter_readings WHERE id IN (SELECT reading_id FROM invoice_lines WHERE invoice_id = $1 AND reading_id IS NOT NULL)", [id]);
        await q("UPDATE invoices SET status = 'void', notes = $2 WHERE id = $1", [id, (i.notes ? i.notes + " | " : "") + "Voided: " + why]);
        // A voided credit note no longer counts, so the invoice it was against is worked out again (it may no longer be paid).
        if (i.against_id !== null && i.against_id !== undefined) await refreshStatus(Number(i.against_id), q);
      });
      clearRateCache();
      await audit(req, "void", "invoice", id);
      res.json(await detail(id));
    } catch (e) { fail(res, e); }
  });

  router.post("/invoices/:id/credit", issue, async (req, res) => {
    try {
      const id = Number(req.params.id), b = req.body || {};
      if (!(await query("SELECT 1 FROM invoices WHERE id = $1", [id])).length) throw missing("Invoice");
      const reason = text(b.reason, 200);
      if (!reason) throw bad("Say why the credit is given.");
      const want: any[] = Array.isArray(b.lines) ? b.lines.filter((l: any) => Number(l.qty) > 0) : [];
      if (!want.length) throw bad("Choose what to credit.");
      const date = dayOrToday(b.date, "The credit note date");
      const cid = await withTx(async (q) => {
        // Lock the invoice first, then work out what can still be credited, so two credit notes sent together cannot both use the same balance.
        await q("SELECT id FROM invoices WHERE id = $1 FOR UPDATE", [id]);
        const orig = (await q(INV_SQL + " WHERE i.id = $1", [id]))[0];
        if (!orig) throw missing("Invoice");
        if (orig.status === "draft") throw bad("This invoice is still a draft. Issue it first, or void it.");
        if (isCredit(orig.kind) || orig.status === "void") throw bad("A credit note cannot be raised against that.");
        const o = invOut(orig);
        const ls = await q("SELECT * FROM invoice_lines WHERE invoice_id = $1", [id]);
        const prior = await q("SELECT l.credits_line_id, SUM(l.qty) AS n FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id WHERE i.against_id = $1 AND i.status <> 'void' GROUP BY l.credits_line_id", [id]);
        const inRequest = new Map<number, number>();
        const picked = want.map((w, n) => {
          const l = ls.find((x) => Number(x.id) === Number(w.lineId));
          if (!l) throw bad("Line " + (n + 1) + " is not on that invoice.");
          const done = Number((prior.find((p) => Number(p.credits_line_id) === Number(l.id)) || { n: 0 }).n) + (inRequest.get(Number(l.id)) || 0);
          const qty = Number(w.qty);
          if (qty > Number(l.qty) - done + 1e-9) throw bad("Line " + (n + 1) + ": only " + (Number(l.qty) - done) + " can still be credited.");
          inRequest.set(Number(l.id), (inRequest.get(Number(l.id)) || 0) + qty);
          return { l, qty, amount: money(qty * Number(l.unit_price)) };
        });
        const t = totalsOf(picked.map((p) => ({ amount: p.amount, vatCode: p.l.vat_code })));
        if (t.total > o.balance + 0.005) throw bad("The credit (" + t.total.toFixed(2) + ") is more than the " + o.balance.toFixed(2) + " still unpaid on the invoice. Refund the difference separately.");
        const no = await nextDocNo("CN", q);
        const ins = await q("INSERT INTO invoices (inv_no, direction, kind, counterparty_type, counterparty_id, order_id, against_id, date, due_date, terms_days, currency, subtotal, vat, total, status, reference, notes, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8,0,$9,$10,$11,$12,'issued',$13,$14,$15) RETURNING id",
          [no, orig.direction, orig.direction === "out" ? "customer_credit" : "vendor_credit", orig.counterparty_type, orig.counterparty_id, orig.order_id, id, date, orig.currency, t.subtotal, t.vat, t.total, orig.reference, "Credit: " + reason, actor(req)]);
        for (const [n, p] of picked.entries()) await q("INSERT INTO invoice_lines (invoice_id, line_no, description, sku_id, item_id, qty, unit_price, vat_code, amount, so_line_id, po_line_id, cmt_op_id, credits_line_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)", [ins[0].id, n + 1, p.l.description, p.l.sku_id, p.l.item_id, p.qty, p.l.unit_price, p.l.vat_code, p.amount, p.l.so_line_id, p.l.po_line_id, p.l.cmt_op_id, p.l.id]);
        await refreshStatus(id, q);
        return Number(ins[0].id);
      });
      await audit(req, "credit", "invoice", id);
      res.status(201).json(await detail(cid));
    } catch (e) { fail(res, e); }
  });

  // ---------- payments ----------
  router.post("/invoices/:id/payments", issue, async (req, res) => {
    try {
      const id = Number(req.params.id), b = req.body || {};
      if (!(await query("SELECT 1 FROM invoices WHERE id = $1", [id])).length) throw missing("Invoice");
      const amount = money(Number(b.amount));
      if (!(amount > 0)) throw bad("Enter the amount paid.");
      const date = dayOrToday(b.date, "The payment date");
      const method = text(b.method, 12) || "eft";
      if (!["eft", "cash", "card", "cheque", "other"].includes(method)) throw bad("The method must be eft, cash, card, cheque or other.");
      const pid = await withTx(async (q) => {
        // Lock the invoice, then read the balance again, so two payments sent at the same moment cannot both fit in what is owing.
        await q("SELECT id FROM invoices WHERE id = $1 FOR UPDATE", [id]);
        const i = (await q(INV_SQL + " WHERE i.id = $1", [id]))[0];
        if (!i) throw missing("Invoice");
        if (isCredit(i.kind)) throw bad("A credit note is not paid. It reduces the invoice it is against.");
        const o = invOut(i);
        if (i.direction === "out" && !["issued", "part_paid"].includes(i.status)) throw bad("This invoice is " + i.status + ".");
        if (i.direction === "in" && !["approved", "part_paid"].includes(i.status)) throw bad(i.status === "matched" || i.status === "disputed" ? "Approve the bill before paying it." : "This bill is " + i.status + ".");
        if (amount > o.balance + 0.005) throw bad("That is more than the " + o.balance.toFixed(2) + " still owing.");
        if (date < i.date_s) throw bad("The payment cannot be dated before the invoice (" + i.date_s + ").");
        const no = await nextDocNo("PAY", q);
        const r = await q("INSERT INTO payments (pay_no, invoice_id, date, amount, method, reference, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id", [no, id, date, amount, method, text(b.reference, 80), actor(req)]);
        await refreshStatus(id, q);
        return Number(r[0].id);
      });
      await audit(req, "pay", "invoice", id, null, { amount });
      res.status(201).json({ id: pid, invoice: await detail(id) });
    } catch (e) { fail(res, e); }
  });
  router.get("/payments", view, async (req, res) => {
    try {
      const where: string[] = []; const vals: unknown[] = [];
      if (text(req.query.direction)) { vals.push(text(req.query.direction, 4)); where.push("i.direction = $" + vals.length); }
      if (text(req.query.counterpartyId)) { vals.push(text(req.query.counterpartyId, 60)); where.push("i.counterparty_id = $" + vals.length); }
      for (const [k, op] of [["from", ">="], ["to", "<="]] as const) if (isDay(req.query[k])) { vals.push(req.query[k]); where.push("p.date " + op + " $" + vals.length); }
      const rows = await query("SELECT p.id, p.pay_no, to_char(p.date,'YYYY-MM-DD') AS date_s, p.amount, p.method, p.reference, p.created_by, i.inv_no, i.direction, i.reference AS inv_ref, i.counterparty_id, COALESCE(c.name, v.name, '') AS cp FROM payments p JOIN invoices i ON i.id = p.invoice_id LEFT JOIN customers c ON (i.counterparty_type = 'customer' AND c.id = i.counterparty_id) LEFT JOIN vendors v ON (i.counterparty_type = 'vendor' AND v.id = i.counterparty_id)" + (where.length ? " WHERE " + where.join(" AND ") : "") + " ORDER BY p.date DESC, p.id DESC LIMIT 500", vals);
      res.json(rows.map((p) => ({ id: Number(p.id), payNo: p.pay_no, date: p.date_s, amount: Number(p.amount), method: p.method, reference: p.reference, by: p.created_by, invNo: p.inv_no, invReference: p.inv_ref, direction: p.direction, counterpartyId: p.counterparty_id, counterparty: p.cp })));
    } catch (e) { fail(res, e); }
  });

  // ---------- ageing and statements ----------
  const BUCKETS = ["current", "d1_30", "d31_60", "d61_90", "d90p"] as const;
  const bucketOf = (overdue: number) => (overdue <= 0 ? "current" : overdue <= 30 ? "d1_30" : overdue <= 60 ? "d31_60" : overdue <= 90 ? "d61_90" : "d90p");
  async function ageing(direction: "out" | "in", asOf: string) {
    const rows = (await query(INV_SQL + " WHERE i.direction = $1 AND i.status NOT IN ('void','draft') AND i.kind IN ('customer','vendor','contractor')", [direction])).map(invOut).filter((r) => r.balance > 0.005).map((r) => ({ ...r, balance: r.balanceBase }));
    const by = new Map<string, any>();
    for (const r of rows) {
      const overdue = daysBetween(r.dueDate || r.date, asOf);
      const g = by.get(r.counterpartyId) || { counterpartyId: r.counterpartyId, name: r.counterparty, current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90p: 0, total: 0, disputed: 0, invoices: 0 };
      g[bucketOf(overdue)] = money(g[bucketOf(overdue)] + r.balance); g.total = money(g.total + r.balance); g.invoices += 1; if (r.status === "disputed") g.disputed = money(g.disputed + r.balance);
      by.set(r.counterpartyId, g);
    }
    const list = Array.from(by.values()).sort((a, b) => b.total - a.total);
    const totals: any = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90p: 0, total: 0, disputed: 0, invoices: 0 };
    for (const g of list) for (const k of [...BUCKETS, "total", "disputed", "invoices"]) totals[k] = k === "invoices" ? totals[k] + g[k] : money(totals[k] + g[k]);
    return { asOf, rows: list, totals };
  }
  router.get("/ar", view, async (req, res) => { try { res.json(await ageing("out", isDay(req.query.asOf) ? String(req.query.asOf) : saToday())); } catch (e) { fail(res, e); } });
  router.get("/ap", view, async (req, res) => { try { res.json(await ageing("in", isDay(req.query.asOf) ? String(req.query.asOf) : saToday())); } catch (e) { fail(res, e); } });

  router.get("/statement/:customerId", view, async (req, res) => {
    try {
      const asOf = isDay(req.query.asOf) ? String(req.query.asOf) : saToday();
      const c = (await query("SELECT id, code, name, vat_no, payment_terms_days FROM customers WHERE id = $1", [String(req.params.customerId)]))[0];
      if (!c) throw missing("Customer");
      const inv = (await query(INV_SQL + " WHERE i.direction = 'out' AND i.counterparty_id = $1 AND i.status NOT IN ('void','draft') AND i.kind = 'customer' ORDER BY i.date, i.id", [c.id])).map(invOut);
      const open = inv.filter((r) => r.balance > 0.005).map((r) => ({ invNo: r.invNo, date: r.date, dueDate: r.dueDate, reference: r.reference, total: r.total, paid: r.paid, credited: r.credited, balance: r.balance, daysOverdue: Math.max(0, daysBetween(r.dueDate || r.date, asOf)), bucket: bucketOf(daysBetween(r.dueDate || r.date, asOf)) }));
      const buckets: any = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90p: 0 };
      for (const r of open) buckets[r.bucket] = money(buckets[r.bucket] + r.balance);
      const recent = await query("SELECT p.pay_no, to_char(p.date,'YYYY-MM-DD') AS d, p.amount, p.method, i.inv_no FROM payments p JOIN invoices i ON i.id = p.invoice_id WHERE i.counterparty_id = $1 AND i.direction = 'out' AND p.date >= ($2::date - 60) ORDER BY p.date DESC", [c.id, asOf]);
      res.json({ asOf, customer: { id: c.id, code: c.code, name: c.name, vatNo: c.vat_no, termsDays: c.payment_terms_days }, rows: open, buckets, totalDue: money(open.reduce((a, r) => a + r.balance, 0)), recentPayments: recent.map((p) => ({ payNo: p.pay_no, date: p.d, amount: Number(p.amount), method: p.method, invNo: p.inv_no })) });
    } catch (e) { fail(res, e); }
  });
  // Remittance advice: what was paid to one supplier in a date range, by bill.
  router.get("/remittance/:vendorId", view, async (req, res) => {
    try {
      const v = (await query("SELECT id, code, name FROM vendors WHERE id = $1", [String(req.params.vendorId)]))[0];
      if (!v) throw missing("Supplier");
      const from = isDay(req.query.from) ? String(req.query.from) : addDays(saToday(), -30), to = isDay(req.query.to) ? String(req.query.to) : saToday();
      const rows = await query("SELECT p.pay_no, to_char(p.date,'YYYY-MM-DD') AS d, p.amount, p.method, p.reference, i.inv_no, i.reference AS supplier_ref, i.total FROM payments p JOIN invoices i ON i.id = p.invoice_id WHERE i.direction = 'in' AND i.counterparty_id = $1 AND p.date >= $2 AND p.date <= $3 ORDER BY p.date, p.id", [v.id, from, to]);
      res.json({ vendor: v, from, to, rows: rows.map((r) => ({ payNo: r.pay_no, date: r.d, amount: Number(r.amount), method: r.method, reference: r.reference, invNo: r.inv_no, supplierRef: r.supplier_ref, billTotal: Number(r.total) })), total: money(rows.reduce((a, r) => a + Number(r.amount), 0)) });
    } catch (e) { fail(res, e); }
  });

  // ---------- accounting export ----------
  // One row per document in a shape a Sage or Xero import maps easily: credit notes are negative. Marking exported stops them being exported twice.
  async function exportRows(direction: string, from: string, to: string, onlyNew: boolean) {
    const rows = (await query(INV_SQL + " WHERE i.direction = $1 AND i.status NOT IN ('void','draft') AND i.date >= $2 AND i.date <= $3" + (onlyNew ? " AND i.exported_at IS NULL" : "") + " ORDER BY i.date, i.id", [direction, from, to])).map(invOut);
    const lineVat = await query("SELECT l.invoice_id, MAX(l.vat_code) AS code FROM invoice_lines l GROUP BY l.invoice_id");
    return rows.map((r) => { const sign = isCredit(r.kind) ? -1 : 1; const code = (lineVat.find((x) => Number(x.invoice_id) === r.id) || { code: "S15" }).code; return { id: r.id, date: r.date, docNo: r.invNo, type: r.kind === "customer" ? "Invoice" : r.kind === "customer_credit" ? "Credit note" : r.kind === "vendor_credit" ? "Supplier credit" : "Supplier bill", accountCode: r.counterpartyCode, name: r.counterparty, reference: r.reference, net: money(sign * r.subtotal), vat: money(sign * r.vat), gross: money(sign * r.total), vatCode: r.vat === 0 ? (code === "EX" ? "EX" : "Z0") : "S15", currency: r.currency, dueDate: r.dueDate, exported: !!r.exportedAt }; });
  }
  const q2 = (s: unknown) => '"' + String(s ?? "").replace(/"/g, '""') + '"';
  router.get("/export", view, async (req, res) => {
    try {
      const direction = text(req.query.direction, 4) === "in" ? "in" : "out";
      const from = isDay(req.query.from) ? String(req.query.from) : addDays(saToday(), -31), to = isDay(req.query.to) ? String(req.query.to) : saToday();
      const rows = await exportRows(direction, from, to, req.query.unexported === "1");
      const st = await getSettings();
      const pkg = FORMATS.some((f) => f.value === text(req.query.package, 10)) ? text(req.query.package, 10) : String(st["accounting.format"] || "generic");
      if (text(req.query.format, 5) === "csv" || req.query.preview === "1") {
        const ids = rows.map((r) => r.id);
        const ls = ids.length ? (await query("SELECT invoice_id, description, qty, unit_price, amount, vat_code FROM invoice_lines WHERE invoice_id = ANY($1::bigint[]) ORDER BY invoice_id, line_no", [ids])).map((l) => ({ invoiceId: Number(l.invoice_id), description: l.description, qty: Number(l.qty), unitPrice: Number(l.unit_price), amount: Number(l.amount), vatCode: l.vat_code })) : [];
        const out = accountingExport(pkg, direction, rows, ls, { sales: String(st["accounting.salesAccount"] || "200"), purchases: String(st["accounting.purchasesAccount"] || "300") });
        if (req.query.preview === "1") { res.json({ package: pkg, columns: out.columns, rows: out.rows.slice(0, 50), count: out.rows.length }); return; }
        const csv = [out.columns.join(",")].concat(out.rows.map((r) => r.map(q2).join(","))).join("\r\n");
        res.setHeader("Content-Type", "text/csv; charset=utf-8"); res.setHeader("Content-Disposition", 'attachment; filename="' + (direction === "out" ? "sales" : "purchases") + "-" + pkg + "-" + from + "-to-" + to + '.csv"'); res.send(csv); return;
      }
      res.json({ direction, from, to, package: pkg, rows, net: money(rows.reduce((a, r) => a + r.net, 0)), vat: money(rows.reduce((a, r) => a + r.vat, 0)), gross: money(rows.reduce((a, r) => a + r.gross, 0)) });
    } catch (e) { fail(res, e); }
  });
  router.post("/export/mark", match, async (req, res) => {
    try {
      const b = req.body || {}, direction = b.direction === "in" ? "in" : "out";
      if (!isDay(b.from) || !isDay(b.to)) throw bad("Give the date range (yyyy-mm-dd).");
      const ref = text(b.ref, 60) || "EXP-" + saToday();
      const ids = (await exportRows(direction, b.from, b.to, true)).map((r) => r.id);
      if (ids.length) await query("UPDATE invoices SET exported_at = now(), accounting_ref = $2 WHERE id = ANY($1::bigint[])", [ids, ref]);
      await audit(req, "export", "invoices", ref, null, { count: ids.length });
      res.json({ marked: ids.length, ref });
    } catch (e) { fail(res, e); }
  });

  // ---------- summary ----------
  router.get("/summary", view, async (_req, res) => {
    try {
      const today = saToday();
      const ar = await ageing("out", today), ap = await ageing("in", today);
      const mq = await query("SELECT status, count(*)::int AS n, COALESCE(SUM(total),0) AS v FROM invoices WHERE direction = 'in' AND kind IN ('vendor','contractor') AND status IN ('matched','disputed') GROUP BY status");
      const g = (s: string) => mq.find((x) => x.status === s) || { n: 0, v: 0 };
      const dueSoon = (await query(INV_SQL + " WHERE i.direction = 'in' AND i.status IN ('approved','part_paid') AND i.kind IN ('vendor','contractor') AND i.due_date <= $1::date + 7", [today])).map(invOut).filter((r) => r.balance > 0.005);
      res.json({ arTotal: ar.totals.total, arOver60: money(ar.totals.d61_90 + ar.totals.d90p), apTotal: ap.totals.total, apDisputed: ap.totals.disputed, billsAwaitingApproval: g("matched").n, disputedBills: g("disputed").n, disputedValue: money(Number(g("disputed").v)), billsDueThisWeek: dueSoon.length, billsDueValue: money(dueSoon.reduce((a, r) => a + r.balance, 0)), toInvoice: (await query(SHIPPED_SQL)).length });
    } catch (e) { fail(res, e); }
  });
}
