import { Router, type IRouter } from "express";
import { createHash, randomBytes } from "node:crypto";
import { query } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { audit } from "../lib/audit";
import { text, fail, bad, missing, saToday } from "../purchasing/util";
import { PORTAL_REASONS } from "./index";

// The factory's side of the portal (mounted at /api/portal-admin): who has access, what is published for each job, approvals asked for, replies to questions, and share links.
const router: IRouter = Router();
const view = requirePerm("sales.view");
const edit = requirePerm("sales.edit");
const hash = (t: string) => createHash("sha256").update(t).digest("hex");
const by = (req: any) => text(req.body && req.body.by, 80) || "Demo user";

router.get("/reasons", view, (_req, res) => res.json({ reasons: PORTAL_REASONS }));
router.get("/customers", view, async (_req, res) => {
  try {
    const rows = await query("SELECT c.id, c.name, c.active, COALESCE(a.enabled,false) AS enabled, COALESCE(a.auto_publish_days,0) AS auto_days, COALESCE(a.show_stock,false) AS show_stock, COALESCE(a.show_invoices,false) AS show_invoices, (SELECT max(at) FROM portal_audit p WHERE p.customer_id = c.id) AS last_view, (SELECT count(*)::int FROM portal_approvals x WHERE x.customer_id = c.id AND x.status = 'waiting') AS waiting, (SELECT count(*)::int FROM portal_users u WHERE u.customer_id = c.id AND u.active) AS users FROM customers c LEFT JOIN portal_access a ON a.customer_id = c.id WHERE c.active ORDER BY c.name");
    res.json(rows.map((r) => ({ id: r.id, name: r.name, enabled: r.enabled, autoPublishDays: r.auto_days, showStock: r.show_stock, showInvoices: r.show_invoices, lastView: r.last_view, waitingApprovals: r.waiting, users: r.users })));
  } catch (e) { fail(res, e); }
});
router.put("/customers/:id", edit, async (req, res) => {
  try {
    const id = text(req.params.id, 60), b = req.body || {}; if (!(await query("SELECT 1 FROM customers WHERE id = $1", [id])).length) throw missing("Customer");
    await query("INSERT INTO portal_access (customer_id, enabled, auto_publish_days, show_stock, show_invoices) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (customer_id) DO UPDATE SET enabled = EXCLUDED.enabled, auto_publish_days = EXCLUDED.auto_publish_days, show_stock = EXCLUDED.show_stock, show_invoices = EXCLUDED.show_invoices, updated_at = now()", [id, b.enabled === true, Math.max(0, Math.min(30, Math.round(Number(b.autoPublishDays) || 0))), b.showStock === true, b.showInvoices === true]);
    await audit(req, "update", "portal_access", id, null, { enabled: b.enabled === true }); res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
router.post("/customers/:id/users", edit, async (req, res) => {
  try { const id = text(req.params.id, 60), email = text(req.body && req.body.email, 160).toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw bad("Enter an email address."); await query("INSERT INTO portal_users (customer_id, email, name) VALUES ($1,$2,$3) ON CONFLICT (email) DO UPDATE SET customer_id = EXCLUDED.customer_id, active = true", [id, email, text(req.body && req.body.name, 80)]); res.status(201).json({ ok: true }); } catch (e) { fail(res, e); }
});

// One job: what is published to the customer, the approvals asked for, and the conversation.
router.get("/orders/:id", view, async (req, res) => {
  try {
    const id = Number(req.params.id); const o = (await query("SELECT o.id, o.order_no, o.customer_id, c.name AS customer, COALESCE(a.enabled,false) AS on FROM orders o LEFT JOIN customers c ON c.id = o.customer_id LEFT JOIN portal_access a ON a.customer_id = o.customer_id WHERE o.id = $1", [id]))[0]; if (!o) throw missing("Job");
    const pub = (await query("SELECT * FROM portal_publish WHERE order_id = $1", [id]))[0] || null;
    const f = (await query("SELECT days_late, predicted FROM job_facts WHERE order_id = $1", [id]))[0] || null;
    res.json({ orderId: id, customer: o.customer, customerId: o.customer_id, portalOn: o.on, published: pub ? { status: pub.status, expectedDate: pub.expected_date, reason: pub.reason, hidden: pub.hidden, publishedAt: pub.published_at, publishedBy: pub.published_by } : null,
      internal: f ? { daysLate: f.days_late, predicted: f.predicted ? String(f.predicted.toISOString ? f.predicted.toISOString().slice(0, 10) : f.predicted).slice(0, 10) : null } : null,
      approvals: (await query("SELECT * FROM portal_approvals WHERE order_id = $1 ORDER BY id DESC", [id])).map((a) => ({ id: Number(a.id), kind: a.kind, neededBy: a.needed_by, effect: a.effect, status: a.status, comment: a.comment, decidedAt: a.decided_at })),
      messages: (await query("SELECT * FROM portal_messages WHERE order_id = $1 ORDER BY id", [id])).map((m) => ({ id: Number(m.id), direction: m.direction, body: m.body, by: m.by_user, at: m.at })), reasons: PORTAL_REASONS });
  } catch (e) { fail(res, e); }
});
router.put("/orders/:id/publish", edit, async (req, res) => {
  try {
    const id = Number(req.params.id), b = req.body || {}; if (!(await query("SELECT 1 FROM orders WHERE id = $1", [id])).length) throw missing("Job");
    const status = ["on_track", "at_risk", "late"].includes(text(b.status, 10)) ? text(b.status, 10) : "on_track"; const reason = text(b.reason, 60);
    if (status !== "on_track" && !PORTAL_REASONS.includes(reason)) throw bad("Pick the reason to show the customer: " + PORTAL_REASONS.join(", ") + ".");
    const exp = text(b.expectedDate, 10); if (exp && !/^\d{4}-\d{2}-\d{2}$/.test(exp)) throw bad("The expected date must be a date.");
    await query("INSERT INTO portal_publish (order_id, status, expected_date, reason, hidden, published_by) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (order_id) DO UPDATE SET status = EXCLUDED.status, expected_date = EXCLUDED.expected_date, reason = EXCLUDED.reason, hidden = EXCLUDED.hidden, published_at = now(), published_by = EXCLUDED.published_by", [id, status, exp, status === "on_track" ? "" : reason, b.hidden === true, by(req)]);
    await query("UPDATE calls SET status = 'done', done_at = now(), done_by = $2, resolution = 'Published to the customer', ack_at = COALESCE(ack_at, now()) WHERE rule_key = $1 AND status <> 'done'", ["portal_update_due:" + id, by(req)]).catch(() => undefined);
    await audit(req, "publish", "portal", id, null, { status }); res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
router.post("/orders/:id/approvals", edit, async (req, res) => {
  try {
    const id = Number(req.params.id), b = req.body || {}; const o = (await query("SELECT customer_id FROM orders WHERE id = $1", [id]))[0]; if (!o || !o.customer_id) throw missing("Job");
    const kind = text(b.kind, 30); if (!["sample", "lab dip", "size set", "artwork", "trims"].includes(kind)) throw bad("Choose what the customer must approve.");
    const r = await query("INSERT INTO portal_approvals (order_id, customer_id, kind, step_key, needed_by, effect, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id", [id, o.customer_id, kind, text(b.stepKey, 40), text(b.neededBy, 10), text(b.effect, 200) || "The delivery date moves by a day for each day this is late.", by(req)]);
    res.status(201).json({ id: Number(r[0].id) });
  } catch (e) { fail(res, e); }
});
router.post("/orders/:id/reply", edit, async (req, res) => {
  try { const id = Number(req.params.id), o = (await query("SELECT customer_id FROM orders WHERE id = $1", [id]))[0]; if (!o) throw missing("Job"); const body = text(req.body && req.body.body, 1000); if (!body) throw bad("Write the reply."); await query("INSERT INTO portal_messages (order_id, customer_id, direction, body, by_user) VALUES ($1,$2,'out',$3,$4)", [id, o.customer_id, body, by(req)]); await query("UPDATE calls SET status = 'done', done_at = now(), done_by = $2, resolution = 'Replied in the portal', ack_at = COALESCE(ack_at, now()) WHERE type = 'customer_question' AND order_id = $1 AND status <> 'done'", [id, by(req)]); res.status(201).json({ ok: true }); } catch (e) { fail(res, e); }
});

// ---- share links: the link is shown once; only its hash is kept
router.post("/share-links", edit, async (req, res) => {
  try {
    const b = req.body || {}; const set = (await query("SELECT value FROM app_settings WHERE key = 'portal.shareLinks'"))[0]; if (!set || set.value !== "on") throw bad("Share links are switched off in Settings, Business rules.");
    const cust = text(b.customerId, 60); if (!(await query("SELECT 1 FROM portal_access WHERE customer_id = $1 AND enabled", [cust])).length) throw bad("Switch the portal on for this customer first.");
    const orderId = b.orderId ? Number(b.orderId) : null; if (orderId && !(await query("SELECT 1 FROM orders WHERE id = $1 AND customer_id = $2", [orderId, cust])).length) throw bad("That job is not this customer's.");
    const days = Math.max(1, Math.min(60, Math.round(Number(b.days) || 7))); const token = randomBytes(24).toString("base64url");
    await query("INSERT INTO portal_share_links (token_hash, customer_id, order_id, expires_at, created_by) VALUES ($1,$2,$3, now() + ($4 || ' days')::interval, $5)", [hash(token), cust, orderId, String(days), by(req)]);
    res.status(201).json({ token, path: "/api/portal/shared/" + token + "/orders", expiresInDays: days, shownOnce: true });
  } catch (e) { fail(res, e); }
});
router.get("/share-links", view, async (_req, res) => { try { res.json((await query("SELECT token_hash, customer_id, order_id, expires_at, revoked, created_by, created_at FROM portal_share_links ORDER BY created_at DESC LIMIT 100")).map((l) => ({ handle: String(l.token_hash).slice(0, 12), customerId: l.customer_id, orderId: l.order_id, expiresAt: l.expires_at, revoked: l.revoked, expired: new Date(l.expires_at).getTime() < Date.now(), by: l.created_by, createdAt: l.created_at }))); } catch (e) { fail(res, e); } });
router.post("/share-links/:handle/revoke", edit, async (req, res) => { try { const r = await query("UPDATE portal_share_links SET revoked = true WHERE token_hash LIKE $1 RETURNING 1", [text(req.params.handle, 40).replace(/[^a-f0-9]/g, "") + "%"]); if (!r.length) throw missing("Link"); res.json({ ok: true }); } catch (e) { fail(res, e); } });
router.get("/audit", view, async (req, res) => { try { res.json((await query("SELECT * FROM portal_audit WHERE ($1 = '' OR customer_id = $1) ORDER BY id DESC LIMIT 200", [text(req.query.customerId, 60)])).map((a) => ({ at: a.at, customerId: a.customer_id, who: a.who, action: a.action, orderId: a.order_id, detail: a.detail }))); } catch (e) { fail(res, e); } });

export default router;
