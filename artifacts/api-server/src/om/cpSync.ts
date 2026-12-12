import type { IRouter, Request, Response } from "express";
import { query, withTx } from "../lib/pg";
import { requireAdmin } from "../lib/authorization";
import { audit } from "../lib/audit";
import { idList } from "./idList";
import { ROLE_LABELS } from "../lib/permissionMap";
import { targetDates, projectedDates, daysBetween, type SchedStep, type Calendars } from "@workspace/production-calc";

// The critical path at Sync's level: who owns each step, working-day calendars, templates per category, assignments on a job, and the reports
// that read them (overdue steps by person, late reasons). The steps themselves (cp_steps) and a job's dates (critical_path_actuals_v2) stay
// where they were; see migrations/0007_critical_path.sql. Dates are yyyy-mm-dd text.

const text = (v: unknown, n = 200) => String(v === undefined || v === null ? "" : v).trim().slice(0, n);
const saToday = () => new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 10);
const isDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

// South African public holidays 2026 and 2027, and the main Chinese factory closures. These are a starting point: check them against the official
// calendars and edit them in Order Management, Critical path setup.
const ZA_HOLIDAYS: [string, string][] = [
  ["2026-01-01", "New Year's Day"], ["2026-03-21", "Human Rights Day"], ["2026-04-03", "Good Friday"], ["2026-04-06", "Family Day"], ["2026-04-27", "Freedom Day"],
  ["2026-05-01", "Workers' Day"], ["2026-06-16", "Youth Day"], ["2026-08-10", "Women's Day (observed)"], ["2026-09-24", "Heritage Day"], ["2026-12-16", "Day of Reconciliation"],
  ["2026-12-25", "Christmas Day"], ["2026-12-26", "Day of Goodwill"],
  ["2027-01-01", "New Year's Day"], ["2027-03-22", "Human Rights Day (observed)"], ["2027-03-26", "Good Friday"], ["2027-03-29", "Family Day"], ["2027-04-27", "Freedom Day"],
  ["2027-06-16", "Youth Day"], ["2027-08-09", "Women's Day"], ["2027-09-24", "Heritage Day"], ["2027-12-16", "Day of Reconciliation"], ["2027-12-27", "Christmas Day (observed)"],
];
const range = (from: string, n: number, name: string): [string, string][] => Array.from({ length: n }, (_, i) => { const d = new Date(from + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + i); return [d.toISOString().slice(0, 10), name] as [string, string]; });
const CN_HOLIDAYS: [string, string][] = [...range("2026-10-01", 7, "National Day golden week"), ...range("2027-02-05", 7, "Spring Festival")];

// New steps that Sync has and the factory did not track. They are parallel (a number of days before dispatch), so they change no existing date.
const NEW_STEPS: { key: string; stem: string; name: string; days: number; after: string }[] = [
  { key: "fabpo", stem: "Materials", name: "Fabric PO raised", days: 75, after: "s3" },
  { key: "fabrecv", stem: "Materials", name: "Fabric received", days: 40, after: "s15" },
  { key: "trimrecv", stem: "Materials", name: "Trims received", days: 35, after: "fabrecv" },
  { key: "cutissue", stem: "Production", name: "Cut sheet issued", days: 30, after: "trimrecv" },
  { key: "exam", stem: "Production", name: "Examining", days: 4, after: "s18" },
];
// owner role, manager role for each step (role names from lib/permissionMap)
const META: Record<string, [string, string]> = {
  s1: ["merchandiser", "planner"], s2: ["merchandiser", "planner"], s3: ["merchandiser", "planner"], labdip: ["designer", "merchandiser"], s4: ["designer", "merchandiser"], s5: ["designer", "merchandiser"],
  s6: ["merchandiser", "planner"], s11: ["merchandiser", "planner"], s12: ["designer", "merchandiser"], s13: ["merchandiser", "planner"], s14: ["merchandiser", "planner"], s15: ["merchandiser", "planner"],
  s16: ["cutting", "planner"], s17a: ["supervisor", "planner"], s17: ["supervisor", "planner"], s18: ["warehouse", "supervisor"], s19: ["quality", "management"], s20: ["warehouse", "planner"], s21: ["warehouse", "planner"],
  fabpo: ["buyer", "merchandiser"], fabrecv: ["stores", "buyer"], trimrecv: ["trims", "buyer"], cutissue: ["cutting", "planner"], exam: ["quality", "supervisor"],
};

async function flag(name: string): Promise<boolean> { return (await query("SELECT 1 FROM cp_settings WHERE key = $1", [name])).length > 0; }
async function setFlag(name: string): Promise<void> { await query("INSERT INTO cp_settings (key, value) VALUES ($1, '1') ON CONFLICT DO NOTHING", [name]); }

// One-off, each guarded by a flag: the calendars' holidays, the new steps, who owns each step, and a second template (repeat orders).
export async function seedCriticalPath(): Promise<void> {
  if (!process.env.DATABASE_URL) return;
  if (!(await flag("p7_calendars"))) {
    for (const [d, n] of ZA_HOLIDAYS) await query("INSERT INTO cp_calendar_holidays (calendar_id, day, name) VALUES ('za', $1, $2) ON CONFLICT DO NOTHING", [d, n]);
    for (const [d, n] of CN_HOLIDAYS) await query("INSERT INTO cp_calendar_holidays (calendar_id, day, name) VALUES ('cn', $1, $2) ON CONFLICT DO NOTHING", [d, n]);
    try {
      const cfg = (await query("SELECT data FROM robot_config WHERE key = 'main'"))[0];
      const hs: string[] = cfg && Array.isArray(cfg.data.holidays) ? cfg.data.holidays : [];
      for (const d of hs) if (isDay(d)) await query("INSERT INTO cp_calendar_holidays (calendar_id, day, name) VALUES ('za', $1, 'From the robot settings') ON CONFLICT DO NOTHING", [d]);
    } catch { /* no robot settings yet */ }
    await setFlag("p7_calendars");
  }
  if (!(await flag("p7_steps")) && (await query("SELECT 1 FROM cp_steps LIMIT 1")).length) {
    for (const s of NEW_STEPS) {
      if ((await query("SELECT 1 FROM cp_steps WHERE key = $1", [s.key])).length) continue;
      const after = (await query("SELECT position FROM cp_steps WHERE key = $1 AND active", [s.after]))[0];
      if (!after) continue; // the template was changed by hand: the step can be added in the Control Panel
      await withTx(async (q) => {
        await q("UPDATE cp_steps SET position = position + 1 WHERE position > $1", [after.position]);
        await q("INSERT INTO cp_steps (key, stem, name, lead_days, critical, days_before_dispatch, qty_dependent, can_skip, is_dispatch, position, active) VALUES ($1,$2,$3,0,FALSE,$4,FALSE,FALSE,FALSE,$5,TRUE)", [s.key, s.stem, s.name, s.days, Number(after.position) + 1]);
      });
    }
    await setFlag("p7_steps");
  }
  if (!(await flag("p7_step_meta"))) {
    for (const [k, [owner, manager]] of Object.entries(META)) await query("UPDATE cp_steps SET owner_role = $2, manager_role = $3 WHERE key = $1 AND owner_role = ''", [k, owner, manager]);
    await query("UPDATE cp_steps SET working_days = TRUE WHERE key IN ('s19', 'exam')");
    await setFlag("p7_step_meta");
  }
  if (!(await flag("p7_templates"))) {
    const t = (await query("INSERT INTO cp_templates (name, description) VALUES ('Repeat order', 'A style made before: no pattern or fit steps') ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id"))[0];
    for (const s of await query("SELECT key FROM cp_steps WHERE active AND skip_on_repeat")) await query("INSERT INTO cp_template_steps (template_id, step_key, included) VALUES ($1, $2, FALSE) ON CONFLICT DO NOTHING", [t.id, s.key]);
    await setFlag("p7_templates");
  }
  if (!(await flag("p7_backfill"))) { await backfillNewSteps(); await setFlag("p7_backfill"); }
}

// The steps added in phase 4a did not exist when jobs already under way were started. A job that has been cut had its fabric, trims and cut sheet; one
// that has finished the quality inspection had its examining. Record those as done on the date of the step that proves it, with a comment that says so,
// so they do not show as overdue. Safe to run again: it never changes a date that is already there.
export async function backfillNewSteps(): Promise<number> {
  const note = "Recorded when this step was added: the job was already past it.";
  let n = 0;
  const implied: [string, string[]][] = [["s16", ["fabpo", "fabrecv", "trimrecv", "cutissue"]], ["s19", ["exam"]]];
  for (const [proof, keys] of implied) {
    for (const a of await query("SELECT order_id, actual_date FROM critical_path_actuals_v2 WHERE step_key = $1", [proof])) {
      for (const k of keys) {
        const r = await query("INSERT INTO critical_path_actuals_v2 (order_id, step_key, actual_date) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING order_id", [a.order_id, k, a.actual_date]);
        if (r.length) {
          n++;
          await query("INSERT INTO cp_step_details (order_id, step_key, comments) VALUES ($1,$2,$3) ON CONFLICT (order_id, step_key) DO UPDATE SET comments = COALESCE(NULLIF(cp_step_details.comments, ''), EXCLUDED.comments)", [a.order_id, k, note]);
        }
      }
    }
  }
  return n;
}

export async function loadCalendars(): Promise<Calendars> {
  const out: Calendars = {};
  for (const c of await query("SELECT id, name, workdays FROM cp_calendars")) out[c.id] = { id: c.id, name: c.name, workdays: c.workdays, holidays: [] };
  for (const h of await query("SELECT calendar_id, to_char(day, 'YYYY-MM-DD') AS day FROM cp_calendar_holidays ORDER BY day")) if (out[h.calendar_id]) out[h.calendar_id].holidays.push(h.day);
  return out;
}

type StepRow = { key: string; stem: string; name: string; lead_days: number; critical: boolean; days_before_dispatch: number | null; is_dispatch: boolean; position: number; skip_on_repeat: boolean; owner_role: string; manager_role: string; calendar_id: string; working_days: boolean; depends_on_key: string; can_skip: boolean };

// The steps one job goes through, as schedule steps: the template for its category (steps left out, other lead times), a repeat order's skipped steps,
// the steps skipped on this job; critical steps chain in order (or follow the step named), parallel steps count back from dispatch.
export function jobSteps(base: StepRow[], overrides: Map<string, { included: boolean; lead: number | null }>, isRepeat: boolean, skipped: Set<string>): { rows: StepRow[]; steps: SchedStep[] } {
  const rows = base.filter((s) => {
    const o = overrides.get(s.key);
    if (o && !o.included) return false;
    if (isRepeat && s.skip_on_repeat) return false;
    return !skipped.has(s.key);
  });
  const steps: SchedStep[] = [];
  let prev: number | null = null;
  rows.forEach((s, i) => {
    const no = i + 1;
    const o = overrides.get(s.key);
    const dep = s.depends_on_key ? rows.findIndex((r) => r.key === s.depends_on_key) : -1;
    const x: SchedStep = { no, key: s.key, leadDays: o && o.lead !== null ? o.lead : s.lead_days, dependsOn: s.critical ? (dep >= 0 && dep < i ? dep + 1 : prev) : null, critical: s.critical, isDispatch: s.is_dispatch, workingDays: s.working_days, calendarId: s.calendar_id };
    if (!s.critical) x.daysBeforeDispatch = s.days_before_dispatch ?? 0;
    if (s.critical) prev = no;
    steps.push(x);
  });
  return { rows, steps };
}

const ownerOf = (reason: string) => { const m = /\(([^()]+)\)\s*$/.exec(reason); return m ? m[1] : "Other"; };
const month = (d: string) => d.slice(0, 7);

// Every open job's schedule (target, projected, overdue) for the reports.
// With orderId only that job is worked out, and it is worked out even when it has been dispatched (its page shows every step it went through); without it, open jobs only.
export async function schedules(only?: { orderId?: string; orderIds?: string[] }) {
  // Only the jobs asked for are loaded: the orders first (open jobs, or the ones named), then everything that hangs off them for those jobs only, with the independent reads running
  // at the same time. At three thousand closed jobs this is what keeps the prediction and the overdue list quick.
  const ids = only && only.orderIds ? only.orderIds.map(String) : null;
  const orders = await query(
    "SELECT o.id, o.order_no, o.client, o.style_name, o.status, o.delivery_date, o.dispatched_date, c.cp_template_id FROM orders o LEFT JOIN categories c ON c.id = o.category_id WHERE ($1::text IS NOT NULL AND o.id::text = $1) OR ($2::text[] IS NOT NULL AND o.id::text = ANY($2)) OR ($1::text IS NULL AND $2::text[] IS NULL AND COALESCE(o.dispatched_date,'') = '' AND o.status !~* 'dispatch|cancel')",
    [only && only.orderId ? only.orderId : null, ids]);
  const oids = orders.map((o) => String(o.id));
  const [cals, baseRows, tmplRows, actRows, detRows, repRows] = await Promise.all([
    loadCalendars(),
    query("SELECT * FROM cp_steps WHERE active ORDER BY position"),
    query("SELECT template_id, step_key, included, lead_days FROM cp_template_steps"),
    query("SELECT order_id, step_key, actual_date FROM critical_path_actuals_v2 WHERE order_id = ANY($1::text[])", [oids]),
    query("SELECT * FROM cp_step_details WHERE order_id = ANY($1::text[])", [oids]),
    query("SELECT order_id FROM cp_order_details WHERE is_repeat AND order_id = ANY($1::text[])", [oids]),
  ]);
  const base = baseRows as StepRow[];
  const tover = new Map<number, Map<string, { included: boolean; lead: number | null }>>();
  for (const x of tmplRows) {
    const m = tover.get(Number(x.template_id)) || new Map(); m.set(x.step_key, { included: x.included, lead: x.lead_days === null ? null : Number(x.lead_days) }); tover.set(Number(x.template_id), m);
  }
  const acts = new Map<string, Record<string, string>>();
  for (const a of actRows) { const m = acts.get(a.order_id) || {}; m[a.step_key] = a.actual_date; acts.set(a.order_id, m); }
  const det = new Map<string, any>();
  for (const d of detRows) det.set(d.order_id + "|" + d.step_key, d);
  const rep = new Set(repRows.map((r) => r.order_id));
  const skippedBy = new Map<string, Set<string>>();
  for (const d of detRows) if (d.skipped) { const m = skippedBy.get(d.order_id) || new Set<string>(); m.add(d.step_key); skippedBy.set(d.order_id, m); }
  const today = saToday();
  const out: any[] = [];
  for (const o of orders) {
    const id = String(o.id);
    if (only && only.orderId && id !== only.orderId) continue;
    if (only && only.orderIds && !only.orderIds.includes(id)) continue;
    if ((!(only && only.orderId) && (o.dispatched_date || /dispatch|cancel/i.test(String(o.status || "")))) || !isDay(o.delivery_date)) continue;
    const skipped = skippedBy.get(id) || new Set<string>();
    const { rows, steps } = jobSteps(base, tover.get(Number(o.cp_template_id || 1)) || new Map(), rep.has(id), skipped);
    const a = acts.get(id) || {};
    const targets = targetDates(steps, o.delivery_date, cals);
    const proj = projectedDates(steps, targets, a, today, cals);
    rows.forEach((s, i) => {
      const no = i + 1, d = det.get(id + "|" + s.key) || {};
      const target = d.target_date && isDay(d.target_date) ? d.target_date : targets[no];
      out.push({ orderId: id, orderNo: o.order_no, client: o.client, style: o.style_name, status: o.status, deliveryDate: o.delivery_date, isDispatch: s.is_dispatch, stepKey: s.key, stepName: s.name, stage: s.stem, critical: s.critical,
        targetDate: target, projectedDate: proj[no], actualDate: a[s.key] || null, daysOverdue: a[s.key] ? 0 : Math.max(0, daysBetween(today, target)), ownerRole: s.owner_role, managerRole: s.manager_role,
        assignedTo: d.assigned_to || "", manager: d.manager || "" });
    });
  }
  return out;
}


export function registerCpExtras(app: IRouter) {
  const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => async (req: Request, res: Response) => { try { await fn(req, res); } catch (e: any) { console.error("[cpSync]", e.message); res.status(500).json({ message: e.message }); } };

  // Everything the critical path screens need beyond the steps themselves.
  app.get("/cp-extras", wrap(async (_req, res) => {
    const cals = await loadCalendars();
    const meta: Record<string, any> = {};
    for (const s of await query("SELECT key, owner_role, manager_role, calendar_id, working_days, is_fixed, ppb_critical, depends_on_key FROM cp_steps"))
      meta[s.key] = { ownerRole: s.owner_role, managerRole: s.manager_role, calendarId: s.calendar_id, workingDays: s.working_days, isFixed: s.is_fixed, ppbCritical: s.ppb_critical, dependsOnKey: s.depends_on_key };
    const templates = await query("SELECT id, name, description, active FROM cp_templates ORDER BY id");
    const tsteps = await query("SELECT template_id, step_key, included, lead_days FROM cp_template_steps");
    const orderTemplates: Record<string, number> = {};
    for (const o of await query("SELECT o.id, c.cp_template_id FROM orders o JOIN categories c ON c.id = o.category_id WHERE c.cp_template_id IS NOT NULL")) orderTemplates[String(o.id)] = Number(o.cp_template_id);
    res.json({
      calendars: Object.values(cals), stepMeta: meta, orderTemplates, roles: ROLE_LABELS,
      templates: templates.map((t) => ({ id: Number(t.id), name: t.name, description: t.description, active: t.active, steps: tsteps.filter((x) => Number(x.template_id) === Number(t.id)).map((x) => ({ key: x.step_key, included: x.included, leadDays: x.lead_days })) })),
    });
  }));

  // Run after jobs are loaded from elsewhere (the demo seed, an import) to give the new steps their implied dates.
  app.post("/cp-backfill", requireAdmin, wrap(async (_req, res) => { res.json({ recorded: await backfillNewSteps() }); }));

  app.put("/cp-calendars/:id", requireAdmin, wrap(async (req, res) => {
    const id = text(req.params.id, 20), b = req.body || {};
    const workdays = b.workdays === undefined ? null : String(b.workdays).replace(/[^1-7]/g, "").split("").filter((c, i, a) => a.indexOf(c) === i).sort().join("");
    if (workdays !== null && !workdays) { res.status(400).json({ message: "A calendar needs at least one working weekday." }); return; }
    if (!(await query("SELECT 1 FROM cp_calendars WHERE id = $1", [id])).length) { res.status(404).json({ message: "Calendar not found" }); return; }
    if (b.holidays !== undefined && (!Array.isArray(b.holidays) || b.holidays.some((h: any) => !isDay(h && h.day)))) { res.status(400).json({ message: "Every holiday needs a date as yyyy-mm-dd." }); return; }
    await withTx(async (q) => {
      if (workdays !== null || b.name !== undefined) await q("UPDATE cp_calendars SET workdays = COALESCE($2, workdays), name = COALESCE($3, name) WHERE id = $1", [id, workdays, b.name === undefined ? null : text(b.name, 80)]);
      if (Array.isArray(b.holidays)) {
        await q("DELETE FROM cp_calendar_holidays WHERE calendar_id = $1", [id]);
        for (const h of b.holidays) await q("INSERT INTO cp_calendar_holidays (calendar_id, day, name) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [id, h.day, text(h.name, 80)]);
      }
    });
    await audit(req, "update", "cp_calendar", id, null, { workdays });
    res.json({ ok: true });
  }));

  // A template: the steps it leaves out and the lead times it changes. Template 1 (Standard) is every step and is not edited.
  const saveTemplate = async (id: number | null, b: any): Promise<number> => {
    const name = text(b.name, 80);
    if (!name) throw Object.assign(new Error("A template needs a name."), { status: 400 });
    const known = new Set((await query("SELECT key FROM cp_steps WHERE active")).map((r) => r.key));
    const steps: any[] = Array.isArray(b.steps) ? b.steps : [];
    for (const s of steps) if (!known.has(s && s.key)) throw Object.assign(new Error("Unknown step " + text(s && s.key, 20)), { status: 400 });
    return withTx(async (q) => {
      let tid = id;
      if (tid === null) tid = Number((await q("INSERT INTO cp_templates (name, description) VALUES ($1,$2) RETURNING id", [name, text(b.description, 200)]))[0].id);
      else { if (!(await q("UPDATE cp_templates SET name = $2, description = $3, active = COALESCE($4, active) WHERE id = $1 RETURNING id", [tid, name, text(b.description, 200), b.active === undefined ? null : b.active === true])).length) throw Object.assign(new Error("Template not found"), { status: 404 }); }
      if (b.steps !== undefined) {
        await q("DELETE FROM cp_template_steps WHERE template_id = $1", [tid]);
        for (const s of steps) {
          const lead = s.leadDays === null || s.leadDays === undefined || s.leadDays === "" ? null : Math.round(Number(s.leadDays));
          if (lead !== null && (!Number.isFinite(lead) || lead < 0 || lead > 365)) throw Object.assign(new Error("A lead time is whole days from 0 to 365."), { status: 400 });
          if (s.included === false || lead !== null) await q("INSERT INTO cp_template_steps (template_id, step_key, included, lead_days) VALUES ($1,$2,$3,$4)", [tid, s.key, s.included !== false, lead]);
        }
      }
      return tid as number;
    });
  };
  const fail = (res: Response, e: any) => res.status(e && e.status ? e.status : 500).json({ message: e.code === "23505" ? "A template with that name already exists." : e.message });
  app.post("/cp-templates", requireAdmin, async (req, res) => { try { const id = await saveTemplate(null, req.body || {}); await audit(req, "create", "cp_template", id); res.status(201).json({ id }); } catch (e) { fail(res, e); } });
  app.put("/cp-templates/:id", requireAdmin, async (req, res) => {
    try { const id = Number(req.params.id); if (id === 1) { res.status(400).json({ message: "The Standard template includes every step and cannot be changed." }); return; } await saveTemplate(id, req.body || {}); await audit(req, "update", "cp_template", id); res.json({ ok: true }); } catch (e) { fail(res, e); }
  });

  // Who owns and manages a step, its calendar, working days, fixed date, PPB flag, and the step it follows.
  app.put("/cp-step-meta/:key", requireAdmin, wrap(async (req, res) => {
    const key = text(req.params.key, 40), b = req.body || {};
    const cur = (await query("SELECT * FROM cp_steps WHERE key = $1", [key]))[0];
    if (!cur) { res.status(404).json({ message: "Step not found" }); return; }
    const role = (v: unknown, old: string) => (v === undefined ? old : text(v, 30));
    const calendar = b.calendarId === undefined ? cur.calendar_id : text(b.calendarId, 20);
    if (!(await query("SELECT 1 FROM cp_calendars WHERE id = $1", [calendar])).length) { res.status(400).json({ message: "Unknown calendar" }); return; }
    const dep = b.dependsOnKey === undefined ? cur.depends_on_key : text(b.dependsOnKey, 40);
    if (dep) {
      const d = (await query("SELECT position FROM cp_steps WHERE key = $1 AND active", [dep]))[0];
      if (!d || Number(d.position) >= Number(cur.position)) { res.status(400).json({ message: "A step can only follow a step that comes before it." }); return; }
    }
    await query("UPDATE cp_steps SET owner_role = $2, manager_role = $3, calendar_id = $4, working_days = $5, is_fixed = $6, ppb_critical = $7, depends_on_key = $8 WHERE key = $1",
      [key, role(b.ownerRole, cur.owner_role), role(b.managerRole, cur.manager_role), calendar, b.workingDays === undefined ? cur.working_days : b.workingDays === true, b.isFixed === undefined ? cur.is_fixed : b.isFixed === true, b.ppbCritical === undefined ? cur.ppb_critical : b.ppbCritical === true, dep]);
    await audit(req, "update", "cp_step", key, null, b);
    res.json({ ok: true });
  }));

  // Assignments on a job's steps.
  // Optional ?orderIds=1,2,3 (only those orders) or ?open=1 (only orders not dispatched or cancelled). With neither, every assignment as before.
  app.get("/cp-assign", wrap(async (req, res) => {
    const ids = idList(req.query.orderIds);
    const filter = ids ? " AND order_id = ANY($1::text[])" : String(req.query.open || "") === "1" ? " AND order_id IN (SELECT id::text FROM orders WHERE NOT (COALESCE(dispatched_date,'') <> '' OR status ~* 'dispatch|cancel'))" : "";
    const r = await query("SELECT order_id, step_key, assigned_to, manager, completed_by, target_date, comments FROM cp_step_details WHERE (COALESCE(assigned_to,'') <> '' OR COALESCE(manager,'') <> '' OR COALESCE(completed_by,'') <> '' OR COALESCE(target_date,'') <> '' OR COALESCE(comments,'') <> '')" + filter, ids ? [ids] : []);
    res.json(r.map((x) => ({ orderId: x.order_id, stepKey: x.step_key, assignedTo: x.assigned_to || "", manager: x.manager || "", completedBy: x.completed_by || "", targetDate: x.target_date || "", comments: x.comments || "" })));
  }));
  app.put("/cp-assign/:orderId/:stepKey", wrap(async (req, res) => {
    const orderId = text(req.params.orderId, 20), stepKey = text(req.params.stepKey, 40), b = req.body || {};
    if (b.targetDate !== undefined && b.targetDate !== "" && !isDay(b.targetDate)) { res.status(400).json({ message: "The date must be yyyy-mm-dd." }); return; }
    if (!(await query("SELECT 1 FROM cp_steps WHERE key = $1", [stepKey])).length || !(await query("SELECT 1 FROM orders WHERE id::text = $1", [orderId])).length) { res.status(404).json({ message: "Job or step not found" }); return; }
    const cur = (await query("SELECT * FROM cp_step_details WHERE order_id = $1 AND step_key = $2", [orderId, stepKey]))[0] || {};
    const v = (k: string, col: string, n = 120) => (b[k] === undefined ? (cur[col] ?? null) : text(b[k], n) || null);
    await query(
      "INSERT INTO cp_step_details (order_id, step_key, assigned_to, manager, completed_by, target_date, comments) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (order_id, step_key) DO UPDATE SET assigned_to = EXCLUDED.assigned_to, manager = EXCLUDED.manager, completed_by = EXCLUDED.completed_by, target_date = EXCLUDED.target_date, comments = EXCLUDED.comments",
      [orderId, stepKey, v("assignedTo", "assigned_to"), v("manager", "manager"), v("completedBy", "completed_by"), v("targetDate", "target_date", 10), v("comments", "comments", 500)],
    );
    res.json({ ok: true });
  }));

  // Steps that should have been done and are not, grouped by who they belong to (the person it is assigned to, else the role that owns the step).
  // One job's steps with their target, projected and actual dates and owners, for the critical path sheet.
  app.get("/job-steps/:orderId", wrap(async (req, res) => {
    const id = String(req.params.orderId);
    const rows = (await schedules({ orderId: id })).filter((r) => r.orderId === id);
    res.json({ orderId: id, steps: rows.map((r) => ({ name: r.stepName, target: r.targetDate, projected: r.projectedDate, actual: r.actualDate, owner: r.assignedTo || r.ownerRole || "", daysOverdue: r.daysOverdue })) });
  }));

  app.get("/cp-reports/overdue", wrap(async (req, res) => {
    const who = text(req.query.assignee, 80);
    const rows = (await schedules()).filter((r) => !r.actualDate && r.daysOverdue > 0).map((r) => ({ ...r, assignee: r.assignedTo || (r.ownerRole ? ROLE_LABELS[r.ownerRole as keyof typeof ROLE_LABELS] || r.ownerRole : "Not assigned") }));
    const filtered = who ? rows.filter((r) => r.assignee === who) : rows;
    const groups = new Map<string, number>();
    for (const r of rows) groups.set(r.assignee, (groups.get(r.assignee) || 0) + 1);
    res.json({ today: saToday(), total: rows.length, assignees: Array.from(groups.entries()).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count), rows: filtered.sort((a, b) => b.daysOverdue - a.daysOverdue) });
  }));

  // Late reasons: how often each is given, by who it belongs to (the word in brackets), the step, the customer and the month. The counts always add up to the late steps.
  app.get("/cp-reports/late-reasons", wrap(async (req, res) => {
    const from = isDay(req.query.from) ? String(req.query.from) : "0000-01-01", to = isDay(req.query.to) ? String(req.query.to) : "9999-12-31";
    const r = await query(
      "SELECT d.order_id, d.step_key, d.late_reason, s.name AS step_name, o.client, COALESCE(a.actual_date, '') AS actual FROM cp_step_details d JOIN orders o ON o.id::text = d.order_id LEFT JOIN cp_steps s ON s.key = d.step_key LEFT JOIN critical_path_actuals_v2 a ON a.order_id = d.order_id AND a.step_key = d.step_key WHERE COALESCE(d.late_reason, '') <> ''",
    );
    const rows = r.filter((x) => (!x.actual || (x.actual >= from && x.actual <= to)));
    const tally = (f: (x: any) => string) => { const m = new Map<string, number>(); for (const x of rows) m.set(f(x), (m.get(f(x)) || 0) + 1); return Array.from(m.entries()).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)); };
    res.json({ total: rows.length, byReason: tally((x) => x.late_reason), byOwner: tally((x) => ownerOf(x.late_reason)), byStep: tally((x) => x.step_name || x.step_key), byCustomer: tally((x) => x.client || "Unknown"), byMonth: tally((x) => (x.actual ? month(x.actual) : "No date")).sort((a, b) => a.name.localeCompare(b.name)) });
  }));
}
