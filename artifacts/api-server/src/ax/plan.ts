import { Router, type IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { requirePerm } from "./perm";
import { nextDocNo } from "../lib/docNumbers";
import { lineRisk, saDay, saToday, addDays, weightFor } from "@workspace/production-calc/antex";
import { text, num, fail, bad, missing, int, bool, dayStr, actor, event, assertDept, settings, settingNum, scopeOf, r1, type Q } from "./util";
import { promiseDate } from "./promise";
import { swapHints } from "./swaps";
import { loadCtx, recalcDept, draftPlan, previewDraft, approveDrafts, discardDrafts, ensurePrep, mainStep, stateOf, jobMinutes, rateFor, freshen, changeoverFor } from "./engine";
import { SETUP_FIELDS, SETUP_RESULT_FIELDS } from "./defaults";

// The planning board. One board for the whole factory and a filtered board for each department (the department buttons on the screen). Mounted at /api/ax/plan.
// Only the department's own people may change its board (assertDept); anyone with ax.view may look at all of them.
const router: IRouter = Router();
const view = requirePerm("ax.view");
const plan = requirePerm("ax.plan");

export const JOB_SQL = "SELECT j.*, o.no AS order_no, o.due AS order_due FROM ax_jobs j LEFT JOIN ax_orders o ON o.id = j.order_id";

export function jobOut(j: any, pack: number, buf: number, now = new Date()) {
  const due = j.due ? String(j.due).slice(0, 10) : j.order_due ? String(j.order_due).slice(0, 10) : null;
  const end = j.planned_end ? new Date(j.planned_end) : null;
  const finished = j.status === "done" || j.status === "cancelled";
  const risk = lineRisk({ settled: finished, packed: false, due, today: saDay(now), finish: j.status === "queued" ? null : end }, pack, buf); // same rule as order lines: past due and not done is late, planned or not
  const metres = Number(j.metres), made = Number(j.produced_m);
  return { id: j.id, no: j.no, kind: j.kind, prepType: j.prep_type, orderId: j.order_id, orderNo: j.order_no || "", lineId: j.line_id, productCode: j.product_code, productName: j.product_name, customer: j.customer, dept: j.dept, machine: j.machine, lane: j.lane, heads: j.heads,
    metres, producedM: r1(made), pct: metres > 0 ? Math.min(100, Math.round((made / metres) * 100)) : 0, rateMpm: j.rate_mpm === null ? null : Number(j.rate_mpm), rateSource: j.rate_source, status: j.status, seq: Number(j.seq),
    plannedStart: j.planned_start, plannedEnd: j.planned_end, actualStart: j.actual_start, actualEnd: j.actual_end, due, parentJob: j.parent_job, feedsJob: j.feeds_job, risk, colour: j.colour, beams: j.beams && j.beams.minutes ? j.beams : null,
    draft: j.status === "draft", overdue: !finished && !!due && due < saDay(now) };
}

// The board: every machine of the chosen department(s) with its jobs, the queue, and the working calendar so the screen can draw the time axis.
router.get("/board", view, async (req, res) => {
  try {
    const dept = text(req.query.dept, 30);
    await freshen(dept ? [dept] : undefined);
    const ctx = await loadCtx(); const pack = settingNum(ctx.st, "packLeadDays", 1), buf = settingNum(ctx.st, "bufferDays", 1);
    const mach = [...ctx.machines.values()].filter((m: any) => (!dept || m.dept === dept) && m.kind !== "packing").sort((a: any, b: any) => a.sort - b.sort);
    const rows = await query(JOB_SQL + " WHERE ($1::text = '' OR j.dept = $1) AND j.status IN ('draft','planned','ready','running','stopped','queued') ORDER BY j.machine, j.seq", [dept]);
    const recentDone = await query(JOB_SQL + " WHERE ($1::text = '' OR j.dept = $1) AND j.status = 'done' AND j.actual_end > now() - interval '3 days' ORDER BY j.actual_end DESC LIMIT 100", [dept]);
    const jobs = [...rows, ...recentDone].map((r: any) => jobOut(r, pack, buf));
    // planned stops (services, shutdowns) the board draws as their own tile; the planner already works around them (engine.ts)
    const blocks = await query("SELECT id, machine, starts_at AS \"startsAt\", ends_at AS \"endsAt\", kind, note, service_id AS \"serviceId\" FROM ax_blocks WHERE ends_at > now() - interval '2 days' AND machine = ANY($1::text[]) ORDER BY starts_at", [mach.map((m: any) => m.code)]);
    // the changeovers that happened or are happening, drawn hatched over the machine's time
    const changeovers = await query("SELECT id, machine, ended_at AS \"startsAt\", coalesce(first_good_at, now()) AS \"endsAt\", size, first_good_at IS NULL AS going FROM ax_changeovers WHERE coalesce(first_good_at, now()) > now() - interval '2 days' AND machine = ANY($1::text[]) ORDER BY ended_at", [mach.map((m: any) => m.code)]);
    res.json({ blocks, changeovers,
      now: new Date().toISOString(), dept, scope: await scopeOf(req),
      calendar: Object.fromEntries([...ctx.depts.values()].map((d: any) => { const c = ctx.cal(d.key); return [d.key, { ...c, special: Object.fromEntries(Object.entries(c.special || {}).filter(([day]) => day >= addDays(saToday(), -7) && day <= addDays(saToday(), 180))), name: d.name, colour: d.colour, lanes: !!d.lanes }]; })),
      planAt: (await query("SELECT min(at) AS at FROM ax_plan_runs WHERE $1::text = '' OR dept = $1", [dept]))[0].at,
      machines: mach.map((m: any) => ({ code: m.code, name: m.name, dept: m.dept, grp: m.grp, kind: m.kind, heads: m.heads, status: m.status, downReason: m.status === "down" ? String(m.notes || "") : "" })),
      jobs: jobs.filter((j) => j.status !== "queued"), queue: jobs.filter((j) => j.status === "queued" && j.kind === "main"),
      counts: { draft: jobs.filter((j) => j.status === "draft").length, late: jobs.filter((j) => j.risk === "late").length, atRisk: jobs.filter((j) => j.risk === "at_risk").length, queued: jobs.filter((j) => j.status === "queued").length },
    });
  } catch (e) { fail(res, e); }
});

// Which machines can take a job: the route's main step names a machine group; heads must fit; a machine marked down is left out.
// The changeover planned in front of a job, and where the figure came from: the last real ones of that size, or the usual figure.
router.get("/jobs/:id/changeover", view, async (req, res) => {
  try {
    const j = (await query("SELECT id, kind, product_code, dept, machine, lane, heads, seq, status FROM ax_jobs WHERE id = $1", [int(req.params.id)]))[0]; if (!j) throw missing("Job");
    if (j.kind !== "main" || !j.machine) { res.json(null); return; }
    const prev = (await query("SELECT product_code FROM ax_jobs WHERE machine = $1 AND id <> $2 AND status IN ('draft','planned','ready','running','stopped') AND lane <= $3::int + $4::int - 1 AND lane + heads - 1 >= $3::int AND (kind = 'prep' OR (seq, id) < ($5::numeric, $2)) ORDER BY (kind = 'main') DESC, seq DESC, id DESC LIMIT 1", [j.machine, j.id, j.lane, j.heads, j.seq]))[0];
    if (!prev || prev.product_code === j.product_code) { res.json(null); return; }
    const ctx = await loadCtx();
    res.json({ ...changeoverFor(ctx, prev.product_code, j.product_code, j.dept, j.machine), after: prev.product_code });
  } catch (e) { fail(res, e); }
});

router.get("/jobs/:id/machines", view, async (req, res) => {
  try {
    const ctx = await loadCtx();
    const j = (await query("SELECT j.*, p.route, p.run_rate_mpm FROM ax_jobs j LEFT JOIN ax_products p ON p.code = j.product_code WHERE j.id = $1", [int(req.params.id)]))[0]; if (!j) throw missing("Job");
    const step = j.kind === "prep" ? { group: (j.beams && j.beams.group) || "" } : mainStep(ctx, j.route) || { group: "" };
    const rt = rateFor(ctx, j.product_code, j.run_rate_mpm, j.dept);
    res.json([...ctx.machines.values()].filter((m: any) => m.dept === j.dept && m.kind === (j.kind === "prep" ? "prep" : "production") && (!step.group || m.grp === step.group))
      .map((m: any) => ({ code: m.code, name: m.name, heads: m.heads, status: m.status, minutes: Math.round(jobMinutes(ctx, { id: 0, kind: j.kind, machine: m.code, lane: 1, heads: Math.min(Number(m.heads), Math.max(1, Number(j.heads))), seq: 0, status: "planned", metres: Number(j.metres), produced: 0, rate: rt.rate, product: j.product_code, dept: j.dept, actualStart: null, feeds: null, tapes: ctx.tapes.get(j.product_code) || 1, fixedMin: j.kind === "prep" ? Number((j.beams && j.beams.minutes) || 0) : null })) })));
  } catch (e) { fail(res, e); }
});

router.get("/swaps", view, async (req, res) => { try { res.json(await swapHints(text(req.query.dept, 30))); } catch (e) { fail(res, e); } });
router.post("/draft", plan, async (req, res) => {
  try { const dept = text(req.body && req.body.dept, 30); if (!dept) throw bad("Choose a department."); await assertDept(req, dept); res.json(req.body.preview ? await previewDraft(dept, actor(req)) : await draftPlan(dept, actor(req))); } catch (e) { fail(res, e); }
});
router.post("/approve", plan, async (req, res) => {
  try {
    const dept = text(req.body && req.body.dept, 30); if (!dept) throw bad("Choose a department."); await assertDept(req, dept);
    const ids = Array.isArray(req.body.ids) ? req.body.ids.map((i: unknown) => int(i)).filter(Boolean) : null;
    res.json({ approved: await approveDrafts(dept, ids, actor(req)) });
  } catch (e) { fail(res, e); }
});
router.post("/discard", plan, async (req, res) => {
  try { const dept = text(req.body && req.body.dept, 30); if (!dept) throw bad("Choose a department."); await assertDept(req, dept); res.json({ discarded: await discardDrafts(dept, actor(req)) }); } catch (e) { fail(res, e); }
});
router.post("/recalc", plan, async (req, res) => {
  try { const dept = text(req.body && req.body.dept, 30); if (!dept) throw bad("Choose a department."); await assertDept(req, dept); res.json({ jobs: await recalcDept(dept) }); } catch (e) { fail(res, e); }
});

const MOVABLE = ["queued", "draft", "planned", "ready"];

// Put a job on a machine (from the queue, or from another machine). Before = place it ahead of that job; otherwise it goes to the end of the machine's list.
router.post("/jobs/:id/assign", plan, async (req, res) => {
  try {
    const b = req.body || {}; const who = actor(req);
    const j = (await query("SELECT j.*, p.route FROM ax_jobs j LEFT JOIN ax_products p ON p.code = j.product_code WHERE j.id = $1", [int(req.params.id)]))[0]; if (!j) throw missing("Job");
    await assertDept(req, j.dept);
    if (!MOVABLE.includes(j.status)) throw bad("A job that is running, stopped or finished cannot be moved. Stop it on the tablet first.");
    const ctx = await loadCtx();
    const m: any = ctx.machines.get(text(b.machine, 40)); if (!m || m.dept !== j.dept) throw bad("That machine is not in " + j.dept + ".");
    if (m.status === "down") throw bad(m.code + " is marked down. Choose another machine or mark it working again.");
    const wantKind = j.kind === "prep" ? "prep" : "production"; if (m.kind !== wantKind) throw bad(m.code + " does not make " + (j.kind === "prep" ? "prep" : "products") + ".");
    const step = j.kind === "prep" ? { group: (j.beams && j.beams.group) || "" } : mainStep(ctx, j.route);
    if (step && step.group && m.grp !== step.group) throw bad(m.code + " cannot do this step (it needs " + step.group + ").");
    const heads = Math.max(1, Math.min(int(b.heads, Number(j.heads) || 1), Number(m.heads) || 1)); const lane = Math.max(1, Math.min(int(b.lane, 1), Number(m.heads) - heads + 1));
    let seq: number;
    if (b.before) { const t = (await query("SELECT seq FROM ax_jobs WHERE id = $1 AND machine = $2", [int(b.before), m.code]))[0]; seq = t ? Number(t.seq) - 0.5 : 0; }
    if (seq! === undefined) seq = Number((await query("SELECT coalesce(max(seq),0)+1 AS s FROM ax_jobs WHERE machine = $1", [m.code]))[0].s);
    const rt = rateFor(ctx, j.product_code, null, j.dept);
    await withTx(async (q: Q) => {
      await q("UPDATE ax_jobs SET machine = $2, lane = $3, heads = $4, seq = $5, status = 'planned', draft_part = FALSE, rate_mpm = coalesce($6, rate_mpm), rate_source = CASE WHEN $6::numeric IS NULL THEN rate_source ELSE $7 END, updated_at = now() WHERE id = $1", [j.id, m.code, lane, heads, seq, j.kind === "main" ? rt.rate : null, rt.source]);
      if (j.kind === "main") await ensurePrep(ctx, j.id, await stateOf(ctx, j.dept, q, j.id), q, "planned");
      await recalcDept(j.dept, ctx, q);
      await event("plan", who, "Job " + j.no + " (" + j.product_code + ") put on " + m.code, { orderId: j.order_id, jobId: j.id }, q);
    });
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

router.post("/jobs/:id/unassign", plan, async (req, res) => {
  try {
    const j = (await query("SELECT * FROM ax_jobs WHERE id = $1", [int(req.params.id)]))[0]; if (!j) throw missing("Job");
    await assertDept(req, j.dept);
    if (!MOVABLE.includes(j.status)) throw bad("A job that is running, stopped or finished cannot be taken off its machine.");
    await withTx(async (q: Q) => {
      await q("UPDATE ax_jobs SET machine = '', status = 'queued', planned_start = NULL, planned_end = NULL, updated_at = now() WHERE id = $1", [j.id]);
      await q("DELETE FROM ax_jobs WHERE feeds_job = $1 AND kind = 'prep' AND status IN ('draft','planned','ready')", [j.id]);
      await recalcDept(j.dept, undefined, q);
      await event("plan", actor(req), "Job " + j.no + " taken off " + j.machine + " and returned to the queue", { orderId: j.order_id, jobId: j.id }, q);
    });
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// Move a job up or down on its machine. One step at a time keeps it simple for a supervisor on a tablet.
router.post("/jobs/:id/move", plan, async (req, res) => {
  try {
    const dir = text(req.body && req.body.dir, 4) === "up" ? -1 : 1;
    const j = (await query("SELECT * FROM ax_jobs WHERE id = $1", [int(req.params.id)]))[0]; if (!j) throw missing("Job");
    await assertDept(req, j.dept);
    if (!MOVABLE.includes(j.status) || !j.machine) throw bad("Only a planned job can be moved up or down.");
    const sibs = await query("SELECT id, seq, status FROM ax_jobs WHERE machine = $1 AND kind = $2 AND status IN ('draft','planned','ready') ORDER BY seq", [j.machine, j.kind]);
    const i = sibs.findIndex((s: any) => s.id === j.id), k = i + dir;
    if (i < 0 || k < 0 || k >= sibs.length) { res.json({ ok: true, moved: false }); return; }
    await withTx(async (q: Q) => {
      await q("UPDATE ax_jobs SET seq = $2 WHERE id = $1", [sibs[i].id, sibs[k].seq]); await q("UPDATE ax_jobs SET seq = $2 WHERE id = $1", [sibs[k].id, sibs[i].seq]);
      if (Number(sibs[i].seq) === Number(sibs[k].seq)) await q("UPDATE ax_jobs SET seq = seq + $2 WHERE id = $1", [sibs[i].id, dir * 0.01]);
      await recalcDept(j.dept, undefined, q);
    });
    res.json({ ok: true, moved: true });
  } catch (e) { fail(res, e); }
});

// Split a job in two: the first keeps the metres given, the rest goes to a new job in the queue (put it on another machine to run both at once).
router.post("/jobs/:id/split", plan, async (req, res) => {
  try {
    const keep = num(req.body && req.body.metres);
    const j = (await query("SELECT * FROM ax_jobs WHERE id = $1", [int(req.params.id)]))[0]; if (!j) throw missing("Job");
    await assertDept(req, j.dept);
    if (!MOVABLE.includes(j.status) || j.kind !== "main") throw bad("Only a main job that has not started can be split.");
    if (!keep || keep <= 0 || keep >= Number(j.metres)) throw bad("Give the metres to keep on this job, more than 0 and less than " + Number(j.metres) + ".");
    const out = await withTx(async (q: Q) => {
      const no = await nextDocNo("JC", q, 4);
      const n = (await q("INSERT INTO ax_jobs (no, kind, order_id, line_id, product_code, product_name, customer, dept, metres, status, seq, due, parent_job, piece_weight_gpm, colour, created_by, feeds_job) VALUES ($1,'main',$2,$3,$4,$5,$6,$7,$8,'queued',$9,$10,$11,$12,$13,$14,$15) RETURNING id", [no, j.order_id, j.line_id, j.product_code, j.product_name, j.customer, j.dept, Number(j.metres) - keep, Number(j.seq) + 0.5, j.due, j.parent_job || j.id, j.piece_weight_gpm, j.colour, actor(req), j.feeds_job]))[0];
      await q("UPDATE ax_jobs SET metres = $2, updated_at = now() WHERE id = $1", [j.id, keep]);
      await recalcDept(j.dept, undefined, q);
      await event("plan", actor(req), "Job " + j.no + " split: " + keep + " m stays, " + (Number(j.metres) - keep) + " m is job " + no, { orderId: j.order_id, jobId: j.id }, q);
      return { id: n.id, no };
    });
    res.json(out);
  } catch (e) { fail(res, e); }
});

router.put("/jobs/:id", plan, async (req, res) => {
  try {
    const b = req.body || {};
    const j = (await query("SELECT * FROM ax_jobs WHERE id = $1", [int(req.params.id)]))[0]; if (!j) throw missing("Job");
    await assertDept(req, j.dept);
    const sets: string[] = []; const v: unknown[] = [j.id]; const said: string[] = [];
    const put = (col: string, val: unknown) => { v.push(val); sets.push(col + " = $" + v.length); };
    if ("metres" in b) { const m = num(b.metres); if (!m || m <= 0) throw bad("Metres must be above zero."); if (["running", "stopped", "done"].includes(j.status) && m < Number(j.produced_m)) throw bad("This job has already made " + Number(j.produced_m) + " m."); put("metres", m); said.push("metres " + Number(j.metres) + " to " + m); }
    if ("heads" in b && j.status !== "running") { put("heads", Math.max(1, int(b.heads, 1))); said.push("heads " + b.heads); }
    if ("due" in b) { put("due", dayStr(b.due)); said.push("due " + (dayStr(b.due) || "cleared")); }
    if ("colour" in b) put("colour", text(b.colour, 40)); if ("notes" in b) put("notes", text(b.notes, 300));
    if ("pieceWeightGpm" in b) put("piece_weight_gpm", num(b.pieceWeightGpm));
    if (!sets.length) throw bad("Nothing to change.");
    await query("UPDATE ax_jobs SET " + sets.join(", ") + ", updated_at = now() WHERE id = $1", v);
    if (j.machine) await recalcDept(j.dept);
    if (said.length) await event("plan", actor(req), "Job " + j.no + ": " + said.join(", "), { orderId: j.order_id, jobId: j.id });
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

router.post("/jobs/:id/cancel", plan, async (req, res) => {
  try {
    const j = (await query("SELECT * FROM ax_jobs WHERE id = $1", [int(req.params.id)]))[0]; if (!j) throw missing("Job");
    await assertDept(req, j.dept);
    if (["running", "done"].includes(j.status)) throw bad("A job that is running or finished cannot be cancelled. Finish it on the tablet.");
    await withTx(async (q: Q) => {
      await q("UPDATE ax_jobs SET status = 'cancelled', updated_at = now() WHERE id = $1 OR feeds_job = $1 OR feeds_job IN (SELECT id FROM ax_jobs WHERE feeds_job = $1)", [j.id]);
      await recalcDept(j.dept, undefined, q);
      await event("plan", actor(req), "Job " + j.no + " cancelled", { orderId: j.order_id, jobId: j.id }, q);
    });
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// A job card: everything one job needs on paper or on the tablet. The set-up sheet is the product's stored parameters plus what the setter recorded on this run.
router.get("/jobs/:id/card", view, async (req, res) => {
  try {
    const st = await settings(); const pack = settingNum(st, "packLeadDays", 1), buf = settingNum(st, "bufferDays", 1);
    const j = (await query(JOB_SQL + " WHERE j.id = $1", [int(req.params.id)]))[0]; if (!j) throw missing("Job");
    const [prod, runs, stops, output, rejects, checklists, prep, events, cord, cordFor] = await Promise.all([
      query("SELECT * FROM ax_products WHERE code = $1", [j.product_code]),
      query("SELECT id, machine, lane, heads, operator, started_at AS \"startedAt\", ended_at AS \"endedAt\", metres, end_kind AS \"endKind\" FROM ax_runs WHERE job_id = $1 ORDER BY started_at", [j.id]),
      query("SELECT id, machine, scope, lane, reason, off_standard AS \"offStandard\", operator, started_at AS \"startedAt\", ended_at AS \"endedAt\" FROM ax_stops WHERE job_id = $1 ORDER BY started_at", [j.id]),
      query("SELECT id, metres, units, kind, operator, at FROM ax_output WHERE job_id = $1 ORDER BY at", [j.id]),
      query("SELECT id, kg, metres, reason, rework, stage, operator, at FROM ax_rejects WHERE job_id = $1 ORDER BY at", [j.id]),
      query("SELECT code, text, scope, trigger, times, parameters FROM ax_checklist_defs WHERE (dept = '' OR dept = $1) AND trigger IN ('setup','end') ORDER BY code", [j.dept]),
      query("SELECT id, no, prep_type AS \"prepType\", machine, status, planned_start AS \"plannedStart\", planned_end AS \"plannedEnd\", beams FROM ax_jobs WHERE feeds_job = $1 AND kind = 'prep' AND status <> 'cancelled'", [j.id]),
      query("SELECT at, kind, who, text FROM ax_events WHERE job_id = $1 ORDER BY at DESC LIMIT 50", [j.id]),
      // cord for this job (a lace made from it), and the job this one is cord for
      query("SELECT id, no, product_code AS \"productCode\", metres::float AS metres, produced_m::float AS \"producedM\", status, to_char(due, 'YYYY-MM-DD') AS due FROM ax_jobs WHERE feeds_job = $1 AND kind = 'main' AND status <> 'cancelled' ORDER BY id LIMIT 1", [j.id]),
      query("SELECT t.id, t.no, t.product_code AS \"productCode\" FROM ax_jobs t WHERE $1::text = 'main' AND t.id = $2::int", [j.kind, j.feeds_job]),
    ]);
    const p = prod[0] || {};
    const lineGpm = j.line_id ? (await query("SELECT piece_weight_gpm FROM ax_order_lines WHERE id = $1", [j.line_id]))[0]?.piece_weight_gpm : null;
    res.json({ job: jobOut(j, pack, buf), product: p.code ? { code: p.code, name: p.name, route: p.route, widthMm: p.width_mm, packaging: p.packaging, pieceWeightGpm: p.piece_weight_gpm, runRateMpm: p.run_rate_mpm, boxQty: p.box_qty, setup: p.setup || {}, unit: p.unit, pieceLenCm: p.piece_len_cm === null ? null : Number(p.piece_len_cm) } : null,
      setup: { fields: SETUP_FIELDS[j.dept] || [], resultFields: SETUP_RESULT_FIELDS, values: { ...(p.setup || {}), ...(j.setup || {}) }, by: j.setup_by, at: j.setup_at },
      runs, stops, output, rejects, checklists, prep, events, cord: cord[0] || null, cordFor: cordFor[0] || null, pieceWeightGpm: weightFor(j.piece_weight_gpm, lineGpm, p.piece_weight_gpm) });
  } catch (e) { fail(res, e); }
});

// "Can this order be made in time" in one answer, before it is booked: earliest finish if it went on the best machine now.
router.get("/quote", view, async (req, res) => {
  try {
    const code = text(req.query.product, 60), metres = num(req.query.metres); if (!code || !metres) throw bad("A product and metres are required.");
    const ctx = await loadCtx();
    const p = (await query("SELECT * FROM ax_products WHERE code = $1", [code]))[0]; if (!p) throw missing("Product");
    const rt = rateFor(ctx, code, p.run_rate_mpm, p.dept);
    const step = mainStep(ctx, p.route);
    const eligible = [...ctx.machines.values()].filter((m: any) => m.dept === p.dept && m.kind === "production" && m.status !== "down" && (!step || !step.group || m.grp === step.group));
    res.json({ product: p.code, metres, ratePerHead: r1(rt.rate * 100) / 100, rateSource: rt.source, machines: eligible.length, minutesOnOneHead: Math.round(metres / (rt.rate * (ctx.planEff / 100))) });
  } catch (e) { fail(res, e); }
});

// The same question answered by the planner itself (ax/promise.ts). Nothing is saved: the draft it makes is rolled back.
router.post("/promise", requirePerm("ax.edit"), async (req, res) => {
  try {
    const b = req.body || {}; const code = text(b.product, 60); if (!code) throw bad("Choose a product.");
    const due = b.due ? dayStr(b.due) : null; if (b.due && !due) throw bad("The due date is not a date.");
    res.json(await promiseDate(code, num(b.metres) || 0, due, actor(req)));
  } catch (e) { fail(res, e); }
});

export default router;
