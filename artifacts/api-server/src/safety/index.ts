import { Router, type IRouter } from "express";
import { query } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { audit } from "../lib/audit";
import { nextDocNo } from "../lib/docNumbers";
import { raiseCall } from "../calls/lib";
import { text, fail, bad, missing, saToday, isDay } from "../purchasing/util";

// Safety. Mounted at /api/safety. Anyone on the floor can report an incident or a near miss (a tablet is enough); a supervisor or manager investigates.
//   incidents   report, investigate (root cause, action, owner, due), close. An action goes onto the one improvement register.
//   needle log  needles and blades issued and returned, with a broken needle that is not found raising a near miss and a call.
//   summary     days since the last incident, the year so far, by area
const router: IRouter = Router();
const view = requirePerm("mgmt.view");
const anyone = requirePerm("calls.raise");
const work = requirePerm("calls.work");
const by = (req: any) => text(req.body && req.body.by, 80) || "Demo user";
const KINDS = ["incident", "near_miss"], SEV = ["none", "first_aid", "medical", "lost_time"], STATUS = ["reported", "investigating", "actioned", "closed"];
const out = (x: any) => ({ id: Number(x.id), number: x.incident_no, kind: x.kind, severity: x.severity, occurredOn: x.occurred_on, occurredAt: x.occurred_at, lineId: x.line_id, area: x.area, description: x.description, people: x.people, injury: x.injury, lostDays: x.lost_days, status: x.status, rootCause: x.root_cause, action: x.action, owner: x.owner, due: x.due, improvementId: x.improvement_id === null ? null : Number(x.improvement_id), source: x.source, reportedBy: x.reported_by, createdAt: x.created_at, closedAt: x.closed_at, overdue: !!x.due && x.due < saToday() && x.status !== "closed" });

async function make(b: any, who: string, source = "person") {
  const kind = KINDS.includes(text(b.kind, 12)) ? text(b.kind, 12) : "near_miss";
  const severity = kind === "near_miss" ? "none" : SEV.includes(text(b.severity, 12)) ? text(b.severity, 12) : "first_aid";
  const description = text(b.description, 600); if (!description) throw bad("Say what happened.");
  const day = isDay(b.occurredOn) ? String(b.occurredOn) : saToday(); if (day > saToday()) throw bad("The date cannot be in the future.");
  const no = await nextDocNo("INC");
  const r = await query("INSERT INTO incidents (incident_no, kind, severity, occurred_on, occurred_at, line_id, area, description, people, injury, lost_days, source, reported_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *",
    [no, kind, severity, day, text(b.occurredAt, 5), text(b.lineId, 60), text(b.area, 80), description, text(b.people, 200), text(b.injury, 200), Math.max(0, Math.round(Number(b.lostDays) || 0)), source, who]);
  const inc = r[0];
  if (kind === "incident" && (severity === "medical" || severity === "lost_time")) await raiseCall({ type: "safety_report", lineId: inc.line_id, note: no + ": " + description.slice(0, 200), link: "/daily/safety", by: who }).catch(() => undefined);
  return inc;
}
export async function reportFromNeedleLog(day: string, lineId: string, who: string, note: string) { return make({ kind: "near_miss", occurredOn: day, lineId, area: "Sewing", description: "A broken needle or blade was not accounted for. " + note }, who, "needle_log"); }

router.post("/incidents", anyone, async (req, res) => { try { const inc = await make(req.body || {}, by(req)); await audit(req, "create", "incidents", String(inc.id)); res.status(201).json(out(inc)); } catch (e) { fail(res, e); } });
router.get("/incidents", view, async (req, res) => {
  try {
    const st = text(req.query.status, 12), kind = text(req.query.kind, 12);
    const rows = await query("SELECT * FROM incidents WHERE ($1 = '' OR status = $1) AND ($2 = '' OR kind = $2) ORDER BY occurred_on DESC, id DESC LIMIT 300", [st, kind]);
    res.json(rows.map(out));
  } catch (e) { fail(res, e); }
});
router.put("/incidents/:id", work, async (req, res) => {
  try {
    const id = Number(req.params.id), b = req.body || {}; const cur = (await query("SELECT * FROM incidents WHERE id = $1", [id]))[0]; if (!cur) throw missing("Incident");
    const status = b.status === undefined ? cur.status : text(b.status, 14); if (!STATUS.includes(status)) throw bad("The status must be one of: " + STATUS.join(", ") + ".");
    const rootCause = b.rootCause === undefined ? cur.root_cause : text(b.rootCause, 400), action = b.action === undefined ? cur.action : text(b.action, 400), owner = b.owner === undefined ? cur.owner : text(b.owner, 80), due = b.due === undefined ? cur.due : text(b.due, 10);
    if (due && !isDay(due)) throw bad("The due date must be a date.");
    if (status === "closed" && (!rootCause || !action)) throw bad("Closing needs the root cause and the action taken.");
    let impId = cur.improvement_id;
    if (action && owner && impId === null) { const imp = await query("INSERT INTO improvements (kind, title, detail, owner, due, status, level, line_id, source, source_ref, submitted_by) VALUES ('action',$1,$2,$3,$4,'open',1,$5,'incident',$6,$7) RETURNING id", ["Safety: " + action.slice(0, 120), "From " + cur.incident_no + ": " + cur.description.slice(0, 200), owner, due, cur.line_id, cur.incident_no, by(req)]); impId = imp[0].id; }
    else if (impId !== null && (b.owner !== undefined || b.due !== undefined)) await query("UPDATE improvements SET owner = $2, due = $3 WHERE id = $1", [impId, owner, due]);
    if (status === "closed" && impId !== null) await query("UPDATE improvements SET status = 'done', closed_at = COALESCE(closed_at, now()) WHERE id = $1 AND status NOT IN ('done','dropped')", [impId]).catch(() => undefined);
    const r = await query("UPDATE incidents SET status = $2, root_cause = $3, action = $4, owner = $5, due = $6, improvement_id = $7, severity = COALESCE($8, severity), lost_days = COALESCE($9, lost_days), closed_at = CASE WHEN $2 = 'closed' THEN COALESCE(closed_at, now()) ELSE NULL END WHERE id = $1 RETURNING *",
      [id, status, rootCause, action, owner, due, impId, b.severity !== undefined && SEV.includes(text(b.severity, 12)) ? text(b.severity, 12) : null, b.lostDays !== undefined ? Math.max(0, Math.round(Number(b.lostDays) || 0)) : null]);
    await audit(req, "update", "incidents", String(id)); res.json(out(r[0]));
  } catch (e) { fail(res, e); }
});

router.get("/summary", view, async (_req, res) => {
  try {
    const today = saToday(); const year = today.slice(0, 4);
    const last = (await query("SELECT max(occurred_on) AS d FROM incidents WHERE kind = 'incident' AND severity <> 'none'"))[0].d; const lastLost = (await query("SELECT max(occurred_on) AS d FROM incidents WHERE severity = 'lost_time'"))[0].d;
    const days = (d: string | null) => (d ? Math.max(0, Math.round((new Date(today).getTime() - new Date(d).getTime()) / 864e5)) : null);
    const ytd = await query("SELECT kind, severity, count(*)::int AS n, COALESCE(sum(lost_days),0)::int AS lost FROM incidents WHERE occurred_on >= $1 GROUP BY 1,2", [year + "-01-01"]);
    const areas = await query("SELECT COALESCE(NULLIF(area,''),'Not said') AS area, count(*)::int AS n FROM incidents WHERE occurred_on >= $1 GROUP BY 1 ORDER BY 2 DESC LIMIT 8", [year + "-01-01"]);
    const open = Number((await query("SELECT count(*)::int AS n FROM incidents WHERE status <> 'closed' AND (kind = 'incident' OR status <> 'reported')"))[0].n); const overdue = Number((await query("SELECT count(*)::int AS n FROM incidents WHERE status <> 'closed' AND due <> '' AND due < $1", [today]))[0].n);
    const nm = ytd.filter((r: any) => r.kind === "near_miss").reduce((a: number, r: any) => a + r.n, 0), inc = ytd.filter((r: any) => r.kind === "incident").reduce((a: number, r: any) => a + r.n, 0);
    res.json({ daysSinceLastIncident: days(last), daysSinceLastLostTime: days(lastLost), lastIncidentOn: last, yearIncidents: inc, yearNearMisses: nm, yearLostDays: ytd.reduce((a: number, r: any) => a + r.lost, 0), nearMissPerIncident: inc > 0 ? Math.round((nm / inc) * 10) / 10 : null, openInvestigations: open, overdueActions: overdue, byArea: areas });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- needle and blade control
router.post("/needles", anyone, async (req, res) => {
  try {
    const b = req.body || {}; const item = ["needle", "blade", "other"].includes(text(b.item, 8)) ? text(b.item, 8) : "needle"; const action = text(b.action, 16);
    if (!["issued", "returned_whole", "broken_found", "broken_missing"].includes(action)) throw bad("Choose what happened.");
    const day = isDay(b.day) ? String(b.day) : saToday(); const qty = Math.max(1, Math.min(500, Math.round(Number(b.qty) || 1)));
    const r = await query("INSERT INTO needle_log (day, line_id, operator_name, item, action, qty, note, by_user) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *", [day, text(b.lineId, 60), text(b.operatorName, 80), item, action, qty, text(b.note, 200), by(req)]);
    let incident: any = null;
    if (action === "broken_missing") { incident = await reportFromNeedleLog(day, text(b.lineId, 60), by(req), (text(b.operatorName, 80) ? text(b.operatorName, 80) + ". " : "") + text(b.note, 200)); await query("UPDATE needle_log SET incident_id = $2 WHERE id = $1", [r[0].id, incident.id]); }
    res.status(201).json({ id: Number(r[0].id), incident: incident ? incident.incident_no : null });
  } catch (e) { fail(res, e); }
});
router.get("/needles", view, async (req, res) => {
  try {
    const days = Math.max(1, Math.min(180, Math.round(Number(req.query.days) || 30))); const from = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
    const rows = await query("SELECT * FROM needle_log WHERE day >= $1 ORDER BY day DESC, id DESC LIMIT 400", [from]);
    const sum = (a: string) => rows.filter((r: any) => r.action === a).reduce((t: number, r: any) => t + r.qty, 0);
    const issued = sum("issued"), whole = sum("returned_whole"), found = sum("broken_found"), missing2 = sum("broken_missing");
    res.json({ days, issued, returnedWhole: whole, brokenFound: found, brokenMissing: missing2, notBack: Math.max(0, issued - whole - found - missing2), rows: rows.map((r: any) => ({ id: Number(r.id), day: r.day, lineId: r.line_id, operator: r.operator_name, item: r.item, action: r.action, qty: r.qty, note: r.note, by: r.by_user, incidentId: r.incident_id === null ? null : Number(r.incident_id) })) });
  } catch (e) { fail(res, e); }
});

export default router;
