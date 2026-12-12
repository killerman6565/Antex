import { Router, type IRouter } from "express";
import { query } from "../lib/pg";
import { requirePerm, requireAdmin } from "../lib/authorization";
import { audit } from "../lib/audit";
import { text, num, fail, bad, missing, saToday } from "../purchasing/util";
import { ROLE_LABELS } from "../lib/permissionMap";
import { registerBoards } from "./boards";

// Daily management and improvement. Mounted at /api/improve.
//   the register   one list of every action, A3, project and idea, with owner, due date, measure and saving; an A3 can be started from the data (a Pareto bar, a repeat breakdown, a late reason)
//   ideas          anyone submits; a supervisor answers within a set time; response time is the measure, not volume
//   standard work  a daily, weekly and monthly checklist per role with a tick history
//   floor walks    three observations and an action, feeding the register
//   boards         the line, the department and the site, built from yesterday's data, exceptions first
//   waste          waiting, defects, stock made ahead, inventory days and lead-time waiting, each in rand
const router: IRouter = Router();
const view = requirePerm("mgmt.view");
const anyone = requirePerm("calls.raise"); // everyone, including a tablet at a station, may submit an idea or a walk
const by = (req: any) => text(req.body && req.body.by, 80) || "Demo user";
const roleName = (r: string) => (ROLE_LABELS as Record<string, string>)[r] || r;
const IDEA_HOURS = 48; // an idea should have an answer within this many hours

const out = (x: any) => ({ id: Number(x.id), kind: x.kind, title: x.title, detail: x.detail, owner: x.owner, due: x.due, status: x.status, level: x.level, lineId: x.line_id, source: x.source, sourceRef: x.source_ref, a3Id: x.a3_id,
  metric: x.metric, metricScope: x.metric_scope, metricScopeId: x.metric_scope_id, baseline: x.baseline === null ? null : Number(x.baseline), target: x.target === null ? null : Number(x.target), savingRand: x.saving_rand === null ? null : Number(x.saving_rand),
  submittedBy: x.submitted_by, createdAt: x.created_at, respondedAt: x.responded_at, respondedBy: x.responded_by, closedAt: x.closed_at,
  overdue: !!x.due && x.due < saToday() && !["done", "dropped", "adopted"].includes(x.status), waitingHours: x.kind === "idea" && !x.responded_at ? Math.round((Date.now() - new Date(x.created_at).getTime()) / 3600000) : null });

// ---------------------------------------------------------------- the register
router.get("/register", view, async (req, res) => {
  try {
    const status = text(req.query.status, 10) || "open", kind = text(req.query.kind, 10), line = text(req.query.lineId, 40), level = Number(req.query.level) || null;
    const rows = await query("SELECT * FROM improvements WHERE ($1 = 'all' OR status NOT IN ('done','dropped','adopted')) AND ($2 = '' OR kind = $2) AND ($3 = '' OR line_id = $3) AND ($4::int IS NULL OR level >= $4) ORDER BY (status IN ('done','dropped','adopted')), due = '', due, id DESC LIMIT 300", [status, kind, line, level]);
    const list = [];
    // The latest value of every metric the rows track, in one query instead of one per row.
    const wanted = rows.filter((r: any) => r.metric);
    const latest = new Map<string, any>();
    if (wanted.length) {
      const ks = await query("SELECT DISTINCT ON (metric, scope, scope_id) metric, scope, scope_id, value FROM kpi_daily WHERE (metric, scope, scope_id) IN (SELECT m, s, i FROM unnest($1::text[], $2::text[], $3::text[]) AS t(m, s, i)) ORDER BY metric, scope, scope_id, day DESC", [wanted.map((r: any) => r.metric), wanted.map((r: any) => r.metric_scope), wanted.map((r: any) => r.metric_scope_id)]);
      for (const k of ks) latest.set(k.metric + "|" + k.scope + "|" + k.scope_id, k);
    }
    for (const r of rows) {
      const o: any = out(r);
      if (r.metric) { const k = latest.get(r.metric + "|" + r.metric_scope + "|" + r.metric_scope_id); o.current = k && k.value !== null ? Number(k.value) : null; o.moved = o.current !== null && o.baseline !== null ? Math.round((o.current - o.baseline) * 10) / 10 : null; }
      list.push(o);
    }
    res.json({ total: list.length, overdue: list.filter((x: any) => x.overdue).length, savingRand: list.reduce((a: number, x: any) => a + (x.savingRand || 0), 0), items: list });
  } catch (e) { fail(res, e); }
});
router.post("/register", anyone, async (req, res) => {
  try {
    const b = req.body || {}; const title = text(b.title, 200); if (!title) throw bad("Give it a title.");
    const kind = ["action", "a3", "project", "idea"].includes(text(b.kind, 10)) ? text(b.kind, 10) : "action";
    const r = await query("INSERT INTO improvements (kind, title, detail, owner, due, status, level, line_id, source, source_ref, metric, metric_scope, metric_scope_id, baseline, target, saving_rand, submitted_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id",
      [kind, title, text(b.detail, 800), text(b.owner, 80), /^\d{4}-\d{2}-\d{2}$/.test(text(b.due, 10)) ? text(b.due, 10) : "", kind === "idea" ? "new" : "open", Math.min(3, Math.max(1, Number(b.level) || 1)), text(b.lineId, 40), text(b.source, 20) || "manual", text(b.sourceRef, 80), text(b.metric, 80), text(b.metricScope, 20) || "factory", text(b.metricScopeId, 60), num(b.baseline), num(b.target), num(b.savingRand), by(req)]);
    await audit(req, "create", "improvement", r[0].id); res.status(201).json({ id: Number(r[0].id) });
  } catch (e) { fail(res, e); }
});
router.put("/register/:id", requirePerm("calls.work"), async (req, res) => {
  try {
    const id = Number(req.params.id), b = req.body || {}; const cur = (await query("SELECT * FROM improvements WHERE id = $1", [id]))[0]; if (!cur) throw missing("Item");
    const status = text(b.status, 10) || cur.status; const closing = ["done", "dropped", "adopted"].includes(status) && !cur.closed_at;
    if (status === "done" && cur.kind !== "idea" && cur.metric && !text(b.note, 300) && b.confirmed !== true) { /* a finished A3 should say what happened: asked for in the screen, not enforced here */ }
    await query("UPDATE improvements SET title = $2, detail = $3, owner = $4, due = $5, status = $6, level = $7, baseline = COALESCE($8, baseline), target = COALESCE($9, target), saving_rand = COALESCE($10, saving_rand), closed_at = CASE WHEN $11 THEN now() ELSE closed_at END, responded_at = CASE WHEN $12 AND responded_at IS NULL THEN now() ELSE responded_at END, responded_by = CASE WHEN $12 AND responded_at IS NULL THEN $13 ELSE responded_by END WHERE id = $1",
      [id, text(b.title, 200) || cur.title, b.detail === undefined ? cur.detail : text(b.detail, 800), b.owner === undefined ? cur.owner : text(b.owner, 80), b.due === undefined ? cur.due : text(b.due, 10), status, Math.min(3, Math.max(1, Number(b.level) || cur.level)), num(b.baseline), num(b.target), num(b.savingRand), closing, cur.kind === "idea" && status !== "new", by(req)]);
    await audit(req, "update", "improvement", id, null, { status }); res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
// Start an A3 from the data: a button on a Pareto bar, a repeat breakdown, a late reason or a defect. The A3 opens with the numbers in it and the register keeps the measure, so it later shows whether the number moved.
router.post("/from-data", requirePerm("calls.work"), async (req, res) => {
  try {
    const b = req.body || {}; const title = text(b.title, 200); if (!title) throw bad("Say what the problem is.");
    const source = text(b.source, 20) || "pareto"; const ref = text(b.sourceRef, 80);
    const ex = ref ? (await query("SELECT id, a3_id FROM improvements WHERE source = $1 AND source_ref = $2 AND status NOT IN ('done','dropped')", [source, ref]))[0] : null;
    if (ex) { res.json({ id: Number(ex.id), a3Id: ex.a3_id, existing: true }); return; }
    await query("CREATE TABLE IF NOT EXISTS a3_reports (id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', owner TEXT NOT NULL DEFAULT '', data JSONB NOT NULL, created TEXT NOT NULL DEFAULT '', updated TEXT NOT NULL DEFAULT '')");
    const a3Id = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); const today = saToday();
    const base = num(b.baseline);
    const data = { title, owner: text(b.owner, 80), coach: "", team: "", stakeholders: "", startDate: today, problem: text(b.problem, 600) || title, current: text(b.current, 600), goal: text(b.goal, 300), analysis: "", countermeasures: "", plan: [], kpiName: text(b.metricLabel, 80) || text(b.metric, 80), kpiUnit: text(b.unit, 20), kpiBaseline: base === null ? "" : String(base), kpiTarget: text(b.target, 20), readings: base === null ? [] : [{ id: "r0", date: today, value: String(base), note: "Where we started (from the data)" }], followUp: "" };
    await query("INSERT INTO a3_reports (id, title, status, owner, data, created, updated) VALUES ($1,$2,'open',$3,$4,$5,$5)", [a3Id, title, data.owner, JSON.stringify(data), today]);
    const r = await query("INSERT INTO improvements (kind, title, detail, owner, due, status, source, source_ref, a3_id, metric, metric_scope, metric_scope_id, baseline, target, submitted_by) VALUES ('a3',$1,$2,$3,$4,'open',$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id",
      [title, text(b.current, 600), data.owner, /^\d{4}-\d{2}-\d{2}$/.test(text(b.due, 10)) ? text(b.due, 10) : "", source, ref, a3Id, text(b.metric, 80), text(b.metricScope, 20) || "factory", text(b.metricScopeId, 60), base, num(b.target), by(req)]);
    await audit(req, "create", "improvement", r[0].id, null, { source, ref }); res.status(201).json({ id: Number(r[0].id), a3Id });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- ideas
router.post("/ideas", anyone, async (req, res) => {
  try {
    const b = req.body || {}; const title = text(b.title, 200); if (!title) throw bad("Say what your idea is.");
    const r = await query("INSERT INTO improvements (kind, title, detail, status, line_id, source, submitted_by) VALUES ('idea',$1,$2,'new',$3,'idea',$4) RETURNING id", [title, text(b.detail, 800), text(b.lineId, 40), by(req)]);
    res.status(201).json({ id: Number(r[0].id), answerWithinHours: IDEA_HOURS });
  } catch (e) { fail(res, e); }
});
router.get("/ideas/summary", view, async (_req, res) => {
  try {
    const r = (await query("SELECT count(*)::int AS n, count(*) FILTER (WHERE responded_at IS NOT NULL)::int AS answered, round(percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (responded_at - created_at))/3600) FILTER (WHERE responded_at IS NOT NULL))::int AS median_h, count(*) FILTER (WHERE responded_at IS NULL AND created_at < now() - ($1::int || ' hours')::interval)::int AS late FROM improvements WHERE kind = 'idea' AND created_at >= now() - interval '90 days'", [IDEA_HOURS]))[0];
    res.json({ ideas: r.n, answered: r.answered, medianResponseHours: r.median_h, waitingTooLong: r.late, limitHours: IDEA_HOURS });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- standard work for leaders
const monday = (d: string) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x.toISOString().slice(0, 10); };
const periodOf = (freq: string, day: string) => (freq === "daily" ? day : freq === "weekly" ? monday(day) : day.slice(0, 7));
router.get("/standard", view, async (req, res) => {
  try {
    const role = text(req.query.role, 30) || "supervisor", day = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date)) ? String(req.query.date) : saToday();
    const items = await query("SELECT * FROM leader_standard WHERE role = $1 AND active ORDER BY CASE frequency WHEN 'daily' THEN 0 WHEN 'weekly' THEN 1 ELSE 2 END, position, id", [role]);
    const done = await query("SELECT standard_id, period, by_user FROM leader_checks WHERE standard_id = ANY($1::bigint[]) AND period = ANY($2::text[])", [items.map((i) => i.id), [day, monday(day), day.slice(0, 7)]]);
    const key = (id: any, p: string) => id + "|" + p;
    const doneSet = new Map(done.map((d: any) => [key(d.standard_id, d.period), d.by_user]));
    const list = items.map((i) => { const p = periodOf(i.frequency, day); return { id: Number(i.id), frequency: i.frequency, text: i.text, period: p, done: doneSet.has(key(i.id, p)), by: doneSet.get(key(i.id, p)) || "" }; });
    const hist = await query("SELECT s.frequency, count(DISTINCT c.period)::int AS periods_done FROM leader_checks c JOIN leader_standard s ON s.id = c.standard_id WHERE s.role = $1 AND c.at >= now() - interval '28 days' GROUP BY 1", [role]);
    res.json({ role, roleLabel: roleName(role), day, items: list, complete: { daily: list.filter((x) => x.frequency === "daily").every((x) => x.done), weekly: list.filter((x) => x.frequency === "weekly").every((x) => x.done), monthly: list.filter((x) => x.frequency === "monthly").every((x) => x.done) }, history: hist });
  } catch (e) { fail(res, e); }
});
router.get("/standard/history", view, async (req, res) => {
  try {
    const role = text(req.query.role, 30) || "supervisor"; const days = Math.min(90, Math.max(7, Number(req.query.days) || 28));
    const rows = await query("SELECT c.period, s.text, s.frequency, c.by_user FROM leader_checks c JOIN leader_standard s ON s.id = c.standard_id WHERE s.role = $1 AND c.at >= now() - ($2::int || ' days')::interval ORDER BY c.period DESC, s.position LIMIT 400", [role, days]);
    const daily = (await query("SELECT count(*)::int AS n FROM leader_standard WHERE role = $1 AND active AND frequency = 'daily'", [role]))[0].n;
    const perDay = new Map<string, number>(); for (const r of rows) if (r.frequency === "daily") perDay.set(r.period, (perDay.get(r.period) || 0) + 1);
    res.json({ role, days, rows, dailyItems: daily, adherence: daily > 0 ? Math.round(([...perDay.values()].reduce((a, n) => a + n, 0) / (daily * Math.max(1, Math.min(days, 20)))) * 100) : null });
  } catch (e) { fail(res, e); }
});
router.post("/standard/:id/tick", requirePerm("calls.work"), async (req, res) => {
  try {
    const id = Number(req.params.id); const s = (await query("SELECT * FROM leader_standard WHERE id = $1", [id]))[0]; if (!s) throw missing("Checklist item");
    const day = /^\d{4}-\d{2}-\d{2}$/.test(text(req.body && req.body.date, 10)) ? text(req.body.date, 10) : saToday(); const p = periodOf(s.frequency, day);
    if (req.body && req.body.undo === true) await query("DELETE FROM leader_checks WHERE standard_id = $1 AND period = $2", [id, p]);
    else await query("INSERT INTO leader_checks (standard_id, period, by_user) VALUES ($1,$2,$3) ON CONFLICT (standard_id, period) DO NOTHING", [id, p, by(req)]);
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
router.post("/standard", requireAdmin, async (req, res) => {
  try { const b = req.body || {}; if (!text(b.text, 200)) throw bad("Say what the leader does."); const r = await query("INSERT INTO leader_standard (role, frequency, text, position) VALUES ($1,$2,$3,COALESCE((SELECT max(position)+1 FROM leader_standard WHERE role = $1),0)) RETURNING id", [text(b.role, 30) || "supervisor", ["daily", "weekly", "monthly"].includes(text(b.frequency, 10)) ? text(b.frequency, 10) : "daily", text(b.text, 200)]); res.status(201).json({ id: Number(r[0].id) }); } catch (e) { fail(res, e); }
});
router.put("/standard/:id", requireAdmin, async (req, res) => { try { const b = req.body || {}; await query("UPDATE leader_standard SET text = COALESCE(NULLIF($2,''), text), active = COALESCE($3, active) WHERE id = $1", [Number(req.params.id), text(b.text, 200), b.active === undefined ? null : b.active === true]); res.json({ ok: true }); } catch (e) { fail(res, e); } });

// ---------------------------------------------------------------- floor walks
router.get("/walks", view, async (_req, res) => { try { res.json((await query("SELECT * FROM floor_walks ORDER BY id DESC LIMIT 100")).map((w) => ({ id: Number(w.id), day: w.day, by: w.by_user, area: w.area, lineId: w.line_id, observations: [w.obs1, w.obs2, w.obs3].filter(Boolean), action: w.action_text, photoPath: w.photo_path, improvementId: w.improvement_id === null ? null : Number(w.improvement_id) }))); } catch (e) { fail(res, e); } });
router.post("/walks", requirePerm("calls.work"), async (req, res) => {
  try {
    const b = req.body || {}; const obs = [text(b.obs1, 300), text(b.obs2, 300), text(b.obs3, 300)]; if (!obs[0]) throw bad("Write at least one thing you saw.");
    let impId: number | null = null; const action = text(b.action, 200);
    if (action) { const r = await query("INSERT INTO improvements (kind, title, detail, owner, due, status, line_id, source, submitted_by) VALUES ('action',$1,$2,$3,$4,'open',$5,'floor_walk',$6) RETURNING id", [action, obs[0], text(b.owner, 80), /^\d{4}-\d{2}-\d{2}$/.test(text(b.due, 10)) ? text(b.due, 10) : "", text(b.lineId, 40), by(req)]); impId = Number(r[0].id); }
    const w = await query("INSERT INTO floor_walks (day, by_user, area, line_id, obs1, obs2, obs3, action_text, photo_path, improvement_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id", [saToday(), by(req), text(b.area, 80), text(b.lineId, 40), obs[0], obs[1], obs[2], action, text(b.photoPath, 300), impId]);
    res.status(201).json({ id: Number(w[0].id), improvementId: impId });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- escalate a huddle action to the next level
router.post("/escalate", requirePerm("calls.work"), async (req, res) => {
  try {
    const b = req.body || {}; const key = text(b.key, 60); if (!key) throw bad("Which action?");
    if (key.startsWith("imp:")) { const id = Number(key.slice(4)); const c = (await query("SELECT level FROM improvements WHERE id = $1", [id]))[0]; if (!c) throw missing("Item"); await query("UPDATE improvements SET level = LEAST(3, level + 1) WHERE id = $1", [id]); res.json({ level: Math.min(3, c.level + 1) }); return; }
    const cur = (await query("SELECT level FROM action_levels WHERE action_key = $1", [key]))[0]; const next = Math.min(3, (cur ? cur.level : 1) + 1);
    await query("INSERT INTO action_levels (action_key, level, escalated_by) VALUES ($1,$2,$3) ON CONFLICT (action_key) DO UPDATE SET level = EXCLUDED.level, escalated_by = EXCLUDED.escalated_by, at = now()", [key, next, by(req)]);
    res.json({ level: next });
  } catch (e) { fail(res, e); }
});

registerBoards(router);
export { roleName };
export default router;
