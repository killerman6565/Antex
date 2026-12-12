import { Router, type IRouter } from "express";
import { query } from "../lib/pg";
import { requirePerm, requireAdmin } from "../lib/authorization";
import { audit } from "../lib/audit";
import { text, fail, bad, missing, saToday } from "../purchasing/util";
import { raiseCall, closeCallsByRef } from "./lib";
import { ROLE_LABELS } from "../lib/permissionMap";

// Calls: the one spine for "something happened here that someone else must act on". Mounted at /api/calls.
//   raise     one tap from the screen where the problem is seen (a line tablet, a store, a job page), or raised by a rule from data (calls/rules.ts)
//   receive   the inbox for a role, the count in the top bar, the Today tiles, the strip on the TV board
//   measure   minutes to acknowledge and to resolve, by type and by department
//   escalate  a call not acknowledged within its limit shows to the next role (computed when it is read, so it needs no timer)
//   chain     closing a call writes the right record: a breakdown closes the call, a quality hold opens a non-conformance, short of trims shows on the job
const router: IRouter = Router();
const view = requirePerm("calls.view");
const raise = requirePerm("calls.raise");
const work = requirePerm("calls.work");
const by = (req: any) => text(req.body && req.body.by, 80) || "Demo user";
const roleName = (r: string) => (ROLE_LABELS as Record<string, string>)[r] || r;

type Row = any;
async function typeMap(): Promise<Record<string, Row>> { const m: Record<string, Row> = {}; for (const t of await query("SELECT * FROM call_types")) m[t.key] = t; return m; }
async function lineNames(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  try { const ref = (await query("SELECT data FROM ref_data WHERE key = 'lines'"))[0]; for (const l of (ref && Array.isArray(ref.data) ? ref.data : [])) if (l && l.id) out[String(l.id)] = String(l.name || l.id); } catch { /* none */ }
  return out;
}
const out = (c: Row, t: Record<string, Row>, ln: Record<string, string>) => {
  const ty = t[c.type] || { label: c.type, ack_minutes: 15, resolve_minutes: 120, escalate_role: "management" };
  const raisedAt = new Date(c.raised_at).getTime();
  const ageMin = Math.round(((c.done_at ? new Date(c.done_at).getTime() : Date.now()) - raisedAt) / 60000);
  const openUnacked = c.status === "raised";
  const escalated = c.status !== "done" && ((openUnacked && ageMin > ty.ack_minutes) || ageMin > ty.resolve_minutes);
  return {
    id: Number(c.id), callNo: c.call_no, type: c.type, typeLabel: ty.label, status: c.status, raisedAt: c.raised_at, raisedBy: c.raised_by, forRole: c.for_role, forRoleLabel: roleName(c.for_role), forPerson: c.for_person,
    lineId: c.line_id, lineName: ln[c.line_id] || c.line_id, stationId: c.station_id, machineId: c.machine_id, orderId: c.order_id === null ? null : Number(c.order_id), orderNo: c.order_no || "", docType: c.doc_type, docId: c.doc_id,
    note: c.note, link: c.link, source: c.source, ackAt: c.ack_at, ackBy: c.ack_by, doneAt: c.done_at, doneBy: c.done_by, resolution: c.resolution,
    ageMinutes: ageMin, minutesToAck: c.ack_at ? Math.round((new Date(c.ack_at).getTime() - raisedAt) / 60000) : null, minutesToResolve: c.done_at ? Math.round((new Date(c.done_at).getTime() - raisedAt) / 60000) : null,
    ackLimit: ty.ack_minutes, resolveLimit: ty.resolve_minutes, escalated, escalatedTo: escalated ? ty.escalate_role : "", escalatedToLabel: escalated ? roleName(ty.escalate_role) : "",
  };
};

router.get("/types", view, async (_req, res) => { try { res.json((await query("SELECT * FROM call_types ORDER BY position, key")).map((t) => ({ key: t.key, label: t.label, forRole: t.for_role, ackMinutes: t.ack_minutes, resolveMinutes: t.resolve_minutes, escalateRole: t.escalate_role, source: t.source, chain: t.chain, active: t.active }))); } catch (e) { fail(res, e); } });
router.put("/types/:key", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {}; const k = text(req.params.key, 40);
    const cur = (await query("SELECT * FROM call_types WHERE key = $1", [k]))[0]; if (!cur) throw missing("Call type");
    const n = (v: unknown, d: number) => { const x = Math.round(Number(v)); return Number.isFinite(x) && x >= 1 && x <= 100000 ? x : d; };
    await query("UPDATE call_types SET label = $2, for_role = $3, ack_minutes = $4, resolve_minutes = $5, escalate_role = $6, active = $7 WHERE key = $1",
      [k, text(b.label, 80) || cur.label, text(b.forRole, 30) || cur.for_role, n(b.ackMinutes, cur.ack_minutes), n(b.resolveMinutes, cur.resolve_minutes), text(b.escalateRole, 30) || cur.escalate_role, b.active === undefined ? cur.active : b.active === true]);
    await audit(req, "update", "call_type", k, null, b); res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

const SQL = "SELECT c.*, o.order_no FROM calls c LEFT JOIN orders o ON o.id = c.order_id";
// The inbox. role: the calls for that role (and the ones escalated to it); status open (default) or all; line, type, orderId filters.
router.get("/", view, async (req, res) => {
  try {
    const role = text(req.query.role, 30), status = text(req.query.status, 10) || "open", line = text(req.query.lineId, 40), type = text(req.query.type, 40), order = Number(req.query.orderId) || null;
    const limit = Math.min(300, Math.max(1, Number(req.query.limit) || 100));
    const [t, ln] = await Promise.all([typeMap(), lineNames()]);
    const rows = await query(SQL + " WHERE ($1 = 'all' OR c.status <> 'done') AND ($2 = '' OR c.line_id = $2) AND ($3 = '' OR c.type = $3) AND ($4::int IS NULL OR c.order_id = $4) ORDER BY (c.status = 'done'), c.raised_at DESC LIMIT $5", [status, line, type, order, limit]);
    let list = rows.map((c) => out(c, t, ln));
    if (role) list = list.filter((c) => c.forRole === role || c.escalatedTo === role);
    res.json({ calls: list, open: list.filter((c) => c.status !== "done").length, escalated: list.filter((c) => c.escalated).length });
  } catch (e) { fail(res, e); }
});
// Counts for the top bar and the Today tiles: open calls per role (including those escalated to it) and the lines with an open call, for the TV strip.
router.get("/count", view, async (_req, res) => {
  try {
    const [t, ln] = await Promise.all([typeMap(), lineNames()]);
    const rows = (await query(SQL + " WHERE c.status <> 'done'")).map((c) => out(c, t, ln));
    const byRole: Record<string, { open: number; escalated: number }> = {};
    for (const c of rows) { const mine = byRole[c.forRole] || (byRole[c.forRole] = { open: 0, escalated: 0 }); mine.open++; if (c.escalated) { mine.escalated++; const up = byRole[c.escalatedTo] || (byRole[c.escalatedTo] = { open: 0, escalated: 0 }); up.open++; } }
    const lines = Array.from(new Set(rows.filter((c) => c.lineId).map((c) => c.lineId)));
    res.json({ open: rows.length, escalated: rows.filter((c) => c.escalated).length, byRole, lines: lines.map((id) => ({ id, name: ln[id] || id, calls: rows.filter((c) => c.lineId === id).map((c) => ({ id: c.id, type: c.typeLabel, ageMinutes: c.ageMinutes, status: c.status })) })) });
  } catch (e) { fail(res, e); }
});

router.post("/", raise, async (req, res) => {
  try {
    const b = req.body || {};
    const ty = (await query("SELECT * FROM call_types WHERE key = $1 AND active", [text(b.type, 40)]))[0];
    if (!ty) throw bad("Choose what the call is about.");
    const orderId = b.orderId ? Number(b.orderId) : null;
    if (b.orderId && !(await query("SELECT 1 FROM orders WHERE id = $1", [orderId])).length) throw bad("That job does not exist.");
    if (ty.key === "short_trims" && !orderId && !text(b.note, 400)) throw bad("Say which job or which trim is short.");
    const id = await raiseCall({ type: ty.key, lineId: text(b.lineId, 40), stationId: text(b.stationId, 40), machineId: text(b.machineId, 60), orderId, note: text(b.note, 400), link: text(b.link, 200), by: by(req), forPerson: text(b.forPerson, 80), docType: text(b.docType, 30), docId: text(b.docId, 60) });
    if (!id) throw new Error("The call could not be saved.");
    // Chain: a quality hold opens a non-conformance straight away (the quality system's own register); a shortage shows on the job (planning board marker, the job thread, the buyer's Today)
    if (ty.chain === "non_conformance") {
      try {
        const { raiseNc } = await import("../om/qms");
        const o = orderId ? (await query("SELECT order_no, client FROM orders WHERE id = $1", [orderId]))[0] : null;
        const ncId = await raiseNc({ sourceRef: "call:" + id, source: "call", stage: "Line", problem: (text(b.note, 400) || "Quality hold raised from the floor"), orderNo: o ? o.order_no : "", client: o ? o.client : "", by: by(req) });
        if (ncId) await query("UPDATE calls SET chain_ref = $2 WHERE id = $1", [id, "nc:" + ncId]);
      } catch { /* the call stands even when the register cannot be written */ }
    }
    await audit(req, "create", "call", id, null, { type: ty.key });
    const [t, ln] = await Promise.all([typeMap(), lineNames()]);
    res.status(201).json(out((await query(SQL + " WHERE c.id = $1", [id]))[0], t, ln));
  } catch (e) { fail(res, e); }
});
router.post("/:id/ack", work, async (req, res) => {
  try {
    const r = await query("UPDATE calls SET status = 'acknowledged', ack_at = now(), ack_by = $2 WHERE id = $1 AND status = 'raised' RETURNING id", [Number(req.params.id), by(req)]);
    if (!r.length && !(await query("SELECT 1 FROM calls WHERE id = $1", [Number(req.params.id)])).length) throw missing("Call");
    const [t, ln] = await Promise.all([typeMap(), lineNames()]);
    res.json(out((await query(SQL + " WHERE c.id = $1", [Number(req.params.id)]))[0], t, ln));
  } catch (e) { fail(res, e); }
});
router.post("/:id/done", work, async (req, res) => {
  try {
    const id = Number(req.params.id); const c = (await query("SELECT * FROM calls WHERE id = $1", [id]))[0]; if (!c) throw missing("Call");
    const resolution = text(req.body && req.body.resolution, 400);
    if (!resolution) throw bad("Say what was done.");
    await query("UPDATE calls SET status = 'done', done_at = now(), done_by = $2, resolution = $3, ack_at = COALESCE(ack_at, now()), ack_by = CASE WHEN ack_by = '' THEN $2 ELSE ack_by END WHERE id = $1 AND status <> 'done'", [id, by(req), resolution]);
    const [t, ln] = await Promise.all([typeMap(), lineNames()]);
    res.json(out((await query(SQL + " WHERE c.id = $1", [id]))[0], t, ln));
  } catch (e) { fail(res, e); }
});

// Response times: minutes to acknowledge and to resolve by type and by department (the role the call was for), over the last N days.
router.get("/report", view, async (req, res) => {
  try {
    const days = Math.min(365, Math.max(1, Number(req.query.days) || 30));
    const rows = await query(
      "SELECT type, for_role, count(*)::int AS n, count(*) FILTER (WHERE status = 'done')::int AS done, " +
      "round(avg(EXTRACT(EPOCH FROM (ack_at - raised_at)) / 60) FILTER (WHERE ack_at IS NOT NULL))::int AS ack_avg, " +
      "round(percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (ack_at - raised_at)) / 60) FILTER (WHERE ack_at IS NOT NULL))::int AS ack_median, " +
      "round(avg(EXTRACT(EPOCH FROM (done_at - raised_at)) / 60) FILTER (WHERE done_at IS NOT NULL))::int AS resolve_avg, " +
      "round(percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (done_at - raised_at)) / 60) FILTER (WHERE done_at IS NOT NULL))::int AS resolve_median " +
      "FROM calls WHERE raised_at >= now() - ($1::int || ' days')::interval GROUP BY type, for_role ORDER BY n DESC", [days]);
    const t = await typeMap();
    const byType = rows.map((r) => ({ type: r.type, label: (t[r.type] || { label: r.type }).label, forRole: r.for_role, forRoleLabel: roleName(r.for_role), calls: r.n, closed: r.done, ackAvg: r.ack_avg, ackMedian: r.ack_median, resolveAvg: r.resolve_avg, resolveMedian: r.resolve_median, ackLimit: (t[r.type] || {}).ack_minutes, resolveLimit: (t[r.type] || {}).resolve_minutes }));
    const dept = new Map<string, { role: string; calls: number; closed: number; ack: number[]; res: number[] }>();
    for (const r of byType) { const d = dept.get(r.forRole) || { role: r.forRole, calls: 0, closed: 0, ack: [] as number[], res: [] as number[] }; d.calls += r.calls; d.closed += r.closed; if (r.ackAvg !== null) d.ack.push(r.ackAvg); if (r.resolveAvg !== null) d.res.push(r.resolveAvg); dept.set(r.forRole, d); }
    const avg = (a: number[]) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null);
    res.json({ days, byType, byDepartment: Array.from(dept.values()).map((d) => ({ role: d.role, label: roleName(d.role), calls: d.calls, closed: d.closed, ackAvg: avg(d.ack), resolveAvg: avg(d.res) })) });
  } catch (e) { fail(res, e); }
});

// The one actions list: everything that someone has to do, from every place that can ask for it, with its owner and due date and a link to the screen that fixes it.
router.get("/actions", view, async (req, res) => {
  try {
    const today = saToday(); const owner = text(req.query.owner, 80).toLowerCase(), role = text(req.query.role, 30);
    const items: any[] = [];
    const [t, ln] = await Promise.all([typeMap(), lineNames()]);
    for (const c of (await query(SQL + " WHERE c.status <> 'done'")).map((x) => out(x, t, ln))) items.push({ source: "call", id: "call:" + c.id, title: c.typeLabel + (c.orderNo ? " (" + c.orderNo + ")" : "") + (c.lineName ? " on " + c.lineName : ""), detail: c.note, owner: c.forPerson || c.forRoleLabel, ownerRole: c.forRole, due: "", overdue: c.escalated, link: "/calls", orderNo: c.orderNo, raised: c.raisedAt });
    try { for (const a of await query("SELECT * FROM actions WHERE kind = 'action' AND status = 'open'")) items.push({ source: "meeting", id: "action:" + a.id, title: a.title, detail: a.detail, owner: a.owner, ownerRole: "", due: a.due || "", overdue: !!a.due && a.due < today, link: "/robot/huddle", orderNo: "", raised: a.created }); } catch { /* robot tables not made yet */ }
    try { for (const q of await query("SELECT id, order_no, problem, owner, due, status, created_at FROM quality_actions WHERE status NOT IN ('closed','Closed','done') LIMIT 300")) items.push({ source: "quality", id: "nc:" + q.id, title: "Quality: " + String(q.problem).slice(0, 120), detail: "", owner: q.owner || "", ownerRole: "quality", due: q.due || "", overdue: !!q.due && q.due < today, link: "/om/quality-action", orderNo: q.order_no || "", raised: q.created_at }); } catch { /* none */ }
    try { for (const a of await query("SELECT id, title, owner, status FROM a3_reports WHERE status NOT IN ('closed','done','Closed') LIMIT 100")) items.push({ source: "a3", id: "a3:" + a.id, title: "A3: " + a.title, detail: "", owner: a.owner || "", ownerRole: "", due: "", overdue: false, link: "/robot/a3", orderNo: "", raised: "" }); } catch { /* none */ }
    try { for (const i of await query("SELECT id, kind, title, owner, due, level FROM improvements WHERE status NOT IN ('done','dropped','adopted') AND kind <> 'idea' LIMIT 300")) items.push({ source: i.kind === "a3" ? "a3" : "register", id: "imp:" + i.id, title: (i.kind === "a3" ? "A3: " : "") + i.title, detail: "", owner: i.owner || "", ownerRole: "", due: i.due || "", overdue: !!i.due && i.due < today, link: "/daily/improve", orderNo: "", raised: "", level: i.level }); } catch { /* none */ }
    let list = items;
    if (owner) list = list.filter((x) => String(x.owner).toLowerCase().includes(owner));
    if (role) list = list.filter((x) => x.ownerRole === role);
    list.sort((a, b) => Number(b.overdue) - Number(a.overdue) || String(a.due || "9").localeCompare(String(b.due || "9")));
    res.json({ today, total: list.length, overdue: list.filter((x) => x.overdue).length, items: list.slice(0, 300) });
  } catch (e) { fail(res, e); }
});

router.post("/rules/run", requireAdmin, async (_req, res) => { try { const { runCallRulesLocked } = await import("./rules"); const out = await runCallRulesLocked(); if (!out) { res.status(409).json({ message: "The rules are already being checked. Try again in a minute." }); return; } res.json(out); } catch (e) { fail(res, e); } });
export { raiseCall, closeCallsByRef };
export default router;
