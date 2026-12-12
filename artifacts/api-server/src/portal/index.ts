import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { createHash, randomBytes } from "node:crypto";
import { query } from "../lib/pg";
import { getAuth } from "@clerk/express";
import { DEMO_MODE } from "../lib/demo";
import { portalUserFor } from "./lock";
import { getSettings } from "../appSettings";
import { raiseCall } from "../calls/lib";
import { text, saToday } from "../purchasing/util";

// The customer portal (round R15). Mounted at /api/portal. A customer sees their own orders and nothing else.
//
// Rules this file keeps:
//  * Every response is built here, field by field, from an allow-list. It never returns a database row and never calls an internal endpoint.
//  * Every query is bound to the customer id the request is signed in as. Another customer's order, shipment or approval answers "not found".
//  * Who the customer is: in the demo, a "view as" picker sends ?as=<customer id> (only when DEMO_MODE is on). In production, the signed-in user's email must be in portal_users; no match, no portal.
//    That email is looked up from Clerk by user id (getAuth(req).userId, then users.getUser) and only a verified address counts. A token claim is never trusted for it (a username sign-in has none, and req.auth is a function in this Clerk version, not an object).
//  * Fail closed: if Clerk or the database cannot answer, the portal answers 500 "unavailable" and the staff routes answer 503 (routes/index.ts), never "let it through". A portal-only account (on portal_users, no team role, not an administrator) gets 403 on every staff route.
//  * A share link (off by default, a setting) is a long random token for one order or one customer: read-only, expiring, revocable; only its hash is stored.
//  * The portal is off by default (a setting) and each customer is switched on one at a time. Every view and download writes a row to portal_audit. Responses are marked no-store.
// What the factory publishes (status, expected date, plain reason) is what the customer sees: the internal prediction and its causes never leave the building.
const router: IRouter = Router();

type Ctx = { customerId: string; customerName: string; who: string; viaShare: boolean; shareOrderId: number | null };
const REASONS = ["Waiting for your approval", "Material delay", "Production delay", "Quality check"];
export const PORTAL_REASONS = REASONS;
const STAGES = ["Confirmed", "Materials in", "Cutting", "Sewing", "Finishing", "Packed", "Shipped", "Delivered"];
const hash = (t: string) => createHash("sha256").update(t).digest("hex");
const safeId = (v: unknown) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
const audit = (c: Ctx, action: string, orderId: number | null, detail = "") => query("INSERT INTO portal_audit (customer_id, who, action, order_id, detail) VALUES ($1,$2,$3,$4,$5)", [c.customerId, c.who, action, orderId, detail.slice(0, 200)]).catch(() => undefined);

async function authorise(req: Request, res: Response, next: NextFunction) {
  try {
    res.setHeader("Cache-Control", "no-store");
    const set = await getSettings();
    if (set["portal.enabled"] !== "on") { res.status(403).json({ error: "The customer portal is not switched on." }); return; }
    let customerId = "", who = "", via = false, shareOrder: number | null = null;
    // A share link arrives as /shared/<token>/<anything the portal serves>: the token is taken off and the rest is routed as usual, read only.
    const sm = /^\/shared\/([^/?]+)(\/[^?]*)?(\?.*)?$/.exec(req.url); let token = "";
    if (sm) { token = sm[1]; req.url = (sm[2] || "/") + (sm[3] || ""); }
    if (token) {
      if (set["portal.shareLinks"] !== "on") { res.status(404).json({ error: "Not found" }); return; }
      const l = (await query("SELECT * FROM portal_share_links WHERE token_hash = $1 AND NOT revoked AND expires_at > now()", [hash(token)]))[0];
      if (!l) { res.status(404).json({ error: "Not found" }); return; }
      customerId = l.customer_id; via = true; shareOrder = l.order_id === null ? null : Number(l.order_id); who = "share link";
    } else if (DEMO_MODE) {
      customerId = text(req.query.as || req.headers["x-portal-as"], 60); who = "demo viewer";
    } else {
      // The email is looked up from Clerk for this signed-in user (verified addresses only); a token claim is never trusted.
      const { userId } = getAuth(req);
      if (!userId) { res.status(401).json({ error: "Sign in to see your orders." }); return; }
      const pu = await portalUserFor(userId);
      if (!pu) { res.status(403).json({ error: "This sign-in has no portal access." }); return; }
      customerId = pu.customerId; who = pu.email;
    }
    if (!customerId) { res.status(401).json({ error: "Choose who you are viewing as." }); return; }
    const acc = (await query("SELECT a.enabled, c.name FROM customers c LEFT JOIN portal_access a ON a.customer_id = c.id WHERE c.id = $1", [customerId]))[0];
    if (!acc || !acc.enabled) { res.status(403).json({ error: "The portal is not switched on for this customer." }); return; }
    (req as any).portal = { customerId, customerName: acc.name, who, viaShare: via, shareOrderId: shareOrder } as Ctx;
    next();
  } catch (e: any) { res.status(500).json({ error: "The portal is unavailable." }); }
}
const P = (req: Request): Ctx => (req as any).portal;

// ---- stage mapping, in one place: the factory's internal stages to what a customer sees
function stageIndex(o: any, f: any, ev: Map<string, any>, delivered: boolean): number {
  const st = String(o.status || "");
  if (delivered) return 7;
  if (o.dispatched_date || /dispatch/i.test(st)) return 6;
  const ordered = Number(f ? f.units_ordered : 0), packed = Number(f ? f.units_packed : 0);
  if (ordered > 0 && packed >= ordered * 0.98) return 5;
  if ((f && Number(f.units_offline) > 0) || /finish|pack/i.test(st)) return 4;
  if ((f && Number(f.units_online) > 0) || /on-?line|sew/i.test(st)) return 3;
  if ((f && Number(f.units_cut) > 0) || /cut/i.test(st)) return 2;
  if (ev.has("fabric_received") && ev.get("fabric_received").at) return 1;
  return 0;
}
const day = (v: any) => (v ? new Date(v).toISOString().slice(0, 10) : "");

// A customer can have hundreds of orders: the list asks for the ones in progress or the ones shipped, at most 100 of each, so a phone never downloads the lot.
async function ordersOf(c: Ctx, onlyId: number | null = null, scope = "") {
  const open = "(o.dispatched_date IS NULL OR o.dispatched_date = '')";
  const where = onlyId ? "AND o.id = $2" : "AND ($2::int IS NULL OR true) " + (scope === "shipped" ? "AND NOT " + open : scope === "open" ? "AND " + open : "");
  const rows = await query(`SELECT o.id, o.order_no, o.customer_po, o.style_name, o.description, o.colour, o.ordered_quantity, o.delivery_date, o.dispatched_date, o.status, s.style_no, s.image_path, f.units_ordered, f.units_cut, f.units_online, f.units_offline, f.units_packed, f.units_shipped,
      p.status AS pub_status, p.expected_date AS pub_expected, p.reason AS pub_reason, p.published_at, COALESCE(p.hidden, false) AS hidden,
      (SELECT count(*)::int FROM portal_approvals a WHERE a.order_id = o.id AND a.customer_id = o.customer_id AND a.status = 'waiting') AS waiting,
      EXISTS (SELECT 1 FROM shipments sh WHERE sh.status = 'delivered' AND sh.sales_order_ids ?| ARRAY(SELECT so.id::text FROM sales_orders so WHERE so.order_id = o.id)) AS delivered
    FROM orders o LEFT JOIN styles s ON s.id = o.style_id LEFT JOIN job_facts f ON f.order_id = o.id LEFT JOIN portal_publish p ON p.order_id = o.id
    WHERE o.customer_id = $1 ${where} AND o.status !~* 'cancel' AND COALESCE(p.hidden, false) = false ORDER BY (o.dispatched_date IS NULL OR o.dispatched_date = '') DESC, (CASE WHEN (o.dispatched_date IS NULL OR o.dispatched_date = '') THEN o.delivery_date END) ASC NULLS LAST, o.delivery_date DESC NULLS LAST, o.id LIMIT 100`, [c.customerId, onlyId]);
  const { timelines } = await import("../om/thread");
  const tl = await timelines(rows.map((r) => Number(r.id)));
  return rows.map((o) => {
    const ev = new Map((tl.get(Number(o.id)) || []).map((e) => [e.key, e]));
    const idx = stageIndex(o, o, ev, !!o.delivered);
    const stageDates = [ "", day(ev.get("fabric_received")?.at), day(ev.get("cut_started")?.at), day(ev.get("first_on_line")?.at), day(ev.get("last_off_line")?.at), day(ev.get("received_fg")?.at), day(ev.get("shipped")?.at || o.dispatched_date), "" ];
    return { o, idx, stageDates };
  });
}
// The allow-list serialiser for one order: nothing here comes from a spread of the row.
function orderOut(x: { o: any; idx: number; stageDates: string[] }) {
  const o = x.o; const shipped = !!o.dispatched_date || /dispatch/i.test(String(o.status || ""));
  return {
    id: Number(o.id), orderNo: o.order_no, customerPo: o.customer_po || "", style: [...new Set([o.style_no, o.style_name].filter(Boolean))].join(" ") || o.description || "", colour: o.colour || "", quantity: Number(o.ordered_quantity) || 0,
    deliveryDate: o.delivery_date || "", stage: STAGES[x.idx], stageIndex: x.idx, stages: STAGES.map((n, i) => ({ name: n, done: i < x.idx, current: i === x.idx, date: x.stageDates[i] || "" })),
    status: shipped ? "shipped" : (o.pub_status || "on_track"), expectedDate: shipped ? (o.dispatched_date || "") : (o.pub_expected || o.delivery_date || ""), reason: shipped ? "" : (o.pub_reason || ""), publishedAt: o.published_at || null, waitingOnYou: Number(o.waiting) || 0,
  };
}

router.use(authorise);

router.get("/me", async (req, res) => {
  const c = P(req); const a = (await query("SELECT show_stock, show_invoices FROM portal_access WHERE customer_id = $1", [c.customerId]))[0] || {};
  await audit(c, "view", null, "me");
  res.json({ customer: c.customerName, canApprove: !c.viaShare, canAsk: !c.viaShare, showStock: !!a.show_stock, showInvoices: !!a.show_invoices, readOnly: c.viaShare });
});
router.get("/orders", async (req, res) => {
  const c = P(req); await audit(c, "view", null, "orders");
  const scope = req.query.scope === "shipped" ? "shipped" : "open";
  const list = c.shareOrderId ? await ordersOf(c, c.shareOrderId) : await ordersOf(c, null, scope);
  res.json({ orders: list.map(orderOut) });
});
router.get("/orders/:id", async (req, res) => {
  const c = P(req); const id = safeId(req.params.id); if (!id || (c.shareOrderId && c.shareOrderId !== id)) { res.status(404).json({ error: "Not found" }); return; }
  const one = (await ordersOf(c, id))[0]; if (!one) { res.status(404).json({ error: "Not found" }); return; }
  await audit(c, "view", id, "order");
  const units = await query("SELECT oc.colour, u.size, u.ordered, u.packed, u.dispatched FROM order_units u JOIN order_colourways oc ON oc.id = u.order_colourway_id WHERE u.order_id = $1 ORDER BY oc.position, u.position, u.size", [id]);
  const ships = await query("SELECT DISTINCT sh.id, sh.ship_no, sh.shipped_at, sh.eta, sh.status FROM shipments sh JOIN sales_orders so ON sh.sales_order_ids ? so.id::text WHERE so.order_id = $1 AND sh.customer_id = $2 AND sh.status IN ('shipped','delivered') ORDER BY sh.shipped_at", [id, c.customerId]);
  const msgs = await query("SELECT direction, body, at FROM portal_messages WHERE order_id = $1 AND customer_id = $2 ORDER BY id", [id, c.customerId]);
  const appr = await query("SELECT id, kind, needed_by, effect, status, comment, decided_at FROM portal_approvals WHERE order_id = $1 AND customer_id = $2 ORDER BY id DESC", [id, c.customerId]);
  res.json({
    ...orderOut(one), imagePath: one.o.image_path || "",
    quantities: units.map((u) => ({ colour: u.colour, size: u.size, ordered: Number(u.ordered), packed: Number(u.packed), shipped: Number(u.dispatched) })),
    shipments: ships.map((s) => ({ id: Number(s.id), number: s.ship_no, shippedAt: s.shipped_at, expected: s.eta, status: s.status === "delivered" ? "delivered" : "shipped" })),
    approvals: appr.map((a) => ({ id: Number(a.id), kind: a.kind, neededBy: a.needed_by, effect: a.effect, status: a.status, comment: a.comment, decidedAt: a.decided_at })),
    messages: msgs.map((m) => ({ from: m.direction === "in" ? "You" : "The factory", body: m.body, at: m.at })),
  });
});
// The packing list for a shipment of the customer's own order: quantities by style, colour and size, nothing else.
router.get("/shipments/:id/packing-list", async (req, res) => {
  const c = P(req); const id = safeId(req.params.id); if (!id) { res.status(404).json({ error: "Not found" }); return; }
  const sh = (await query("SELECT id, ship_no, shipped_at FROM shipments WHERE id = $1 AND customer_id = $2 AND status IN ('shipped','delivered')", [id, c.customerId]))[0];
  if (!sh || (c.shareOrderId && !(await query("SELECT 1 FROM shipments s JOIN sales_orders so ON s.sales_order_ids ? so.id::text WHERE s.id = $1 AND so.order_id = $2", [id, c.shareOrderId])).length)) { res.status(404).json({ error: "Not found" }); return; }
  const lines = await query("SELECT st.style_no, st.name AS style, sk.size, COALESCE(cw.colour,'') AS colour, sum(cl.qty)::int AS qty FROM cartons ca JOIN carton_lines cl ON cl.carton_id = ca.id JOIN skus sk ON sk.id = cl.sku_id LEFT JOIN styles st ON st.id = sk.style_id LEFT JOIN style_colourways cw ON cw.id = sk.colourway_id WHERE ca.shipment_id = $1 GROUP BY 1,2,3,4 ORDER BY 1,4,3", [id]);
  const cartons = Number((await query("SELECT count(*)::int AS n FROM cartons WHERE shipment_id = $1", [id]))[0].n);
  await audit(c, "download", null, "packing list " + sh.ship_no);
  const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m] as string));
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send("<!doctype html><meta charset=utf-8><title>Packing list " + esc(sh.ship_no) + "</title><style>body{font:14px Arial;margin:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #bbb;padding:6px;text-align:left}</style><h2>Packing list " + esc(sh.ship_no) + "</h2><p>" + esc(c.customerName) + ". Shipped " + esc(day(sh.shipped_at)) + ". " + cartons + " cartons.</p><table><tr><th>Style</th><th>Colour</th><th>Size</th><th>Units</th></tr>" + lines.map((l: any) => "<tr><td>" + esc((l.style_no || "") + " " + (l.style || "")) + "</td><td>" + esc(l.colour) + "</td><td>" + esc(l.size) + "</td><td>" + l.qty + "</td></tr>").join("") + "</table>");
});
router.get("/waiting", async (req, res) => {
  const c = P(req); await audit(c, "view", null, "waiting");
  // A share link made for one order only shows what is waiting on that order.
  const rows = await query("SELECT a.id, a.order_id, o.order_no, a.kind, a.needed_by, a.effect FROM portal_approvals a JOIN orders o ON o.id = a.order_id WHERE a.customer_id = $1 AND a.status = 'waiting'" + (c.shareOrderId ? " AND a.order_id = $2" : "") + " ORDER BY a.needed_by = '', a.needed_by", c.shareOrderId ? [c.customerId, c.shareOrderId] : [c.customerId]);
  res.json({ approvals: rows.map((a) => ({ id: Number(a.id), orderId: Number(a.order_id), orderNo: a.order_no, kind: a.kind, neededBy: a.needed_by, effect: a.effect })) });
});
router.post("/approvals/:id/decide", async (req, res) => {
  const c = P(req); if (c.viaShare) { res.status(403).json({ error: "A share link can only look." }); return; }
  const id = safeId(req.params.id); const a = id ? (await query("SELECT * FROM portal_approvals WHERE id = $1 AND customer_id = $2 AND status = 'waiting'", [id, c.customerId]))[0] : null;
  if (!a) { res.status(404).json({ error: "Not found" }); return; }
  const decision = text(req.body && req.body.decision, 10) === "approve" ? "approved" : "comment"; const comment = text(req.body && req.body.comment, 400);
  if (decision === "comment" && !comment) { res.status(400).json({ error: "Say what needs to change." }); return; }
  // Only a waiting approval can be decided, so a double submit is answered with 409 and nothing is applied twice.
  const done = await query("UPDATE portal_approvals SET status = $2, comment = $3, decided_at = now(), decided_by = $4 WHERE id = $1 AND status = 'waiting' RETURNING id", [id, decision, comment, c.who]);
  if (!done.length) { res.status(409).json({ error: "This approval has already been answered." }); return; }
  // An approval writes its date on the critical path step, so the factory sees it without anyone retyping it.
  if (decision === "approved" && a.step_key) await query("INSERT INTO critical_path_actuals_v2 (order_id, step_key, actual_date) VALUES ($1,$2,$3) ON CONFLICT (order_id, step_key) DO UPDATE SET actual_date = EXCLUDED.actual_date, updated_at = now()", [String(a.order_id), a.step_key, saToday()]).catch(() => undefined);
  if (decision === "comment") await raiseCall({ type: "customer_question", orderId: Number(a.order_id), note: c.customerName + " commented on the " + a.kind + " approval: " + comment, link: "/om/jobs/" + a.order_id, by: c.who });
  await audit(c, decision, Number(a.order_id), a.kind);
  res.json({ ok: true, status: decision });
});
router.post("/orders/:id/messages", async (req, res) => {
  const c = P(req); if (c.viaShare) { res.status(403).json({ error: "A share link can only look." }); return; }
  const id = safeId(req.params.id); const o = id ? (await query("SELECT id, order_no FROM orders WHERE id = $1 AND customer_id = $2", [id, c.customerId]))[0] : null; if (!o) { res.status(404).json({ error: "Not found" }); return; }
  const body = text(req.body && req.body.body, 1000); if (!body) { res.status(400).json({ error: "Write your question." }); return; }
  const callId = await raiseCall({ type: "customer_question", orderId: Number(o.id), note: c.customerName + ": " + body.slice(0, 300), link: "/om/jobs/" + o.id, by: c.who });
  await query("INSERT INTO portal_messages (order_id, customer_id, direction, body, by_user, call_id) VALUES ($1,$2,'in',$3,$4,$5)", [o.id, c.customerId, body, c.who, callId]);
  await audit(c, "message", Number(o.id)); res.status(201).json({ ok: true });
});

export default router;
