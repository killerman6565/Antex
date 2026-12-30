import { Router, type IRouter } from "express";
import { query } from "../lib/pg";
import { requirePerm } from "./perm";
import { text, fail, bad, missing, int, actor, event, settings, settingNum, when } from "./util";

// Calls for help (andon): an operator presses Call on the tablet and chooses who is needed. The call shows on the bell in the app and on the floor screen.
// A call nobody answers gets more urgent: after the first limit it goes red and to the next person up, after the second limit to the one above. The level is worked out from the
// time the call has waited (nothing runs in the background), so it is always right when read. Mounted at /api/ax/calls.
const router: IRouter = Router();
const view = requirePerm("ax.view"), floor = requirePerm("ax.floor");

export const CALL_KINDS: Record<string, { label: string; chain: string[] }> = {
  supervisor: { label: "Supervisor", chain: ["Supervisor", "Department head", "Manager"] },
  maintenance: { label: "Maintenance", chain: ["Maintenance", "Supervisor", "Manager"] },
  stores: { label: "Stores", chain: ["Stores", "Supervisor", "Manager"] },
  quality: { label: "Quality", chain: ["Quality", "Supervisor", "Manager"] },
  yarn: { label: "Yarn out", chain: ["Stores", "Supervisor", "Manager"] },
};
const mins = (a: unknown, b: unknown = new Date()) => Math.max(0, (new Date(b as string).getTime() - new Date(a as string).getTime()) / 60000);

/** Adds the waiting time, the level (1 to 3) and who the call is with now. Only an unanswered call escalates. */
function shape(r: any, m1: number, m2: number) {
  const waiting = r.ack_at ? mins(r.raised_at, r.ack_at) : mins(r.raised_at);
  const level = r.ack_at ? 1 : waiting >= m2 ? 3 : waiting >= m1 ? 2 : 1;
  const k = CALL_KINDS[r.kind] || { label: r.kind, chain: [r.kind] };
  return { id: r.id, kind: r.kind, label: k.label, machine: r.machine, dept: r.dept, note: r.note, raisedBy: r.raised_by, raisedAt: r.raised_at, ackBy: r.ack_by, ackAt: r.ack_at, closedBy: r.closed_by, closedAt: r.closed_at, closeNote: r.close_note,
    waitingMin: Math.round(waiting * 10) / 10, level, with: r.ack_at ? r.ack_by : k.chain[level - 1], escalated: !r.ack_at && level > 1, state: r.closed_at ? "closed" : r.ack_at ? "answered" : "waiting" };
}
async function limits() { const st = await settings(); const m1 = settingNum(st, "callEscalateMin1", 5), m2 = Math.max(m1, settingNum(st, "callEscalateMin2", 15)); return { m1, m2 }; }

/** One open call of a kind for a machine: the same call again (a second press, or the tablet sending it twice) is the first one. */
export async function raiseCall(kind: string, machine: string, dept: string, who: string, note: string, at: Date) {
  const dup = (await query("SELECT id FROM ax_calls WHERE kind = $1 AND machine = $2 AND closed_at IS NULL LIMIT 1", [kind, machine]))[0];
  if (dup) return { id: dup.id as number, duplicate: true };
  const r = (await query("INSERT INTO ax_calls (kind, machine, dept, note, raised_by, raised_at) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [kind, machine, dept, note, who, at]))[0];
  await event("call", who, CALL_KINDS[kind].label + " called" + (machine ? " to " + machine : ""), {});
  return { id: r.id as number, duplicate: false };
}

router.get("/types", view, (_req, res) => res.json(Object.entries(CALL_KINDS).map(([key, v]) => ({ key, label: v.label }))));

// What is open now (waiting or answered but not closed): the bell and the floor screen read this.
router.get("/open", view, async (_req, res) => {
  try { const { m1, m2 } = await limits(); const rows = (await query("SELECT * FROM ax_calls WHERE closed_at IS NULL ORDER BY raised_at")).map((r: any) => shape(r, m1, m2)); res.json({ count: rows.length, waiting: rows.filter((r: any) => r.state === "waiting").length, red: rows.filter((r: any) => r.state === "waiting" && r.level > 1).length, calls: rows, limits: { m1, m2 } }); } catch (e) { fail(res, e); }
});
router.get("/", view, async (req, res) => {
  try {
    const { m1, m2 } = await limits(); const from = req.query.from ? new Date(String(req.query.from)) : new Date(Date.now() - 7 * 86400000); if (isNaN(from.getTime())) throw bad("From is not a valid date.");
    res.json((await query("SELECT * FROM ax_calls WHERE raised_at >= $1 AND ($2::text = '' OR kind = $2) ORDER BY raised_at DESC LIMIT $3", [from, text(req.query.kind, 12), Math.min(500, int(req.query.limit, 100))])).map((r: any) => shape(r, m1, m2)));
  } catch (e) { fail(res, e); }
});

router.post("/", floor, async (req, res) => {
  try {
    const b = req.body || {}; const kind = text(b.kind, 12); if (!CALL_KINDS[kind]) throw bad("Choose who you need: supervisor, maintenance, stores, quality or yarn out.");
    const code = text(b.machine, 40); let dept = text(b.dept, 30);
    if (code) { const m = (await query("SELECT dept FROM ax_machines WHERE code = $1", [code]))[0]; if (!m) throw missing("Machine"); dept = m.dept; }
    const who = text(b.operator, 80) || actor(req);
    const r = await raiseCall(kind, code, dept, who, text(b.note, 200), when(b));
    res.status(r.duplicate ? 200 : 201).json(r.duplicate ? r : { id: r.id });
  } catch (e) { fail(res, e); }
});
router.post("/:id/ack", floor, async (req, res) => {
  try {
    const who = text(req.body && (req.body.by || req.body.operator), 80) || actor(req); if (!who) throw bad("Say who is answering.");
    const c = (await query("SELECT * FROM ax_calls WHERE id = $1", [int(req.params.id)]))[0]; if (!c) throw missing("Call");
    if (c.closed_at) throw bad("This call is already closed.");
    if (c.ack_at) throw bad("Already answered by " + c.ack_by + ".");
    await query("UPDATE ax_calls SET ack_at = now(), ack_by = $2 WHERE id = $1 AND ack_at IS NULL", [c.id, who]);
    await event("call", who, "Answered the " + (CALL_KINDS[c.kind] || { label: c.kind }).label.toLowerCase() + " call" + (c.machine ? " from " + c.machine : ""), {});
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
router.post("/:id/close", floor, async (req, res) => {
  try {
    const who = text(req.body && (req.body.by || req.body.operator), 80) || actor(req); if (!who) throw bad("Say who is closing the call.");
    const c = (await query("SELECT * FROM ax_calls WHERE id = $1", [int(req.params.id)]))[0]; if (!c) throw missing("Call");
    if (c.closed_at) throw bad("This call is already closed.");
    await query("UPDATE ax_calls SET closed_at = now(), closed_by = $2, close_note = $3, ack_at = coalesce(ack_at, now()), ack_by = CASE WHEN ack_at IS NULL THEN $2 ELSE ack_by END WHERE id = $1", [c.id, who, text(req.body && req.body.note, 300)]);
    await event("call", who, "Closed the " + (CALL_KINDS[c.kind] || { label: c.kind }).label.toLowerCase() + " call" + (c.machine ? " from " + c.machine : ""), {});
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// Response times: how long before someone answered, how long until it was closed, and how many climbed a level.
router.get("/report", view, async (req, res) => {
  try {
    const { m1 } = await limits(); const to = req.query.to ? new Date(String(req.query.to)) : new Date(), from = req.query.from ? new Date(String(req.query.from)) : new Date(to.getTime() - 30 * 86400000);
    if (isNaN(from.getTime()) || isNaN(to.getTime()) || from >= to) throw bad("Choose a start that is before the end.");
    const rows = await query("SELECT kind, count(*)::int AS calls, count(ack_at)::int AS answered, count(closed_at)::int AS closed, count(*) FILTER (WHERE closed_at IS NULL)::int AS open, " +
      "coalesce(round(avg(extract(epoch FROM (ack_at - raised_at)) / 60)::numeric, 1), 0)::float AS \"avgAnswerMin\", coalesce(round(max(extract(epoch FROM (ack_at - raised_at)) / 60)::numeric, 1), 0)::float AS \"slowestAnswerMin\", " +
      "coalesce(round(avg(extract(epoch FROM (closed_at - raised_at)) / 60)::numeric, 1), 0)::float AS \"avgCloseMin\", " +
      "count(*) FILTER (WHERE (ack_at IS NOT NULL AND extract(epoch FROM (ack_at - raised_at)) / 60 >= $3) OR (ack_at IS NULL AND extract(epoch FROM (now() - raised_at)) / 60 >= $3))::int AS escalated " +
      "FROM ax_calls WHERE raised_at >= $1 AND raised_at < $2 GROUP BY kind ORDER BY calls DESC", [from, to, m1]);
    const byMachine = await query("SELECT machine, count(*)::int AS calls FROM ax_calls WHERE raised_at >= $1 AND raised_at < $2 AND machine <> '' GROUP BY machine ORDER BY calls DESC LIMIT 10", [from, to]);
    res.json({ from, to, escalateAfterMin: m1, total: rows.reduce((a: number, r: any) => a + r.calls, 0), byKind: rows.map((r: any) => ({ ...r, label: (CALL_KINDS[r.kind] || { label: r.kind }).label })), byMachine });
  } catch (e) { fail(res, e); }
});

export default router;
