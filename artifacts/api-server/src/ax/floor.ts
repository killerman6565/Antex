import { Router, type IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { requirePerm } from "./perm";
import { hashPin, verifyPin, isValidPin, pinLimiter } from "../lib/tabletPin";
import { overStopM, weightFor, rateFromStopwatch, gpmFromSample, rejectMetres, saDay, saToday, pickTarget, lineRisk, bookingCheck, badgeFrom } from "@workspace/production-calc/antex";
import { mondayOf } from "./hr";
import { loadCals } from "./calendar";
import { text, num, fail, bad, missing, int, bool, actor, event, settings, settingNum, r1, when, type Q, assertDept } from "./util";
import { specsFor } from "./quality";
import { refreshSpeeds } from "./speeds";
import { recalcDept, loadCtx, type Ctx } from "./engine";
import { assertNotHeld } from "./holds";
import { setupStarted, firstGood, openForNext, forTiles } from "./changeovers";

// The floor: what the tablet at a machine does. Large buttons, few steps. Mounted at /api/ax/floor.
// A tablet stays signed in with one shared account; the clock number and PIN only say who pressed the button (see lib/tabletPin.ts).
// Starting a job on a machine ends whatever was running on the same heads (the cutting-table pattern), so nobody has to remember to stop the old one.
const router: IRouter = Router();
const view = requirePerm("ax.view");
const floor = requirePerm("ax.floor");

// ---------------------------------------------------------------- who is at the tablet
const label = (p: any) => p.clock + " " + p.name;
router.get("/people", view, async (req, res) => {
  try { res.json(await query("SELECT clock, name, dept, shift, lang, pin_hash <> '' AS \"hasPin\" FROM ax_people WHERE active AND ($1::text = '' OR dept = $1 OR dept = '') ORDER BY name", [text(req.query.dept, 30)])); } catch (e) { fail(res, e); }
});
router.post("/login", view, async (req, res) => {
  try {
    const clock = text(req.body && req.body.clock, 12), pin = req.body && req.body.pin, badge = badgeFrom(text(req.body && req.body.badge, 300));
    if (req.body && req.body.badge) {
      const b = badge ? (await query("SELECT * FROM ax_people WHERE badge = $1 AND active", [badge]))[0] : null;
      if (!b) throw bad("That badge is not on the list. Ask your supervisor.");
      res.json({ clock: b.clock, name: b.name, label: label(b), dept: b.dept, shift: b.shift, lang: b.lang, role: b.role }); return;
    }
    const p = (await query("SELECT * FROM ax_people WHERE clock = $1 AND active", [clock]))[0];
    if (!p) throw bad("That clock number is not on the list. Ask your supervisor.");
    if (!p.pin_hash) { res.json({ needsPin: true, clock: p.clock, name: p.name }); return; }
    const key = "ax:" + p.clock; const lock = pinLimiter.lockedMinutes(key);
    if (lock > 0) throw Object.assign(new Error("Too many wrong tries. Try again in " + lock + " minute" + (lock === 1 ? "" : "s") + "."), { status: 429 });
    if (!verifyPin(pin, p.pin_hash)) { pinLimiter.fail(key); throw bad("That PIN is not right."); }
    pinLimiter.ok(key);
    res.json({ clock: p.clock, name: p.name, label: label(p), dept: p.dept, shift: p.shift, lang: p.lang, role: p.role });
  } catch (e) { fail(res, e); }
});
// The first time on a tablet a person chooses their own four digits. After that only a supervisor can reset it.
router.post("/pin", view, async (req, res) => {
  try {
    const clock = text(req.body && req.body.clock, 12), pin = req.body && req.body.pin;
    if (!isValidPin(pin)) throw bad("A PIN is exactly four digits.");
    const p = (await query("SELECT clock, pin_hash FROM ax_people WHERE clock = $1 AND active", [clock]))[0]; if (!p) throw missing("Person");
    if (p.pin_hash) throw bad("This person already has a PIN. A supervisor can reset it.");
    await query("UPDATE ax_people SET pin_hash = $2 WHERE clock = $1", [clock, hashPin(pin)]);
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
router.post("/language", view, async (req, res) => {
  try { const l = text(req.body && req.body.lang, 3); if (!["en", "af", "zu", "xh", "st"].includes(l)) throw bad("Choose a language from the list."); await query("UPDATE ax_people SET lang = $2 WHERE clock = $1", [text(req.body.clock, 12), l]); res.json({ ok: true }); } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- machine tiles
const JOBCOLS = "(SELECT round(l.qty * (1 + c.over_pct / 100))::float FROM ax_order_lines l JOIN ax_orders lo ON lo.id = l.order_id JOIN ax_customers c ON c.name = lo.customer WHERE l.id = j.line_id AND c.over_pct IS NOT NULL AND j.kind = 'main') AS \"stopAt\", j.id, j.no, j.kind, j.prep_type AS \"prepType\", j.product_code AS \"productCode\", j.product_name AS \"productName\", j.customer, j.machine, j.lane, j.heads, j.metres, j.produced_m AS \"producedM\", j.status, j.planned_start AS \"plannedStart\", j.planned_end AS \"plannedEnd\", j.due, j.setup_at AS \"setupAt\", o.no AS \"orderNo\", o.due AS \"orderDue\", CASE WHEN j.actual_start IS NOT NULL THEN j.tapes_across ELSE coalesce((SELECT pr.tapes_across FROM ax_products pr WHERE pr.code = j.product_code), 1) END AS \"tapesAcross\"";

/** One tile per machine: what it is doing now, what is stopped, what comes next. */
export async function tiles(dept: string, machine = "", ctxIn?: Ctx): Promise<any[]> {
  const ctx = ctxIn || await loadCtx(); // a caller that already loaded the context passes it, so the speed query runs once
  const mach = [...ctx.machines.values()].filter((m: any) => m.kind !== "packing" && (!dept || m.dept === dept) && (!machine || m.code === machine)).sort((a: any, b: any) => a.sort - b.sort);
  if (!mach.length) return [];
  const codes = mach.map((m: any) => m.code);
  const pack = settingNum(ctx.st, "packLeadDays", 1), buf = settingNum(ctx.st, "bufferDays", 1);
  const [jobs, stops, runs, bds, today, changing] = await Promise.all([
    query("SELECT " + JOBCOLS + " FROM ax_jobs j LEFT JOIN ax_orders o ON o.id = j.order_id WHERE j.machine = ANY($1::text[]) AND j.status IN ('planned','ready','running','stopped','draft') ORDER BY j.seq", [codes]),
    query("SELECT id, machine, scope, lane, reason, off_standard AS \"offStandard\", operator, started_at AS \"startedAt\", job_id AS \"jobId\" FROM ax_stops WHERE machine = ANY($1::text[]) AND ended_at IS NULL", [codes]),
    query("SELECT r.job_id AS \"jobId\", r.machine, r.operator, r.started_at AS \"startedAt\" FROM ax_runs r WHERE r.machine = ANY($1::text[]) AND r.ended_at IS NULL", [codes]),
    query("SELECT id, machine, failure_mode AS \"failureMode\", started_at AS \"startedAt\" FROM ax_breakdowns WHERE machine = ANY($1::text[]) AND ended_at IS NULL", [codes]),
    query("SELECT machine, coalesce(sum(metres), 0)::float AS m FROM ax_output WHERE kind = $2 AND machine = ANY($1::text[]) AND at >= (date_trunc('day', now() AT TIME ZONE 'Africa/Johannesburg') AT TIME ZONE 'Africa/Johannesburg') GROUP BY machine", [codes, "metres"]),
    forTiles(codes),
  ]);
  return mach.map((m: any) => {
    const mj = jobs.filter((j: any) => j.machine === m.code), ms = stops.filter((s: any) => s.machine === m.code), mr = runs.filter((r: any) => r.machine === m.code);
    const running = mj.filter((j: any) => j.status === "running" || j.status === "stopped").map((j: any) => ({ ...j, operator: (mr.find((r: any) => r.jobId === j.id) || {}).operator || "", since: (mr.find((r: any) => r.jobId === j.id) || {}).startedAt || null }));
    const machineStop = ms.find((s: any) => s.scope === "machine");
    const state = m.status === "down" ? "down" : machineStop ? "stopped" : running.some((j: any) => j.status === "running") ? "running" : running.length ? "paused" : "idle";
    // the same risk word the TV uses (server side, from planned finish and due date), so the tablet colour and the TV agree
    const cur = running.find((j: any) => j.status === "running") || running[0];
    const risk = cur ? lineRisk({ settled: false, packed: false, finish: cur.plannedEnd ? new Date(cur.plannedEnd) : null, due: cur.due ? String(cur.due).slice(0, 10) : cur.orderDue ? String(cur.orderDue).slice(0, 10) : null, today: saDay(new Date()) }, pack, buf) : "no_date";
    return { code: m.code, name: m.name, dept: m.dept, grp: m.grp, kind: m.kind, heads: m.heads, status: m.status, state, risk, breakdown: bds.find((b: any) => b.machine === m.code) || null, changeover: changing.get(m.code) || null, metresToday: Math.round(Number((today.find((x: any) => x.machine === m.code) || {}).m || 0)), running, stops: ms, next: mj.filter((j: any) => ["planned", "ready"].includes(j.status)).slice(0, 4) };
  });
}
router.get("/machines", view, async (req, res) => { try { res.json(await tiles(text(req.query.dept, 30))); } catch (e) { fail(res, e); } });
router.get("/machines/:code", view, async (req, res) => {
  try {
    const ctx = await loadCtx(), t = await tiles("", String(req.params.code), ctx); if (!t.length) throw missing("Machine");
    // this machine's rejects since Monday, beside the targets that apply to it (Settings, Targets)
    const m = ctx.machines.get(String(req.params.code)) as any, today = saToday(), where = { machine: m.code, group: m.grp, dept: m.dept };
    const [w] = await query("SELECT coalesce(sum(kg), 0)::float AS kg FROM ax_rejects WHERE machine = $1 AND at >= to_timestamp($2/1000.0)", [m.code, new Date(mondayOf(today) + "T00:00:00+02:00").getTime()]);
    const cap = pickTarget(ctx.targets, "reject_kg_week", where, today), pct = pickTarget(ctx.targets, "reject_pct", where, today);
    // the last three different stop reasons used on this machine, so the tablet can put them first
    const last = await query("SELECT reason FROM (SELECT reason, started_at FROM ax_stops WHERE machine = $1 ORDER BY started_at DESC LIMIT 40) x GROUP BY reason ORDER BY max(started_at) DESC LIMIT 3", [m.code]);
    res.json({ ...t[0], rejects: { weekKg: Math.round(w.kg * 100) / 100, capKg: cap?.value ?? null, targetPct: pct?.value ?? null }, lastReasons: last.map((x: any) => x.reason) });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- start, set-up, output, finish
const overlaps = (aLane: number, aHeads: number, bLane: number, bHeads: number) => aLane <= bLane + bHeads - 1 && bLane <= aLane + aHeads - 1;

router.post("/jobs/:id/start", floor, async (req, res) => {
  try {
    const b = req.body || {}; const who = text(b.operator, 80) || actor(req);
    const j = (await query("SELECT * FROM ax_jobs WHERE id = $1", [int(req.params.id)]))[0]; if (!j) throw missing("Job");
    if (["done", "cancelled"].includes(j.status)) throw bad("This job is " + j.status + ".");
    if (j.status === "running") throw bad("This job is already running.");
    const machineCode = text(b.machine, 40) || j.machine; if (!machineCode) throw bad("Choose the machine to run it on.");
    const m = (await query("SELECT * FROM ax_machines WHERE code = $1 AND active", [machineCode]))[0]; if (!m) throw missing("Machine");
    if (m.status === "down") throw bad(m.code + " is marked down.");
    if (m.dept !== j.dept) throw bad(m.code + " belongs to " + m.dept + ", not " + j.dept + ".");
    const heads = Math.max(1, Math.min(int(b.heads, Number(j.heads) || 1), Number(m.heads) || 1)); const lane = Math.max(1, Math.min(int(b.lane, Number(j.lane) || 1), Number(m.heads) - heads + 1));
    const open = (await query("SELECT id FROM ax_stops WHERE machine = $1 AND scope = 'machine' AND ended_at IS NULL", [m.code]))[0];
    if (open) throw bad(m.code + " is stopped. Restart it first, then start the job.");
    const at = when(b);
    await withTx(async (q: Q) => {
      // a job or an order on quality hold cannot be started (the reason is in the message)
      await assertNotHeld("job", j.id, "Job " + j.no, q); if (j.order_id) await assertNotHeld("order", j.order_id, "The order for " + j.no, q);
      // end what is running on the same heads
      const clash = await q("SELECT r.id, r.job_id, r.lane, r.heads FROM ax_runs r WHERE r.machine = $1 AND r.ended_at IS NULL", [m.code]);
      for (const r of clash) if (overlaps(lane, heads, Number(r.lane), Number(r.heads))) {
        await q("UPDATE ax_runs SET ended_at = greatest(started_at, $2), end_kind = 'replaced' WHERE id = $1", [r.id, at]);
        await q("UPDATE ax_jobs SET status = 'stopped', updated_at = now() WHERE id = $1 AND status = 'running'", [r.job_id]);
        await event("floor", who, "Job paused because another job started on " + m.code, { jobId: r.job_id }, q);
      }
      if (j.machine !== m.code || Number(j.lane) !== lane || Number(j.heads) !== heads) await q("UPDATE ax_jobs SET machine = $2, lane = $3, heads = $4 WHERE id = $1", [j.id, m.code, lane, heads]);
      await setupStarted(q, j, at, { machine: m.code, lane, heads }, who); // nothing to do if the set-up was already started or signed
      await q("INSERT INTO ax_runs (job_id, machine, lane, heads, operator, started_at) VALUES ($1,$2,$3,$4,$5,$6)", [j.id, m.code, lane, heads, who, at]);
      // a job that has made nothing takes the product's tapes across; one already under way keeps what it started with
      await q("UPDATE ax_jobs SET status = 'running', actual_start = coalesce(actual_start, $2), tapes_across = CASE WHEN produced_m > 0 THEN tapes_across ELSE coalesce((SELECT p.tapes_across FROM ax_products p WHERE p.code = ax_jobs.product_code), 1) END, updated_at = now() WHERE id = $1", [j.id, at]);
      await event("floor", who, "Started " + j.no + " on " + m.code + (heads > 1 ? " (" + heads + " heads)" : ""), { orderId: j.order_id, jobId: j.id }, q);
      await recalcDept(j.dept, undefined, q);
    });
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// The setter opened the set-up sheet or pressed "Start set-up": the changeover goes from waiting to setting up.
router.post("/jobs/:id/setup-start", floor, async (req, res) => {
  try {
    const b = req.body || {}; const who = text(b.operator, 80) || actor(req);
    const j = (await query("SELECT * FROM ax_jobs WHERE id = $1", [int(req.params.id)]))[0]; if (!j) throw missing("Job");
    if (["done", "cancelled"].includes(j.status)) throw bad("This job is " + j.status + ".");
    if (!j.machine) throw bad("This job is not on a machine yet.");
    const row = await withTx((q: Q) => setupStarted(q, j, when(b), { machine: j.machine, lane: Number(j.lane) || 1, heads: Number(j.heads) || 1 }, who));
    res.json({ ok: true, changeover: !!row });
  } catch (e) { fail(res, e); }
});
router.post("/changeovers/:id/reason", floor, async (req, res) => {
  try {
    const r = (await query("SELECT name FROM ax_reasons WHERE id = $1 AND kind = 'changeover' AND active", [int(req.body && req.body.reasonId)]))[0]; if (!r) throw bad("Choose a reason.");
    const u = await query("UPDATE ax_changeovers SET reason = $2 WHERE id = $1 RETURNING id", [int(req.params.id), r.name]); if (!u.length) throw missing("Changeover");
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// The set-up: values the setter records, the sample weight (grams per metre) and the stopwatch time for the first 10 metres, which sets the run speed.
router.post("/jobs/:id/setup", floor, async (req, res) => {
  try {
    const b = req.body || {}; const who = text(b.operator, 80) || actor(req);
    const j = (await query("SELECT j.*, p.run_rate_mpm AS prate, p.rate_source AS psource, p.piece_weight_gpm AS pgpm FROM ax_jobs j LEFT JOIN ax_products p ON p.code = j.product_code WHERE j.id = $1", [int(req.params.id)]))[0]; if (!j) throw missing("Job");
    const values = b.values && typeof b.values === "object" ? Object.fromEntries(Object.entries(b.values).map(([k, v]) => [text(k, 40), text(v, 200)])) : {};
    const said: string[] = [];
    const sets: string[] = ["setup = setup || $2::jsonb", "setup_by = $3", "setup_at = $4", "updated_at = now()"]; const v: unknown[] = [j.id, JSON.stringify(values), who, when(b)];
    let gpm: number | null = null, rate: number | null = null;
    const sg = num(b.sampleG), sm = num(b.sampleM);
    if (sg && sm && sg > 0 && sm > 0) { gpm = Math.round(gpmFromSample(sg, sm) * 100) / 100; v.push(gpm); sets.push("piece_weight_gpm = $" + v.length); said.push("sample " + sg + " g over " + sm + " m = " + gpm + " g per metre"); }
    const sec = num(b.stopwatchSec);
    if (sec && sec > 0) { rate = Math.round(rateFromStopwatch(sec, num(b.stopwatchM) || 10) * 100) / 100; v.push(rate); sets.push("rate_mpm = $" + v.length); v.push("stopwatch"); sets.push("rate_source = $" + v.length); said.push("first " + (num(b.stopwatchM) || 10) + " m in " + sec + " s = " + rate + " m per minute per head"); }
    await withTx(async (q: Q) => {
      await q("UPDATE ax_jobs SET " + sets.join(", ") + " WHERE id = $1", v);
      // remembered on the product so the next order for it starts with a real set-up and speed; a speed measured over several runs is never overwritten by one stopwatch
      if (j.product_code) {
        if (b.rememberSetup !== false && Object.keys(values).length) await q("UPDATE ax_products SET setup = setup || $2::jsonb, updated_at = now() WHERE code = $1", [j.product_code, JSON.stringify(values)]);
        if (rate && j.psource !== "measured") await q("UPDATE ax_products SET run_rate_mpm = $2, rate_source = 'stopwatch', updated_at = now() WHERE code = $1", [j.product_code, rate]);
        if (gpm && !j.pgpm) await q("UPDATE ax_products SET piece_weight_gpm = $2, updated_at = now() WHERE code = $1", [j.product_code, gpm]);
      }
      if (j.machine) await firstGood(q, j, when(b), { machine: j.machine, lane: Number(j.lane) || 1, heads: Number(j.heads) || 1 }, who); // signed: the machine is ready to make good product
      await event("floor", who, "Set-up recorded on " + j.no + (said.length ? ": " + said.join("; ") : ""), { orderId: j.order_id, jobId: j.id }, q);
      if (rate) await recalcDept(j.dept, undefined, q);
    });
    res.json({ ok: true, pieceWeightGpm: gpm, ratePerHead: rate });
  } catch (e) { fail(res, e); }
});

/** For a customer with an over-delivery limit: judged on the whole order line, however many jobs it was split into. Empty when there is nothing to say. */
async function customerWarning(j: any): Promise<string> {
  if (j.kind !== "main" || !j.line_id) return "";
  const r = (await query(`SELECT l.qty::float AS qty, c.over_pct::float AS pct, c.name, (SELECT coalesce(sum(x.produced_m), 0)::float FROM ax_jobs x WHERE x.line_id = l.id AND x.kind = 'main' AND x.status <> 'cancelled') AS made
    FROM ax_order_lines l JOIN ax_orders o ON o.id = l.order_id JOIN ax_customers c ON c.name = o.customer WHERE l.id = $1 AND c.over_pct IS NOT NULL`, [j.line_id]))[0];
  const stop = r ? overStopM(r.qty, r.pct) : null; if (!r || stop === null || r.made <= r.qty) return "";
  return r.made > stop ? r.name + " takes no more than " + r.pct + "% over (" + stop + " m for this order line). You are " + Math.round(r.made - stop) + " m past it. Stop now."
    : "Past the " + r.qty + " m ordered. " + r.name + " takes up to " + stop + " m for this order line.";
}

/**
 * Is this booking possible on this job? Compared with what the machine could make since the last booking (at least an hour; a whole working day for the first one, as the start may
 * be pressed late). Far more than possible is refused, somewhat more is asked about. `machineM` is metres of machine, before tapes across.
 */
async function checkPossible(j: any, machineM: number, at: Date, confirmed: boolean) {
  if (j.kind !== "main" || !(machineM > 0)) return;
  const [rateRow, run, calFor] = await Promise.all([
    query("SELECT coalesce(nullif($1::numeric, 0), nullif(p.run_rate_mpm, 0), d.default_rate)::float AS rate FROM ax_departments d LEFT JOIN ax_products p ON p.code = $2 WHERE d.key = $3", [j.rate_mpm, j.product_code, j.dept]),
    query("SELECT r.started_at, (SELECT max(o.at) FROM ax_output o WHERE o.job_id = $1 AND o.at >= r.started_at) AS last FROM ax_runs r WHERE r.job_id = $1 ORDER BY r.started_at DESC LIMIT 1", [j.id]),
    loadCals(),
  ]);
  const last = run[0] && run[0].last, since = run[0] ? Math.max(0, (at.getTime() - new Date(last || run[0].started_at).getTime()) / 60000) : 0;
  const window = Math.max(since, last ? 60 : calFor(j.dept).minutesPerDay);
  const c = bookingCheck(machineM, window, Number(rateRow[0]?.rate || 0), Number(j.heads) || 1);
  const say = "That is " + c.hours + " hours of work on this machine, booked " + (since < 90 ? Math.round(since) + " minutes" : Math.round(since / 60) + " hours") + " after the " + (last ? "last booking" : "start") + ".";
  if (c.verdict === "refuse") throw bad(say + " That cannot be right. Check the number.");
  if (c.verdict === "ask" && !confirmed) throw Object.assign(new Error(say + " Is it right?"), { status: 409, needsConfirm: true });
}

// Metres made so far. "metres" adds to the job; "total" says what the counter reads now and the difference is added; "heads" gives each head of a loom its own figure.
// With tapes across above 1 the tablet asks for metres of machine (machineMetres), and the metres made are that times the tapes.
router.post("/jobs/:id/output", floor, async (req, res) => {
  try {
    const b = req.body || {}; const who = text(b.operator, 80) || actor(req);
    const j = (await query("SELECT * FROM ax_jobs WHERE id = $1", [int(req.params.id)]))[0]; if (!j) throw missing("Job");
    if (["done", "cancelled"].includes(j.status)) throw bad("This job is " + j.status + ".");
    const at = when(b); const tapes = Math.max(1, Number(j.tapes_across) || 1); const times = bool(b.machineMetres) ? tapes : 1;
    const heads: { lane: number; metres: number }[] = (Array.isArray(b.heads) ? b.heads : []).map((h: any) => ({ lane: int(h && h.lane), metres: num(h && h.metres) || 0 })).filter((h: { lane: number; metres: number }) => h.lane > 0 && h.lane <= 200 && h.metres > 0);
    const given = heads.length ? heads.reduce((s, h) => s + h.metres, 0) : num(b.metres);
    let add = given === null ? null : given * times;
    if (b.total !== undefined && b.total !== null && b.total !== "") { const t = num(b.total); if (t === null || t < 0) throw bad("Enter the counter reading."); add = t * times - Number(j.produced_m); }
    const units = num(b.units) || 0;
    if ((add === null || add === 0) && !units) throw bad("Enter the metres made.");
    if (add !== null && add < 0 && Math.abs(add) > Number(j.produced_m)) throw bad("That is less than zero metres on the job.");
    await checkPossible(j, (add || 0) / tapes, at, bool(b.confirm));
    await withTx(async (q: Q) => {
      const rows = heads.length && !b.total ? heads.map((h) => ({ lane: h.lane as number | null, metres: h.metres * times })) : [{ lane: null, metres: add || 0 }];
      for (const r of rows) await q("INSERT INTO ax_output (job_id, machine, lane, kind, metres, units, operator, note, at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)", [j.id, j.machine, r.lane, j.kind === "prep" ? "beam" : "metres", r.metres, units, who, text(b.note, 200), at]);
      await q("UPDATE ax_jobs SET produced_m = greatest(0, produced_m + $2), updated_at = now() WHERE id = $1", [j.id, add || 0]);
      await q("UPDATE ax_runs SET metres = greatest(0, metres + $2) WHERE job_id = $1 AND ended_at IS NULL", [j.id, add || 0]);
      if (j.machine && ((add || 0) > 0 || units > 0)) await firstGood(q, j, at, { machine: j.machine, lane: Number(j.lane) || 1, heads: Number(j.heads) || 1 }, who);
    });
    const now = Number(j.produced_m) + (add || 0);
    const over = Number(j.metres) > 0 ? Math.max(0, now - Number(j.metres)) : 0;
    res.json({ ok: true, producedM: now, overM: r1(over), warn: (await customerWarning(j)) || (over > 0 ? "Past the " + Number(j.metres) + " m ordered. Stop here unless the supervisor says to carry on." : "") });
  } catch (e: any) { if (e && e.needsConfirm) { res.status(409).json({ message: e.message, needsConfirm: true }); return; } fail(res, e); }
});

// Yarn taken from the store for a job (and the warping that feeds it) and not yet given back, lot by lot, so what is left can be weighed at the finish.
const ISSUED_SQL = `SELECT t.lot_id AS "lotId", l.label, l.dye_lot AS "dyeLot", t.material_code AS code, m.name, round(-sum(t.qty), 3)::float AS "issuedKg"
  FROM ax_mat_txns t JOIN ax_jobs x ON x.id = t.job_id JOIN ax_mat_lots l ON l.id = t.lot_id LEFT JOIN ax_materials m ON m.code = t.material_code
  WHERE t.kind IN ('issue', 'return') AND coalesce(x.feeds_job, x.id) = $1 GROUP BY t.lot_id, l.label, l.dye_lot, t.material_code, m.name HAVING -sum(t.qty) > 0.0005 ORDER BY m.name, l.label`;
router.get("/jobs/:id/yarn", view, async (req, res) => {
  try {
    const j = (await query("SELECT id, kind FROM ax_jobs WHERE id = $1", [int(req.params.id)]))[0]; if (!j) throw missing("Job");
    res.json({ lots: j.kind === "main" ? await query(ISSUED_SQL, [j.id]) : [] });
  } catch (e) { fail(res, e); }
});

router.post("/jobs/:id/finish", floor, async (req, res) => {
  try {
    const b = req.body || {}; const who = text(b.operator, 80) || actor(req);
    const j = (await query("SELECT * FROM ax_jobs WHERE id = $1", [int(req.params.id)]))[0]; if (!j) throw missing("Job");
    if (["done", "cancelled"].includes(j.status)) throw bad("This job is already " + j.status + ".");
    const read = b.total === undefined || b.total === "" ? null : num(b.total);
    if (read !== null && read < 0) throw bad("Enter the final counter reading.");
    const at = when(b); const tapes = Math.max(1, Number(j.tapes_across) || 1);
    const total = read === null ? null : read * (bool(b.machineMetres) ? tapes : 1);
    if (total !== null) await checkPossible(j, (total - Number(j.produced_m)) / tapes, at, bool(b.confirm));
    const returns = (Array.isArray(b.returns) ? b.returns : []).map((x: any) => ({ lotId: int(x?.lotId), kg: num(x?.kg) })).filter((x: any) => x.kg !== null && x.kg !== 0);
    if (returns.some((x: any) => x.kg < 0)) throw bad("The yarn given back cannot be less than nothing.");
    await withTx(async (q: Q) => {
      for (const r of returns) {
        const lot = (await q("SELECT id, material_code FROM ax_mat_lots WHERE id = $1 FOR UPDATE", [r.lotId]))[0];
        const have = lot && j.kind === "main" ? ((await q(ISSUED_SQL, [j.id])) as any[]).find((x) => x.lotId === r.lotId) : null;
        if (!have) throw bad("That yarn was not issued to this job.");
        if (r.kg! > have.issuedKg + 0.0005) throw bad("Only " + have.issuedKg + " kg of " + have.label + " was issued to this job, so " + r.kg + " kg cannot come back.");
        await q("UPDATE ax_mat_lots SET qty = qty + $2, status = CASE WHEN status = 'quarantine' THEN status ELSE 'in_stock' END WHERE id = $1", [lot.id, r.kg]);
        await q("INSERT INTO ax_mat_txns (material_code, lot_id, kind, qty, job_id, order_id, machine, by, at, note) VALUES ($1,$2,'return',$3,$4,$5,$6,$7,$8,'Weighed when the job was finished')", [lot.material_code, lot.id, r.kg, j.id, j.order_id, j.machine, who, at]);
      }
      if (total !== null && total !== Number(j.produced_m)) {
        await q("INSERT INTO ax_output (job_id, machine, kind, metres, operator, note, at) VALUES ($1,$2,'metres',$3,$4,'final reading',$5)", [j.id, j.machine, total - Number(j.produced_m), who, at]);
        await q("UPDATE ax_jobs SET produced_m = $2 WHERE id = $1", [j.id, total]);
        await q("UPDATE ax_runs SET metres = greatest(0, metres + $2) WHERE job_id = $1 AND ended_at IS NULL", [j.id, total - Number(j.produced_m)]);
      }
      await q("UPDATE ax_runs SET ended_at = greatest(started_at, $2), end_kind = 'finished' WHERE job_id = $1 AND ended_at IS NULL", [j.id, at]);
      await q("UPDATE ax_stops SET ended_at = greatest(started_at, $2) WHERE job_id = $1 AND scope = 'head' AND ended_at IS NULL", [j.id, at]);
      await q("UPDATE ax_jobs SET status = 'done', actual_end = $2, updated_at = now() WHERE id = $1", [j.id, at]);
      if (j.machine) await openForNext(q, j, at, { machine: j.machine, lane: Number(j.lane) || 1, heads: Number(j.heads) || 1 });
      await refreshSpeeds([j.product_code], q);
      const r = (await q("SELECT produced_m, metres FROM ax_jobs WHERE id = $1", [j.id]))[0];
      await event("floor", who, "Finished " + j.no + ": " + Number(r.produced_m) + " m of " + Number(r.metres) + " m", { orderId: j.order_id, jobId: j.id }, q);
      await recalcDept(j.dept, undefined, q);
    });
    res.json({ ok: true });
  } catch (e: any) { if (e && e.needsConfirm) { res.status(409).json({ message: e.message, needsConfirm: true }); return; } fail(res, e); }
});

// ---------------------------------------------------------------- stops
// Press stop, choose why, the clock starts. The operator presses restart. A machine stop pauses every job on the machine; a head stop (one head of a loom or braider) only records the time.
router.post("/machines/:code/stop", floor, async (req, res) => {
  try {
    const b = req.body || {}; const who = text(b.operator, 80) || actor(req);
    const m = (await query("SELECT * FROM ax_machines WHERE code = $1", [req.params.code]))[0]; if (!m) throw missing("Machine");
    const reasonRow = b.reasonId ? (await query("SELECT * FROM ax_reasons WHERE id = $1 AND kind = 'stop' AND active", [int(b.reasonId)]))[0] : (await query("SELECT * FROM ax_reasons WHERE kind = 'stop' AND name = $1 AND active LIMIT 1", [text(b.reason, 80)]))[0];
    if (!reasonRow) throw bad("Choose a reason for the stop.");
    const scope = b.scope === "head" ? "head" : "machine"; const lane = scope === "head" ? Math.max(1, int(b.lane, 1)) : null;
    if (scope === "machine" && (await query("SELECT 1 FROM ax_stops WHERE machine = $1 AND scope = 'machine' AND ended_at IS NULL", [m.code])).length) throw bad(m.code + " is already stopped.");
    if (scope === "head" && (await query("SELECT 1 FROM ax_stops WHERE machine = $1 AND scope = 'head' AND lane = $2 AND ended_at IS NULL", [m.code, lane])).length) throw bad("Head " + lane + " on " + m.code + " is already stopped.");
    const r = await withTx(async (q: Q) => {
      const jobIds = (await q("SELECT job_id FROM ax_runs WHERE machine = $1 AND ended_at IS NULL", [m.code])).map((x: any) => x.job_id);
      const s = (await q("INSERT INTO ax_stops (machine, job_id, scope, lane, dept, reason_id, reason, off_standard, operator, note, started_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id", [m.code, jobIds[0] || null, scope, lane, m.dept, reasonRow.id, reasonRow.name, reasonRow.off_standard, who, text(b.note, 200), when(b)]))[0];
      if (scope === "machine" && jobIds.length) await q("UPDATE ax_jobs SET status = 'stopped', updated_at = now() WHERE id = ANY($1::int[]) AND status = 'running'", [jobIds]);
      await event("floor", who, m.code + (scope === "head" ? " head " + lane : "") + " stopped: " + reasonRow.name, { jobId: jobIds[0] || null }, q);
      return s;
    });
    res.status(201).json({ id: r.id, reason: reasonRow.name });
  } catch (e) { fail(res, e); }
});
router.post("/stops/:id/resume", floor, async (req, res) => {
  try {
    const who = text(req.body && req.body.operator, 80) || actor(req);
    const s = (await query("SELECT * FROM ax_stops WHERE id = $1", [int(req.params.id)]))[0]; if (!s) throw missing("Stop");
    if (s.ended_at) throw bad("That stop is already closed.");
    const mins = await withTx(async (q: Q) => {
      await q("UPDATE ax_stops SET ended_at = greatest(started_at, $2) WHERE id = $1", [s.id, when(req.body || {})]);
      if (s.scope === "machine") await q("UPDATE ax_jobs SET status = 'running', updated_at = now() WHERE status = 'stopped' AND id IN (SELECT job_id FROM ax_runs WHERE machine = $1 AND ended_at IS NULL)", [s.machine]);
      const d = (await q("SELECT extract(epoch FROM (ended_at - started_at))/60 AS m FROM ax_stops WHERE id = $1", [s.id]))[0];
      await event("floor", who, s.machine + " restarted after " + Math.round(Number(d.m)) + " min (" + s.reason + ")", { jobId: s.job_id }, q);
      return Number(d.m);
    });
    res.json({ ok: true, minutes: Math.round(mins * 10) / 10 });
  } catch (e) { fail(res, e); }
});
// Fix the reason on a stop afterwards (the operator chose the wrong one, or the supervisor re-codes "Other").
router.put("/stops/:id", floor, async (req, res) => {
  try {
    const r = (await query("SELECT * FROM ax_reasons WHERE id = $1 AND kind = 'stop'", [int(req.body && req.body.reasonId)]))[0]; if (!r) throw bad("Choose a reason.");
    const u = await query("UPDATE ax_stops SET reason_id = $2, reason = $3, off_standard = $4 WHERE id = $1 RETURNING id", [int(req.params.id), r.id, r.name, r.off_standard]);
    if (!u.length) throw missing("Stop");
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
router.post("/machines/:code/status", requirePerm("ax.plan"), async (req, res) => {
  try { const down = text(req.body && req.body.status, 5) === "down"; const m = (await query("SELECT dept FROM ax_machines WHERE code = $1", [req.params.code]))[0]; if (!m) throw missing("Machine"); await assertDept(req, m.dept); const u = await query("UPDATE ax_machines SET status = $2 WHERE code = $1 RETURNING dept", [req.params.code, down ? "down" : "ok"]); await recalcDept(u[0].dept); await event("floor", actor(req), req.params.code + " marked " + (down ? "down" : "working")); res.json({ ok: true }); } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- rejects, waste, checklists
router.post("/rejects", floor, async (req, res) => {
  try {
    const b = req.body || {}; const who = text(b.operator, 80) || actor(req);
    const kg = num(b.kg); if (!kg || kg <= 0) throw bad("Enter the weight in kilograms.");
    const reason = text(b.reason, 80); if (!reason) throw bad("Choose a reason.");
    // a packing reject names the order line; it is booked to that line's latest main job
    const jobId = b.jobId ? int(b.jobId) : b.lineId ? Number(((await query("SELECT id FROM ax_jobs WHERE line_id = $1 AND kind = 'main' AND status <> 'cancelled' ORDER BY id DESC LIMIT 1", [int(b.lineId)]))[0] || {}).id || 0) : 0;
    const j = jobId ? (await query("SELECT j.*, p.piece_weight_gpm AS pgpm, l.piece_weight_gpm AS lgpm FROM ax_jobs j LEFT JOIN ax_products p ON p.code = j.product_code LEFT JOIN ax_order_lines l ON l.id = j.line_id WHERE j.id = $1", [jobId]))[0] : null;
    if (jobId && !j) throw missing("Job");
    const gpm = j ? weightFor(j.piece_weight_gpm, j.lgpm, j.pgpm) || 0 : 0;
    const stage = b.stage === "packing" ? "packing" : "machine";
    const r = await query("INSERT INTO ax_rejects (job_id, order_id, line_id, product_code, machine, dept, stage, head, kg, metres, reason, rework, operator, note, at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id", [j ? j.id : null, j ? j.order_id : null, j ? j.line_id : null, j ? j.product_code : text(b.productCode, 60), j ? j.machine : text(b.machine, 40), j ? j.dept : text(b.dept, 30), stage, b.head ? int(b.head) : null, kg, gpm > 0 ? Math.round(rejectMetres(kg, gpm) * 10) / 10 : 0, reason, bool(b.rework), who, text(b.note, 200), when(b)]);
    await event("floor", who, (bool(b.rework) ? "Rework " : "Reject ") + kg + " kg" + (j ? " on " + j.no : "") + ": " + reason, { orderId: j ? j.order_id : null, jobId: j ? j.id : null });
    res.status(201).json({ id: r[0].id, metres: gpm > 0 ? Math.round(rejectMetres(kg, gpm) * 10) / 10 : null, note: gpm > 0 ? "" : "No weight per metre is set for this job, so the metres lost could not be worked out." });
  } catch (e) { fail(res, e); }
});
router.post("/waste", floor, async (req, res) => {
  try {
    const b = req.body || {}; const kg = num(b.kg); if (!kg || kg <= 0) throw bad("Enter the weight in kilograms.");
    if (!text(b.category)) throw bad("Choose what kind of waste it is.");
    await query("INSERT INTO ax_waste (dept, machine, job_id, category, kg, operator, note, at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [text(b.dept, 30), text(b.machine, 40), b.jobId ? int(b.jobId) : null, text(b.category, 60), kg, text(b.operator, 80) || actor(req), text(b.note, 200), when(b)]);
    res.status(201).json({ ok: true });
  } catch (e) { fail(res, e); }
});

// Checklists due on a machine now: the timed ones (like the 09:00, 12:00, 15:00 weaving gear check) that have not been answered in their slot today, and the set-up and end-of-job ones.
router.get("/checklists/due", view, async (req, res) => {
  try {
    const dept = text(req.query.dept, 30), machine = text(req.query.machine, 40); const now = new Date();
    const hhmm = new Date(now.getTime() + 2 * 3600e3).toISOString().slice(11, 16); const today = saDay(now);
    const defs = await query("SELECT code, text, scope, trigger, times, parameters, spec_name AS \"specName\" FROM ax_checklist_defs WHERE (dept = '' OR dept = $1) ORDER BY code", [dept]);
    const job = machine ? (await query("SELECT id, no, product_code AS \"productCode\", dept FROM ax_jobs WHERE machine = $1 AND status = 'running' AND kind = 'main' ORDER BY actual_start LIMIT 1", [machine]))[0] : null;
    const specs = job ? await specsFor(job) : [];
    const done = await query("SELECT def_code, slot FROM ax_checklist_entries WHERE machine = $1 AND at >= (date_trunc('day', now() AT TIME ZONE 'Africa/Johannesburg') AT TIME ZONE 'Africa/Johannesburg')", [machine]); // today's slots only: yesterday's late answer must not hide today's
    const due: any[] = [];
    for (const d of defs) {
      if (d.trigger !== "timed") continue;
      const slot = [...(d.times as string[])].filter((t) => t <= hhmm).sort().pop();
      if (!slot || done.some((x: any) => x.def_code === d.code && x.slot === slot)) continue;
      // a check that records a number: with a job running it carries its limits, and a reading taken since the slot answers it
      const sp = d.specName ? specs.find((x: any) => x.name === d.specName) : null;
      if (sp && (await query("SELECT 1 FROM ax_qc_readings WHERE spec_id = $1 AND machine = $2 AND at >= (($3::date + $4::time) AT TIME ZONE 'Africa/Johannesburg')", [sp.id, machine, today, slot])).length) continue;
      due.push({ ...d, slot, ...(sp ? { measure: { ...sp, jobId: job.id, jobNo: job.no } } : {}) });
    }
    res.json({ due, other: defs.filter((d: any) => d.trigger !== "timed"), today });
  } catch (e) { fail(res, e); }
});
router.post("/checklists/:code", floor, async (req, res) => {
  try {
    const b = req.body || {}; const d = (await query("SELECT code FROM ax_checklist_defs WHERE code = $1", [req.params.code]))[0]; if (!d) throw missing("Checklist");
    const values = b.values && typeof b.values === "object" ? Object.fromEntries(Object.entries(b.values).map(([k, v]) => [text(k, 80), text(v, 200)])) : {};
    await query("INSERT INTO ax_checklist_entries (def_code, job_id, machine, slot, operator, values, at) VALUES ($1,$2,$3,$4,$5,$6,$7)", [d.code, b.jobId ? int(b.jobId) : null, text(b.machine, 40), text(b.slot, 5), text(b.operator, 80) || actor(req), JSON.stringify(values), when(b)]);
    res.status(201).json({ ok: true });
  } catch (e) { fail(res, e); }
});

// What this operator has going: the machines they started, so a person running several machines sees just theirs.
router.get("/operator/:clock", view, async (req, res) => {
  try {
    const p = (await query("SELECT clock, name FROM ax_people WHERE clock = $1", [req.params.clock]))[0]; if (!p) throw missing("Person");
    const rows = await query("SELECT DISTINCT r.machine FROM ax_runs r WHERE r.ended_at IS NULL AND r.operator LIKE $1", [p.clock + " %"]);
    const today = await query("SELECT coalesce(sum(metres),0)::float AS m FROM ax_output WHERE operator LIKE $1 AND at > now() - interval '12 hours'", [p.clock + " %"]);
    // the machines the supervisor gave this person for today (see /care/assignments); the tablet shows these as "my machines" first
    const asg = await query("SELECT machine, shift FROM ax_assignments WHERE day = $1 AND operator = $2 ORDER BY machine", [saDay(new Date()), p.clock]);
    res.json({ clock: p.clock, name: p.name, machines: rows.map((r: any) => r.machine), assigned: asg.map((a: any) => a.machine), metresToday: r1(today[0].m) });
  } catch (e) { fail(res, e); }
});

export default router;
