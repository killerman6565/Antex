import { refAddName } from "../ref/readthrough";
import { Router, type IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { audit } from "../lib/audit";
import { newId } from "../ref/store";
import { customerIdFor } from "../ref/resolve";

// Sales: customers, costing proposals (listed here with a sales status), price lists, the order book.
// Mounted at /api/sales. Reading needs sales.view, changing needs sales.edit (everyone passes in the demo).
const router: IRouter = Router();
const view = requirePerm("sales.view");
const edit = requirePerm("sales.edit");

const text = (v: unknown, n = 200) => String(v === undefined || v === null ? "" : v).trim().slice(0, n);
const num = (v: unknown): number | null => { if (v === null || v === undefined || v === "") return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const date = (v: unknown): string | null => { const s = text(v, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null; };
const fail = (res: any, e: any) => res.status(e && e.status ? e.status : 500).json({ error: e && e.message ? e.message : "Server error" });
const bad = (message: string) => Object.assign(new Error(message), { status: 400 });
const missing = (what: string) => Object.assign(new Error(what + " not found"), { status: 404 });

// ---- Customers ----

const customerView = (c: any) => ({
  id: c.id, code: c.code, name: c.name, vatNo: c.vat_no, currency: c.currency, paymentTermsDays: c.payment_terms_days, vatTreatment: c.vat_treatment,
  shipTo: Array.isArray(c.ship_to) ? c.ship_to : [], contacts: Array.isArray(c.contacts) ? c.contacts : [], active: c.active,
});
const cleanShipTo = (v: unknown) => (Array.isArray(v) ? v : []).map((x: any) => ({ code: text(x && x.code, 30), name: text(x && x.name, 120), address: text(x && x.address, 300), dc: x && x.dc === true })).filter((x) => x.code || x.name);
const cleanContacts = (v: unknown) => (Array.isArray(v) ? v : []).map((x: any) => ({ name: text(x && x.name, 120), email: text(x && x.email, 160), phone: text(x && x.phone, 40), role: text(x && x.role, 80) })).filter((x) => x.name || x.email);

router.get("/customers", view, async (_req, res) => {
  try {
    const rows = await query(
      "SELECT c.*, (SELECT count(*)::int FROM orders o WHERE o.customer_id = c.id) AS jobs, " +
        "(SELECT count(*)::int FROM orders o WHERE o.customer_id = c.id AND COALESCE(o.dispatched_date, '') = '' AND o.status NOT ILIKE '%cancel%' AND o.status NOT ILIKE '%dispatch%') AS open_jobs, " +
        "(SELECT count(*)::int FROM styles s WHERE s.customer_id = c.id) AS styles FROM customers c ORDER BY c.active DESC, c.name",
    );
    res.json(rows.map((r) => ({ ...customerView(r), jobs: r.jobs, openJobs: r.open_jobs, styles: r.styles })));
  } catch (e) { fail(res, e); }
});

router.post("/customers", edit, async (req, res) => {
  try {
    const b = req.body || {};
    const name = text(b.name, 120);
    if (!name) throw bad("A name is required.");
    if ((await query("SELECT 1 FROM customers WHERE lower(name) = lower($1)", [name])).length) throw bad("There is already a customer called " + name + ".");
    const id = await customerIdFor(name);
    await applyCustomer(id, b);
    await refAddName("customers", name).catch(() => undefined); // the Settings list shows it too
    await audit(req, "create", "customer", id, null, { name });
    res.status(201).json(customerView((await query("SELECT * FROM customers WHERE id = $1", [id]))[0]));
  } catch (e) { fail(res, e); }
});

async function applyCustomer(id: string, b: any) {
  const sets: string[] = [], vals: unknown[] = [id];
  const put = (col: string, v: unknown, cast = "") => { vals.push(v); sets.push(col + " = $" + vals.length + cast); };
  if (b.code !== undefined) { const c = text(b.code, 20).toUpperCase(); if (!c) throw bad("A code is required."); put("code", c); }
  if (b.vatNo !== undefined) put("vat_no", text(b.vatNo, 30));
  if (b.currency !== undefined) put("currency", text(b.currency, 3).toUpperCase() || "ZAR");
  if (b.paymentTermsDays !== undefined) put("payment_terms_days", Math.min(365, Math.max(0, Math.round(Number(b.paymentTermsDays)) || 0)));
  if (b.vatTreatment !== undefined) put("vat_treatment", text(b.vatTreatment, 10) === "ZERO" ? "ZERO" : "STANDARD");
  if (b.shipTo !== undefined) put("ship_to", JSON.stringify(cleanShipTo(b.shipTo)), "::jsonb");
  if (b.contacts !== undefined) put("contacts", JSON.stringify(cleanContacts(b.contacts)), "::jsonb");
  if (b.active !== undefined) put("active", b.active === true);
  if (sets.length) await query("UPDATE customers SET " + sets.join(", ") + " WHERE id = $1", vals);
}

router.put("/customers/:id", edit, async (req, res) => {
  try {
    const b = req.body || {};
    if (!(await query("SELECT 1 FROM customers WHERE id = $1", [String(req.params.id)])).length) throw missing("Customer");
    if (b.name !== undefined) {
      const name = text(b.name, 120);
      if (!name) throw bad("A name is required.");
      if ((await query("SELECT 1 FROM customers WHERE lower(name) = lower($1) AND id <> $2", [name, String(req.params.id)])).length) throw bad("There is already a customer called " + name + ".");
      await query("UPDATE customers SET name = $2 WHERE id = $1", [String(req.params.id), name]);
    }
    await applyCustomer(String(req.params.id), b);
    await audit(req, "update", "customer", String(req.params.id), null, b);
    res.json(customerView((await query("SELECT * FROM customers WHERE id = $1", [String(req.params.id)]))[0]));
  } catch (e: any) { if (e && e.code === "23505") { res.status(400).json({ error: "That code is already used by another customer." }); return; } fail(res, e); }
});

// ---- Proposals: the costing proposals, seen from Sales ----
// The proposals stay where Costing makes them (one JSON document each). Sales reads them and gives each a sales status:
// Draft is an enquiry, Costed and Sent are quoted, Approved is accepted, Rejected is lost (with a reason).

const SALES_STATUS: Record<string, string> = { Draft: "enquiry", Costed: "quoted", Sent: "quoted", Approved: "accepted", Rejected: "lost" };

router.get("/proposals", view, async (_req, res) => {
  try {
    let rows: any[] = [];
    try { rows = await query("SELECT data, updated_at FROM costing_proposals ORDER BY updated_at DESC"); } catch { rows = []; } // Costing has not been opened yet
    const customers = await query("SELECT id, name FROM customers");
    const byName = new Map(customers.map((c) => [String(c.name).toLowerCase(), c.id]));
    res.json(rows.map((r) => {
      const p = r.data || {};
      return {
        id: p.id, customer: p.customer || "", customerId: p.customerId || byName.get(String(p.customer || "").toLowerCase()) || "",
        style: p.style || "", colour: p.colour || "", units: Number(p.units) || 0, costingStatus: p.status || "Draft",
        status: SALES_STATUS[p.status] || "enquiry", lostReason: p.lostReason || "", lostReasonId: p.lostReasonId || "",
        pushedOrderId: p.pushedOrderId || null, updatedAt: r.updated_at,
      };
    }));
  } catch (e) { fail(res, e); }
});

// Marks a proposal lost and keeps why. The reason comes from the lost_quote reasons (Settings, Reasons); "Other" needs a note.
router.put("/proposals/:id/lost", edit, async (req, res) => {
  try {
    const reasonId = text(req.body && req.body.reasonId, 60), note = text(req.body && req.body.note, 300);
    const reason = reasonId ? (await query("SELECT id, name FROM reason_codes WHERE id = $1 AND kind = 'lost_quote'", [reasonId]))[0] : null;
    if (!reason) throw bad("Pick a reason from the list.");
    if (/^other$/i.test(reason.name) && !note) throw bad("Other needs a note.");
    const cur = (await query("SELECT data FROM costing_proposals WHERE id = $1", [String(req.params.id)]))[0];
    if (!cur) throw missing("Proposal");
    const next = { ...cur.data, status: "Rejected", lostReason: reason.name + (note ? ": " + note : ""), lostReasonId: reason.id, customerId: cur.data.customerId || (await customerIdFor(cur.data.customer)) };
    await query("UPDATE costing_proposals SET data = $2::jsonb, updated_at = now() WHERE id = $1", [String(req.params.id), JSON.stringify(next)]);
    await audit(req, "lost", "costing_proposal", String(req.params.id), null, { reason: next.lostReason });
    res.json({ id: String(req.params.id), status: "lost", lostReason: next.lostReason });
  } catch (e) { fail(res, e); }
});

// ---- Price lists ----

async function priceList(id: number | string) {
  const lists = await query("SELECT p.*, c.name AS customer_name, s.name AS season_name FROM price_lists p LEFT JOIN customers c ON c.id = p.customer_id LEFT JOIN seasons s ON s.id = p.season_id WHERE p.id = $1", [id]);
  if (!lists.length) return null;
  const l = lists[0];
  const lines = await query("SELECT l.*, s.style_no, s.name AS style_name FROM price_list_lines l LEFT JOIN styles s ON s.id = l.style_id WHERE l.price_list_id = $1 ORDER BY s.style_no, l.id", [id]);
  return {
    id: Number(l.id), name: l.name, customerId: l.customer_id, customerName: l.customer_name || "", seasonId: l.season_id, seasonName: l.season_name || "", validFrom: l.valid_from, validTo: l.valid_to,
    lines: lines.map((x) => ({ id: Number(x.id), styleId: x.style_id, styleNo: x.style_no || "", styleName: x.style_name || "", price: Number(x.price), currency: x.currency })),
  };
}

router.get("/price-lists", view, async (_req, res) => {
  try {
    const rows = await query("SELECT id FROM price_lists ORDER BY id DESC");
    res.json((await Promise.all(rows.map((r) => priceList(r.id)))).filter(Boolean));
  } catch (e) { fail(res, e); }
});

async function savePriceList(id: number | null, b: any): Promise<number> {
  const lines: any[] = Array.isArray(b.lines) ? b.lines : [];
  for (const l of lines) if (!text(l && l.styleId, 60) || num(l && l.price) === null || (num(l.price) as number) < 0) throw bad("Every line needs a style and a price.");
  return withTx(async (q) => {
    let pid = id;
    const vals = [text(b.customerId, 60), text(b.seasonId, 60), text(b.name, 120), date(b.validFrom), date(b.validTo)];
    if (pid === null) pid = Number((await q("INSERT INTO price_lists (customer_id, season_id, name, valid_from, valid_to) VALUES ($1,$2,$3,$4,$5) RETURNING id", vals))[0].id);
    else {
      if (!(await q("UPDATE price_lists SET customer_id = $2, season_id = $3, name = $4, valid_from = $5, valid_to = $6 WHERE id = $1 RETURNING id", [pid, ...vals])).length) throw missing("Price list");
    }
    if (b.lines !== undefined) {
      await q("DELETE FROM price_list_lines WHERE price_list_id = $1", [pid]);
      for (const l of lines) await q("INSERT INTO price_list_lines (price_list_id, style_id, price, currency) VALUES ($1,$2,$3,$4)", [pid, text(l.styleId, 60), num(l.price), text(l.currency, 3).toUpperCase() || "ZAR"]);
    }
    return pid as number;
  });
}

router.post("/price-lists", edit, async (req, res) => {
  try {
    if (!text(req.body && req.body.name, 120)) throw bad("A name is required.");
    const id = await savePriceList(null, req.body || {});
    await audit(req, "create", "price_list", id, null, { name: req.body.name });
    res.status(201).json(await priceList(id));
  } catch (e) { fail(res, e); }
});

router.put("/price-lists/:id", edit, async (req, res) => {
  try {
    const id = parseInt(String(req.params.id), 10);
    if (Number.isNaN(id)) throw missing("Price list");
    await savePriceList(id, req.body || {});
    res.json(await priceList(id));
  } catch (e) { fail(res, e); }
});

// ---- Order book ----
// What is still to be made and sent, by customer. Value uses the selling price on the job's units where there is one.

router.get("/order-book", view, async (_req, res) => {
  try {
    const rows = await query(
      "SELECT COALESCE(NULLIF(c.name, ''), o.client) AS customer, count(DISTINCT o.id)::int AS jobs, " +
        "COALESCE(sum(u.ordered - u.dispatched), 0)::int AS units_open, " +
        "sum((u.ordered - u.dispatched) * u.selling_price) AS value_open, count(u.selling_price)::int AS priced_rows, count(*)::int AS rows " +
        "FROM orders o LEFT JOIN customers c ON c.id = o.customer_id JOIN order_units u ON u.order_id = o.id " +
        "WHERE COALESCE(o.dispatched_date, '') = '' AND o.status NOT ILIKE '%cancel%' AND o.status NOT ILIKE '%dispatch%' " +
        "GROUP BY 1 ORDER BY units_open DESC",
    );
    res.json(rows.map((r) => ({ customer: r.customer, jobs: r.jobs, unitsOpen: r.units_open, valueOpen: r.value_open === null ? null : Number(r.value_open), allPriced: r.priced_rows === r.rows })));
  } catch (e) { fail(res, e); }
});

import { registerSalesOrders } from "./orders";
registerSalesOrders(router);

export default router;
