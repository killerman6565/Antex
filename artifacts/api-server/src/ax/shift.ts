import { Router, type IRouter } from "express";
import { query } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { saToday, addDays, shiftWindow } from "@workspace/production-calc/antex";
import { logger } from "../lib/logger";
import { text, fail, bad, missing, int, dayStr, actor, event, mustText } from "./util";
import { loadCtx, type Ctx } from "./engine";
import { uptimeReport, lostReport } from "./reports";

// Platform: the finder (Ctrl K), the end-of-shift report and the daily huddle. Mounted at /api/ax/shift.
const router: IRouter = Router();
const view = requirePerm("ax.view");
const edit = requirePerm("ax.edit");
const SHIFTS = ["day", "night"];
const like = (q: string) => "%" + q.replace(/[\\%_]/g, (c) => "\\" + c) + "%";

// ---------------------------------------------------------------- finder: orders, products, machines, people and units by what a person types
router.get("/find", view, async (req, res) => {
  try {
    const q = text(req.query.q, 60); if (q.length < 2) { res.json([]); return; }
    const p = like(q);
    const [orders, products, machines, people, units] = await Promise.all([
      query("SELECT id, no, customer, po FROM ax_orders WHERE no ILIKE $1 OR po ILIKE $1 OR customer ILIKE $1 ORDER BY id DESC LIMIT 6", [p]),
      query("SELECT code, name FROM ax_products WHERE code ILIKE $1 OR name ILIKE $1 ORDER BY code LIMIT 6", [p]),
      query("SELECT code, name, dept FROM ax_machines WHERE code ILIKE $1 OR name ILIKE $1 ORDER BY sort LIMIT 5", [p]),
      query("SELECT clock, name, dept FROM ax_people WHERE active AND (name ILIKE $1 OR clock ILIKE $1) ORDER BY name LIMIT 5", [p]),
      query("SELECT label, product_code, status FROM ax_units WHERE label ILIKE $1 ORDER BY id DESC LIMIT 4", [p]),
    ]);
    const j = encodeURIComponent;
    res.json([
      ...orders.map((o: any) => ({ group: "Order", label: o.no + "  " + o.customer + (o.po ? "  PO " + o.po : ""), path: "/orders/" + o.id })),
      ...products.map((o: any) => ({ group: "Product", label: o.code + "  " + o.name, path: "/orders/new?product=" + j(o.code) })),
      ...machines.map((o: any) => ({ group: "Machine", label: o.code + "  " + o.name, path: "/planning?machine=" + j(o.code) })),
      ...people.map((o: any) => ({ group: "Person", label: o.name + "  (" + o.clock + ")", path: "/people?q=" + j(o.clock) })),
      ...units.map((o: any) => ({ group: "Unit", label: o.label + "  " + o.product_code + "  " + o.status, path: "/trace/" + j(o.label) })),
    ]);
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- the numbers for one department: a whole reporting day, or its day or night shift
const W = "$2::timestamptz AND o.at < $3::timestamptz";

export async function figuresFor(day: string, dept: string, ctxIn?: Ctx, shift: "day" | "night" | "" = "") {
  const ctx = ctxIn || await loadCtx();
  const span = shiftWindow(day, ctx.cal(dept), shift);
  const w = { lo: span.from.getTime(), hi: Math.max(span.from.getTime(), Math.min(Date.now(), span.to.getTime())), from: day, to: day, days: 1 };
  const p = [dept, new Date(w.lo), new Date(w.hi)];
  // a part that cannot be read is named, never shown as nothing
  const failed: string[] = [];
  const part = async <T>(name: string, f: () => Promise<T>): Promise<T | null> => { try { return await f(); } catch (err) { logger.error({ err, part: name }, "shift report part could not be read"); failed.push(name); return null; } };
  const between = (col: string) => col + " >= $2::timestamptz AND " + col + " < $3::timestamptz";
  const [out, rej, waste, fin, carried, up, lost, calls] = await Promise.all([
    part("output", () => query("SELECT coalesce(sum(o.metres),0)::float AS m FROM ax_output o JOIN ax_jobs j ON j.id = o.job_id WHERE o.kind = 'metres' AND j.dept = $1 AND o.at >= " + W, p)),
    part("rejects", () => query("SELECT coalesce(sum(kg) FILTER (WHERE NOT rework),0)::float AS kg, coalesce(sum(kg) FILTER (WHERE rework),0)::float AS rework_kg, count(*)::int AS n FROM ax_rejects WHERE dept = $1 AND " + between("at"), p)),
    part("waste", () => query("SELECT coalesce(sum(kg),0)::float AS kg FROM ax_waste WHERE dept = $1 AND " + between("at"), p)),
    part("finished", () => query("SELECT no, product_name, metres FROM ax_jobs WHERE dept = $1 AND status = 'done' AND " + between("actual_end") + " ORDER BY actual_end", p)),
    part("carried", () => query("SELECT no, product_name, metres, produced_m FROM ax_jobs WHERE dept = $1 AND kind = 'main' AND status IN ('running','stopped') ORDER BY no", [dept])),
    part("uptime", () => uptimeReport(ctx, w, dept)), part("stops", () => lostReport(ctx, w, dept)),
    part("calls", () => query("SELECT count(*)::int AS n FROM ax_calls WHERE dept = $1 AND " + between("raised_at"), p)),
  ]);
  const d = up?.depts.find((x: any) => x.dept === dept) as any; const kg = (n: number) => Math.round(n * 10) / 10;
  return {
    day, dept, from: span.from.toISOString(), to: span.to.toISOString(), failed,
    outputM: out ? Math.round(out[0].m) : null, uptimePct: d && d.plannedMin > 0 ? d.uptimePct : null, target: d ? d.target : null,
    stops: (lost?.pareto || []).map((s: any) => ({ reason: s.reason, minutes: s.minutes, count: s.count })), stopMin: lost ? lost.totalMin : null, stopCost: lost ? lost.totalCost : null,
    rejectKg: rej ? kg(rej[0].kg) : null, reworkKg: rej ? kg(rej[0].rework_kg) : null, rejectCount: rej ? rej[0].n : null, wasteKg: waste ? kg(waste[0].kg) : null,
    finished: (fin || []).map((j: any) => ({ no: j.no, product: j.product_name, metres: j.metres })), carriedOver: (carried || []).map((j: any) => ({ no: j.no, product: j.product_name, metres: j.metres, producedM: j.produced_m })),
    calls: calls ? Number(calls[0].n) : null,
  };
}

router.get("/auto", view, async (req, res) => {
  try { const dept = mustText(req.query.dept, "Department", 30); const sh = req.query.shift === "day" || req.query.shift === "night" ? req.query.shift : ""; res.json(await figuresFor(dayStr(req.query.date) || saToday(), dept, undefined, sh)); } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- saved reports
// A saved report is a signed-off one: the supervisor's name, the note and the day's numbers as they were at that moment (see the 0044 migration).
router.get("/reports", view, async (req, res) => {
  try {
    const dept = text(req.query.dept, 30); const page = Math.max(0, int(req.query.page));
    res.json(await query("SELECT id, day, dept, summary AS note, data, by AS \"signedBy\", at AS \"signedAt\" FROM ax_shift_reports WHERE ($1 = '' OR dept = $1) ORDER BY day DESC, id DESC LIMIT 25 OFFSET $2", [dept, page * 25]));
  } catch (e) { fail(res, e); }
});
router.post("/reports", edit, async (req, res) => {
  try {
    const b = req.body || {}; const day = dayStr(b.day) || saToday(); const dept = mustText(b.dept, "Department", 30); const shift = SHIFTS.includes(b.shift) ? b.shift : "day";
    const who = text(b.supervisor, 80) || actor(req); if (!who) throw bad("Say who is signing off.");
    if (day > saToday()) throw bad("A report cannot be for a day that has not happened yet.");
    if (!(await query("SELECT 1 FROM ax_departments WHERE key = $1", [dept])).length) throw bad("That department does not exist.");
    if ((await query("SELECT 1 FROM ax_shift_reports WHERE day = $1 AND dept = $2 AND data->>'shift' = $3", [day, dept, shift])).length) throw Object.assign(new Error("A " + shift + " shift report for " + dept + " on " + day + " is already signed off."), { status: 409 });
    const figures = { ...(await figuresFor(day, dept, undefined, shift as "day" | "night")), shift };
    if (figures.failed.length) throw Object.assign(new Error("Some numbers could not be read (" + figures.failed.join(", ") + "), so the report was not signed. Try again."), { status: 503 });
    const r = (await query("INSERT INTO ax_shift_reports (day, dept, summary, data, by) VALUES ($1,$2,$3,$4,$5) RETURNING id", [day, dept, text(b.note, 2000), JSON.stringify(figures), who]))[0];
    await event("shift_report", who, "Shift report signed off for " + dept + " on " + day);
    res.status(201).json({ id: r.id });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- huddle: yesterday, today, blockers, action items
const prevWorkDay = (d: string) => { let x = addDays(d, -1); while ([0, 6].includes(new Date(x + "T00:00:00Z").getUTCDay())) x = addDays(x, -1); return x; };
router.get("/huddle", view, async (req, res) => {
  try {
    const today = dayStr(req.query.date) || saToday(); const yday = prevWorkDay(today); const depts = await query("SELECT key, name FROM ax_departments ORDER BY sort");
    const ctx = await loadCtx(); const yesterday = await Promise.all(depts.map(async (d: any) => { const f = await figuresFor(yday, d.key, ctx); return { dept: d.key, name: d.name, outputM: f.outputM, uptimePct: f.uptimePct, target: f.target, rejectKg: f.rejectKg, topStop: f.stops[0] ? f.stops[0].reason + " (" + f.stops[0].minutes + " min)" : "" }; }));
    const lo = new Date(today + "T00:00:00+02:00").getTime();
    const plan = await query("SELECT dept, count(*)::int AS jobs, coalesce(sum(metres),0)::float AS metres FROM ax_jobs WHERE kind = 'main' AND status IN ('planned','ready','running','stopped') AND planned_start < to_timestamp($1/1000.0) AND coalesce(planned_end, planned_start) >= to_timestamp($2/1000.0) GROUP BY dept", [lo + 86400000, lo]);
    const blockers: { kind: string; text: string }[] = [];
    for (const s of await query("SELECT machine, reason FROM ax_stops WHERE ended_at IS NULL ORDER BY started_at LIMIT 20")) blockers.push({ kind: "Machine stopped", text: s.machine + ": " + s.reason });
    for (const m of await query("SELECT code FROM ax_machines WHERE active AND status = 'down'")) blockers.push({ kind: "Machine down", text: m.code });
    for (const j of await query("SELECT no, customer, due FROM ax_jobs WHERE kind = 'main' AND status NOT IN ('done','cancelled') AND due < $1::date ORDER BY due LIMIT 10", [today])) blockers.push({ kind: "Late job", text: j.no + " for " + j.customer + " was due " + j.due });
    for (const h of await query("SELECT target_kind, reason FROM ax_holds WHERE status = 'held' LIMIT 10")) blockers.push({ kind: "Quality hold", text: h.target_kind + ": " + h.reason });
    const low = (await query("SELECT count(*)::int AS n FROM ax_materials m WHERE m.active AND m.min_qty > 0 AND coalesce((SELECT sum(qty) FROM ax_mat_lots l WHERE l.material_code = m.code AND l.status = 'in_stock'),0) < m.min_qty"))[0].n;
    if (low) blockers.push({ kind: "Raw material", text: low + " material" + (low === 1 ? " is" : "s are") + " below the minimum" });
    const actions = await query("SELECT id, text, owner, dept, due, status FROM ax_huddle_actions WHERE status = 'open' OR done_at > now() - interval '1 day' ORDER BY status DESC, due NULLS LAST, id");
    res.json({ today, yesterdayDay: yday, yesterday, plan: depts.map((d: any) => ({ dept: d.key, name: d.name, ...(plan.find((p: any) => p.dept === d.key) || { jobs: 0, metres: 0 }) })), blockers, actions });
  } catch (e) { fail(res, e); }
});
router.post("/actions", edit, async (req, res) => {
  try {
    const b = req.body || {}; const t = mustText(b.text, "The action", 300);
    const r = (await query("INSERT INTO ax_huddle_actions (day, text, owner, dept, due, by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [saToday(), t, text(b.owner, 80), text(b.dept, 30), dayStr(b.due), actor(req)]))[0];
    res.status(201).json({ id: r.id });
  } catch (e) { fail(res, e); }
});
router.post("/actions/:id/done", edit, async (req, res) => {
  try {
    const r = await query("UPDATE ax_huddle_actions SET status = $2, done_at = CASE WHEN $2 = 'done' THEN now() ELSE NULL END WHERE id = $1 RETURNING id", [int(req.params.id), (req.body || {}).undo ? "open" : "done"]);
    if (!r.length) throw missing("That action"); res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

export default router;
