import { Router, type IRouter } from "express";
import { timingSafeEqual } from "node:crypto";
import { query } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { text, fail, bad, missing, int, actor, event } from "./util";
import { parseOrderText } from "./orders";

// The order inbox: one list for every order request, wherever it came from. A clerk pastes an email in, or a forwarding rule on the shared
// mailboxes posts it to /ingest with the key in AX_INBOX_KEY (off until that is set). Nothing becomes an order until a person confirms the draft.
// shortcut: no mailbox reading here (that needs Antex's mail system and consent); a forwarding rule or Power Automate flow can post to /ingest. Upgrade when Antex picks the mailbox route.
const router: IRouter = Router();
const view = requirePerm("ax.view");
const edit = requirePerm("ax.edit");

// Duplicate check: another request, or an order, with the same customer and PO number.
async function withDuplicates(rows: any[]) {
  for (const r of rows) {
    const p = r.parsed; r.duplicates = [];
    if (!p || !p.po || !p.customer) continue;
    for (const o of await query("SELECT id, no FROM ax_orders WHERE customer = $1 AND lower(po) = lower($2) AND status <> 'cancelled' LIMIT 3", [p.customer, p.po])) r.duplicates.push({ kind: "order", id: o.id, no: o.no });
    for (const i of await query("SELECT id FROM ax_inbox WHERE id <> $1 AND status <> 'dismissed' AND parsed->>'po' ILIKE $2 AND parsed->>'customer' = $3 LIMIT 3", [r.id, p.po, p.customer])) r.duplicates.push({ kind: "inbox", id: i.id, no: "request " + i.id });
  }
  return rows;
}
async function draftOf(raw: string) { try { return await parseOrderText(raw); } catch { return null; } }

const OUT = "id, received_at AS \"receivedAt\", mailbox, from_addr AS \"from\", subject, source, status, order_id AS \"orderId\", order_no AS \"orderNo\", parsed, note, handled_by AS \"handledBy\", handled_at AS \"handledAt\"";

router.get("/", view, async (req, res) => {
  try {
    const st = text(req.query.status, 20) || "new"; const where = st === "all" ? "" : "WHERE status = $1";
    const rows = await query("SELECT " + OUT + " FROM ax_inbox " + where + " ORDER BY received_at DESC LIMIT 300", st === "all" ? [] : [st]);
    const c = (await query("SELECT count(*) FILTER (WHERE status = 'new')::int AS new, count(*) FILTER (WHERE status = 'new' AND received_at < now() - interval '1 day')::int AS old FROM ax_inbox"))[0];
    res.json({ rows: await withDuplicates(rows), counts: c });
  } catch (e) { fail(res, e); }
});

router.get("/:id", view, async (req, res) => {
  try {
    const r = (await query("SELECT " + OUT + ", body FROM ax_inbox WHERE id = $1", [int(req.params.id)]))[0]; if (!r) throw missing("Inbox item");
    res.json((await withDuplicates([r]))[0]);
  } catch (e) { fail(res, e); }
});

// A clerk adds a request by hand.
router.post("/", edit, async (req, res) => {
  try {
    const b = req.body || {}; const body = String(b.body || "").slice(0, 20000); if (!body.trim()) throw bad("Paste the order text first.");
    const parsed = await draftOf(body);
    const r = (await query("INSERT INTO ax_inbox (mailbox, from_addr, subject, body, source, parsed, created_by) VALUES ($1,$2,$3,$4,'pasted',$5,$6) RETURNING id", [text(b.mailbox, 120), text(b.from, 200), text(b.subject, 200), body, parsed ? JSON.stringify(parsed) : null, actor(req)]))[0];
    await event("inbox_added", actor(req), "Order request added to the inbox");
    res.status(201).json({ id: r.id, parsed });
  } catch (e) { fail(res, e); }
});

// A forwarding rule posts here. Off unless AX_INBOX_KEY is set; the key is compared in constant time and never logged.
export const ingest = async (req: any, res: any) => {
  try {
    const key = process.env.AX_INBOX_KEY || ""; const given = String(req.get("x-inbox-key") || "");
    if (!key) { res.status(404).json({ error: "Not switched on." }); return; }
    const a = Buffer.from(key), g = Buffer.from(given);
    if (a.length !== g.length || !timingSafeEqual(a, g)) { res.status(401).json({ error: "Wrong key." }); return; }
    const b = req.body || {}; const body = String(b.body || "").slice(0, 20000); if (!body.trim()) throw bad("Body is empty.");
    const parsed = await draftOf(body);
    const r = (await query("INSERT INTO ax_inbox (mailbox, from_addr, subject, body, source, parsed, created_by) VALUES ($1,$2,$3,$4,'forwarded',$5,'mailbox rule') RETURNING id", [text(b.mailbox, 120), text(b.from, 200), text(b.subject, 200), body, parsed ? JSON.stringify(parsed) : null]))[0];
    res.status(201).json({ id: r.id });
  } catch (e) { fail(res, e); }
};
router.post("/ingest", ingest);

// The order form calls this once the order is saved from an inbox item.
router.post("/:id/converted", edit, async (req, res) => {
  try {
    const o = (await query("SELECT id, no FROM ax_orders WHERE id = $1", [int((req.body || {}).orderId)]))[0]; if (!o) throw missing("Order");
    const r = await query("UPDATE ax_inbox SET status = 'converted', order_id = $2, order_no = $3, handled_by = $4, handled_at = now() WHERE id = $1 AND status = 'new' RETURNING id", [int(req.params.id), o.id, o.no, actor(req)]);
    if (!r.length) throw bad("That request was already handled.");
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

router.post("/:id/dismiss", edit, async (req, res) => {
  try {
    const r = await query("UPDATE ax_inbox SET status = 'dismissed', note = $2, handled_by = $3, handled_at = now() WHERE id = $1 AND status = 'new' RETURNING id", [int(req.params.id), text((req.body || {}).note, 300), actor(req)]);
    if (!r.length) throw bad("That request was already handled.");
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

export default router;
