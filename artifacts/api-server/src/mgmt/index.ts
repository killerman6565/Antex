import { Router, type IRouter } from "express";
import { query } from "../lib/pg";
import { requirePerm, requireAdmin } from "../lib/authorization";
import { audit } from "../lib/audit";
import { text, fail, bad } from "../purchasing/util";
import { healthCheck, clearHealthCache } from "./health";
import { dashboardFor, DASH_KEYS, clearDashCache } from "./dash";
import { today, TODAY_ROLES } from "./today";
import { jobsAtRiskData } from "../om/prediction";

// Management: the health check, its thresholds, the Today page by role, and the weekly review pack. Mounted at /api/mgmt.
const router: IRouter = Router();
const view = requirePerm("mgmt.view");

// When the stored daily facts were last worked out, and a button to work them out now.
router.get("/facts", view, async (_req, res) => {
  try {
    const jf = await query("SELECT COUNT(*)::int AS n, MAX(computed_at) AS at FROM job_facts");
    const kd = await query("SELECT COUNT(*)::int AS n, MAX(day) AS day FROM kpi_daily");
    const bd = await query("SELECT COUNT(*)::int AS n, MAX(day) AS day FROM bundle_day");
    const sn = await query("SELECT key, computed_at, ms FROM snapshots ORDER BY key");
    res.json({ jobFacts: { rows: jf[0].n, computedAt: jf[0].at }, kpiDaily: { rows: kd[0].n, lastDay: kd[0].day }, bundleDay: { rows: bd[0].n, lastDay: bd[0].day }, snapshots: sn });
  } catch (e) { fail(res, e); }
});
// The stored figures themselves: one row per open job (job_facts), and a measure over time (kpi_daily).
router.get("/facts/jobs", view, async (req, res) => {
  try {
    const rows = await query("SELECT f.*, o.order_no, o.client FROM job_facts f JOIN orders o ON o.id = f.order_id WHERE ($1::bool IS NOT TRUE OR f.open) ORDER BY f.days_late DESC NULLS LAST, f.order_id LIMIT 1000", [req.query.open === "1"]);
    res.json({ rows: rows.map((r) => ({ orderId: r.order_id, orderNo: r.order_no, customer: r.client, open: r.open, computedAt: r.computed_at, units: { ordered: r.units_ordered, cut: r.units_cut, online: r.units_online, offline: r.units_offline, packed: r.units_packed, shipped: r.units_shipped, rejected: r.units_rejected },
      predicted: r.predicted ? String(r.predicted.toISOString ? r.predicted.toISOString().slice(0, 10) : r.predicted).slice(0, 10) : null, daysLate: r.days_late, cause: r.cause, method: r.method, confidence: r.confidence, stage: r.stage, stageSince: r.stage_since })) });
  } catch (e) { fail(res, e); }
});
router.get("/kpi", view, async (req, res) => {
  try {
    const metric = text(req.query.metric, 80), scope = text(req.query.scope, 20) || "factory", scopeId = text(req.query.scopeId, 60);
    if (!metric) throw bad("A metric is required.");
    const days = Math.min(400, Math.max(1, Number(req.query.days) || 90));
    const rows = await query("SELECT day, value FROM kpi_daily WHERE metric = $1 AND scope = $2 AND scope_id = $3 AND day >= to_char(CURRENT_DATE - $4::int, 'YYYY-MM-DD') ORDER BY day", [metric, scope, scopeId, days]);
    res.json({ metric, scope, scopeId, points: rows.map((r) => ({ day: r.day, value: r.value === null ? null : Number(r.value) })) });
  } catch (e) { fail(res, e); }
});
router.post("/facts/refresh", requireAdmin, async (req, res) => {
  try { const { refreshDailyFacts } = await import("../lib/dailyFacts"); const r = await refreshDailyFacts(); await audit(req, "refresh", "daily_facts", "", r); res.json(r); } catch (e) { fail(res, e); }
});
// Documents left in a processing status (RECEIVING, ISSUING, CLOSING, sending, approving) by a server that stopped mid-request, and a way to put one back.
// Look at what the document already did before resetting it: rolls it made or metres it took are not undone here.
router.get("/stuck-documents", requireAdmin, async (_req, res) => {
  try { const { findStuckDocuments } = await import("../lib/stuckDocuments"); res.json({ documents: await findStuckDocuments() }); } catch (e) { fail(res, e); }
});
router.post("/stuck-documents/reset", requireAdmin, async (req, res) => {
  try {
    const { resetStuckDocument } = await import("../lib/stuckDocuments");
    const b = (req.body || {}) as { table?: unknown; id?: unknown };
    const done = await resetStuckDocument(String(b.table || ""), String(b.id || ""));
    if (!done) { res.status(404).json({ message: "That document is not stuck any more, or it is not one that can be reset." }); return; }
    await audit(req, "reset", "stuck_document", done.table + ":" + done.id, done);
    res.json({ ok: true, document: done });
  } catch (e) { fail(res, e); }
});
router.get("/dash", view, (_req, res) => { res.json({ keys: DASH_KEYS }); });
router.get("/dash/:key", view, async (req, res) => { try { const d = await dashboardFor(String(req.params.key)); if (!d) { res.status(404).json({ message: "There is no dashboard called " + req.params.key + "." }); return; } res.json(d); } catch (e) { fail(res, e); } });
router.get("/health", view, async (_req, res) => { try { res.json(await healthCheck()); } catch (e) { fail(res, e); } });

router.get("/thresholds", view, async (_req, res) => {
  try { res.json((await query("SELECT area, metric, amber, red, direction FROM health_thresholds ORDER BY area, metric")).map((t) => ({ area: t.area, metric: t.metric, amber: Number(t.amber), red: Number(t.red), direction: t.direction }))); } catch (e) { fail(res, e); }
});
router.put("/thresholds", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    const area = text(b.area, 40), metric = text(b.metric, 60), amber = Number(b.amber), red = Number(b.red), direction = text(b.direction, 4);
    if (!area || !metric) throw bad("Name the area and the metric.");
    if (!["up", "down"].includes(direction)) throw bad("The direction must be up (higher is worse) or down (lower is worse).");
    if (!Number.isFinite(amber) || !Number.isFinite(red)) throw bad("Amber and red must be numbers.");
    if (direction === "down" && red > amber) throw bad("For a lower-is-worse measure red must be at or below amber.");
    if (direction === "up" && red < amber) throw bad("For a higher-is-worse measure red must be at or above amber.");
    const before = (await query("SELECT amber, red, direction FROM health_thresholds WHERE area = $1 AND metric = $2", [area, metric]))[0];
    const upd = await query("UPDATE health_thresholds SET amber = $3, red = $4, direction = $5 WHERE area = $1 AND metric = $2 RETURNING area", [area, metric, amber, red, direction]);
    if (!upd.length) await query("INSERT INTO health_thresholds (area, metric, amber, red, direction) VALUES ($1,$2,$3,$4,$5)", [area, metric, amber, red, direction]);
    clearHealthCache(); clearDashCache();
    await audit(req, "update", "health_threshold", area + "." + metric, before || null, { amber, red, direction });
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

router.get("/today", async (req, res) => {
  try {
    const role = text(req.query.role, 20) || "planner";
    const t = await today(role);
    if (!t) throw bad("Unknown role. The roles are " + TODAY_ROLES.join(", ") + ".");
    res.json({ ...t, roles: TODAY_ROLES });
  } catch (e) { fail(res, e); }
});

// The Monday pack: the health cards, the jobs predicted late, and the actions register with overdue actions on top.
router.get("/weekly-pack", view, async (_req, res) => {
  try {
    const [health, risk] = [await healthCheck(), await jobsAtRiskData(3)];
    const day = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);
    const acts = (await query("SELECT id, kind, title, detail, owner, due, status, created FROM actions WHERE kind = 'action' ORDER BY (status = 'open') DESC, (due <> '' AND due < $1) DESC, due, created DESC", [day])).map((a) => ({ id: a.id, title: a.title, detail: a.detail, owner: a.owner, due: a.due, status: a.status, overdue: a.status === "open" && !!a.due && a.due < day }));
    res.json({ asOf: day, health, risk: { late: risk.late, atRisk: risk.atRisk, rows: risk.rows.slice(0, 15) }, actions: acts, overdueActions: acts.filter((a) => a.overdue).length });
  } catch (e) { fail(res, e); }
});

export default router;
