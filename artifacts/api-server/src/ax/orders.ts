import { loadTargets } from "./targets";
import { Router, type IRouter } from "express";
import { createHash, randomBytes } from "node:crypto";
import { query, withTx } from "../lib/pg";
import { requirePerm } from "./perm";
import { nextDocNo } from "../lib/docNumbers";
import { lineRisk, lineSettled, overproduction, saToday, daysBetween, pickTarget, metresOfPieces, piecesOf, cordLate, cordMetres, saDay, addDays, orderSummary, type SummaryOrder } from "@workspace/production-calc/antex";
import { refreshClosed, closeShortPct } from "./close";
import { refreshSpeeds } from "./speeds";
import { allPlaces, balances } from "./places";
import { CORD_JOBS, makeCordJob, followCord, cordFollowsDue, cancelCords, spread } from "./cords";
import { freshen } from "./engine";
import { text, num, fail, bad, missing, int, bool, dayStr, actor, event, assertDept, settings, settingNum, r1, type Q } from "./util";

// Orders: a customer order with lines in metres. A line goes to a department from its product's route and lands in that department's queue as a job.
// The status of an order is worked out from its lines, jobs and packed units, never typed in. Mounted at /api/ax/orders.
const router: IRouter = Router();
const view = requirePerm("ax.view");
const edit = requirePerm("ax.edit");

// One line's figures: what was made, packed, dispatched and rejected, and where it is on the boards.
const LINE_SQL = `
SELECT ol.*, o.no AS order_no, o.customer, o.due AS order_due, o.stock_order,
  coalesce((SELECT sum(j.produced_m) FROM ax_jobs j WHERE j.line_id = ol.id AND j.kind = 'main' AND j.status <> 'cancelled'), 0) AS produced,
  coalesce((SELECT sum(u.metres) FROM ax_units u WHERE u.line_id = ol.id AND u.kind = 'unit' AND u.status <> 'void'), 0) AS packed,
  coalesce((SELECT sum(s.qty) FROM ax_line_sent s WHERE s.line_id = ol.id), 0) AS dispatched,
  coalesce((SELECT sum(rj.metres) FROM ax_rejects rj WHERE rj.line_id = ol.id), 0) AS rejected,
  (SELECT count(*)::int FROM ax_jobs j WHERE j.line_id = ol.id AND j.kind = 'main' AND j.status = 'running') AS running_jobs,
  (SELECT count(*)::int FROM ax_jobs j WHERE j.line_id = ol.id AND j.kind = 'main' AND j.machine <> '' AND j.status IN ('planned','ready','stopped','draft')) AS planned_jobs,
  (SELECT count(*)::int FROM ax_jobs j WHERE j.line_id = ol.id AND j.kind = 'main' AND j.status = 'done') AS done_jobs,
  (SELECT count(*)::int FROM ax_jobs j WHERE j.line_id = ol.id AND j.kind = 'main' AND j.status <> 'cancelled') AS jobs,
  (SELECT max(j.planned_end) FROM ax_jobs j WHERE j.line_id = ol.id AND j.status IN ('planned','ready','running','stopped','draft')) AS predicted_end,
  (SELECT json_build_object('id', f.id, 'no', f.no, 'code', f.product_code, 'metres', f.metres, 'made', f.produced_m, 'status', f.status, 'due', f.due, 'end', f.planned_end)
     FROM ax_jobs f WHERE f.kind = 'main' AND f.status <> 'cancelled' AND f.feeds_job IN (SELECT j.id FROM ax_jobs j WHERE j.line_id = ol.id) ORDER BY (f.status = 'done'), f.due, f.id LIMIT 1) AS cord
FROM ax_order_lines ol JOIN ax_orders o ON o.id = ol.order_id`;

// The settings the line figures are worked out against, read once for a request.
async function lineRules() {
  const st = await settings();
  return { pack: settingNum(st, "packLeadDays", 1), buffer: settingNum(st, "bufferDays", 1), tol: closeShortPct(st), today: saToday() };
}
export type LineRules = Awaited<ReturnType<typeof lineRules>>;

export type LineView = ReturnType<typeof lineOut>;
export function lineOut(l: any, r: LineRules) {
  const ordered = Number(l.qty), packed = Number(l.packed), produced = Number(l.produced), dispatched = Number(l.dispatched);
  const done = ordered > 0 && packed >= ordered - 0.0001;
  const short = !!l.closed_short_at, settled = lineSettled(ordered, dispatched, r.tol, short);
  const stage = l.cancelled ? "cancelled" : settled ? "dispatched" : done ? "packed" : produced > 0 && l.running_jobs === 0 && Number(l.done_jobs) === Number(l.jobs) && Number(l.jobs) > 0 ? "made" : l.running_jobs > 0 ? "running" : l.planned_jobs > 0 ? "planned" : "waiting";
  const due = l.due ? String(l.due).slice(0, 10) : l.order_due ? String(l.order_due).slice(0, 10) : null;
  const finish = l.predicted_end ? new Date(l.predicted_end) : null;
  let risk = l.cancelled ? "on_track" : lineRisk({ settled, packed: stage === "packed", due, today: r.today, finish }, r.pack, r.buffer);
  // a lace cannot be made before its cord: a late cord turns the line amber while its own date still looks fine, and says why
  const cord = l.cord ? { id: l.cord.id, no: l.cord.no, productCode: l.cord.code, metres: Number(l.cord.metres), madeM: r1(Number(l.cord.made)), status: l.cord.status, due: l.cord.due ? String(l.cord.due).slice(0, 10) : null, end: l.cord.end ? saDay(new Date(l.cord.end)) : null } : null;
  const cordBehind = !!cord && !l.cancelled && !settled && stage !== "packed" && cordLate({ done: cord.status === "done", due: cord.due, end: cord.end, today: r.today });
  const cordWhy = !cordBehind ? "" : "Cord " + cord!.no + " (" + cord!.productCode + ") was needed by " + cord!.due + (cord!.end && cord!.end > cord!.due! ? " and is only planned to finish " + cord!.end : " and is not finished") + ".";
  if (cordBehind && risk !== "late") risk = "at_risk";
  const over = overproduction(ordered, Math.max(packed, produced));
  return { id: l.id, orderId: l.order_id, orderNo: l.order_no, lineNo: l.line_no, suffix: l.order_no + "-" + l.line_no + "-1", customer: l.customer, productCode: l.product_code, productName: l.product_name, dept: l.dept, qty: ordered, unit: l.unit, pieceLenCm: l.piece_len_cm === null || l.piece_len_cm === undefined ? null : Number(l.piece_len_cm), due, notes: l.notes, packaging: l.packaging, pieceWeightGpm: l.piece_weight_gpm === null ? null : Number(l.piece_weight_gpm), cancelled: l.cancelled,
    producedM: r1(produced), packedM: r1(packed), dispatchedM: r1(dispatched), rejectedM: r1(Number(l.rejected)), groupTag: l.group_tag || "", customerCode: l.customer_code || "", stage, risk, predictedEnd: finish ? finish.toISOString() : null, overM: over.overM, overPct: over.overPct, stockOrder: l.stock_order,
    closedShort: short, closedReason: l.closed_short_reason || "", cord, cordWhy, notSentM: settled && !l.cancelled ? r1(Math.max(0, ordered - dispatched)) : 0 };
}
const STAGE_RANK: Record<string, number> = { waiting: 0, planned: 1, running: 2, made: 3, packed: 4, dispatched: 5, cancelled: 6 };
export function orderStage(lines: LineView[]): string {
  const live = lines.filter((l) => l.stage !== "cancelled");
  if (!live.length) return "cancelled";
  if (live.every((l) => l.stage === "dispatched")) return "dispatched";
  if (live.every((l) => l.stage === "packed" || l.stage === "dispatched")) return "packed";
  if (live.some((l) => l.stage === "running")) return "running";
  const min = Math.min(...live.map((l) => STAGE_RANK[l.stage])), max = Math.max(...live.map((l) => STAGE_RANK[l.stage]));
  if (max >= STAGE_RANK.running || (min < STAGE_RANK.planned && max >= STAGE_RANK.planned && live.some((l) => l.stage === "made"))) return "running";
  return live.some((l) => l.stage === "planned") ? "planned" : "waiting";
}
const worstRisk = (lines: LineView[]) => lines.some((l) => l.risk === "late") ? "late" : lines.some((l) => l.risk === "at_risk") ? "at_risk" : lines.every((l) => l.risk === "no_date") ? "no_date" : "on_track";

// The customer's own code for a product: what the clerk typed, else the one on file.
async function aliasFor(q: Q, customer: string, code: string, typed: string): Promise<string> {
  if (typed) return typed;
  return ((await q("SELECT alias FROM ax_customer_codes WHERE customer = $1 AND product_code = $2 ORDER BY id LIMIT 1", [customer, code]))[0] || { alias: "" }).alias;
}

async function loadLines(orderIds: number[]): Promise<any[]> {
  if (!orderIds.length) return [];
  return query(LINE_SQL + " WHERE ol.order_id = ANY($1::int[]) ORDER BY ol.order_id, ol.line_no", [orderIds]);
}


// ---------------------------------------------------------------- the step tracker
// Every order goes through prep, main, finishing, packing and dispatch. Each step gets a state, planned and actual dates, and a late mark, so back office sees where an order is stuck.
// Prep and main come from the jobs; packing and dispatch from the packed and dispatched units. Finishing is not a job of its own: it shows only for products whose route has a finishing step, and counts as done once packing starts.
export type Step = { key: "cord" | "prep" | "setup" | "main" | "finishing" | "packing" | "dispatch"; name: string; state: "na" | "waiting" | "running" | "done"; plannedStart: string | null; plannedEnd: string | null; actualStart: string | null; actualEnd: string | null; late: boolean; why: string };
// the machine step is shown under the name of the department that runs it; "Machines" only if that is not known
const STEP_NAME: Record<string, string> = { cord: "Cord", prep: "Prep", setup: "Set-up", main: "Machines", finishing: "Finishing", packing: "Packing", dispatch: "Despatch" };
const iso = (v: any): string | null => (v ? new Date(v).toISOString() : null);

export async function stepsFor(orders: { id: number; due: string | null }[], ordered: Map<number, number>, packLead: number, finished: Set<number>): Promise<Map<number, Step[]>> {
  const ids = orders.map((o) => o.id); const out = new Map<number, Step[]>(); if (!ids.length) return out;
  const [jobs, units, gone, post] = await Promise.all([
    query("SELECT order_id, CASE WHEN kind = 'main' AND feeds_job IS NOT NULL THEN 'cord' ELSE kind END AS kind, min(due) AS due, count(*)::int AS n, count(*) FILTER (WHERE status = 'done')::int AS done, count(*) FILTER (WHERE status IN ('running','stopped'))::int AS going, min(planned_start) AS ps, max(planned_end) AS pe, min(actual_start) AS a0, max(actual_end) AS a1, count(setup_at)::int AS signed, max(setup_at) AS s1, string_agg(DISTINCT coalesce((SELECT name FROM ax_departments d WHERE d.key = j.dept), j.dept), ' and ') AS depts FROM ax_jobs j WHERE order_id = ANY($1::int[]) AND status <> 'cancelled' GROUP BY 1, 2", [ids]),
    query("SELECT order_id, min(packed_at) AS p0, max(packed_at) AS p1, coalesce(sum(metres) FILTER (WHERE kind = 'unit'), 0)::float AS packed FROM ax_units WHERE order_id = ANY($1::int[]) AND status <> 'void' GROUP BY order_id", [ids]),
    query("SELECT order_id, sum(qty)::float AS sent, min(first_at) AS d0, max(last_at) AS d1 FROM ax_line_sent WHERE order_id = ANY($1::int[]) GROUP BY order_id", [ids]),
    query("SELECT DISTINCT ol.order_id FROM ax_order_lines ol JOIN ax_products p ON p.code = ol.product_code JOIN ax_routes r ON r.key = p.route WHERE ol.order_id = ANY($1::int[]) AND NOT ol.cancelled AND r.steps @> '[{\"kind\":\"post\"}]'::jsonb", [ids]),
  ]);
  const now = Date.now(); const today = saToday();
  const J = new Map(jobs.map((r: any) => [r.order_id + ":" + r.kind, r])); const U = new Map(units.map((r: any) => [r.order_id, r])); const S = new Map(gone.map((r: any) => [r.order_id, r])); const P = new Set(post.map((r: any) => r.order_id));
  const day = (d: string | null, add: number) => (d ? new Date(Date.parse(d + "T12:00:00Z") + add * 86400000).toISOString() : null);
  for (const o of orders) {
    const ord = ordered.get(o.id) || 0; const u: any = U.get(o.id), g: any = S.get(o.id); const packed = u ? Number(u.packed) : 0, sent = g ? Number(g.sent) : 0;
    const mk = (key: Step["key"], r: any): Step => {
      const state: Step["state"] = !r ? "na" : r.done === r.n ? "done" : r.going > 0 || r.done > 0 ? "running" : "waiting";
      const pe = r ? iso(r.pe) : null;
      // a step with no planned end is late only when the whole order is already past its due date
      const late = state !== "done" && state !== "na" && (pe ? Date.parse(pe) < now : !!o.due && o.due < today);
      const lateDone = state === "done" && !!pe && !!r.a1 && new Date(r.a1).getTime() > Date.parse(pe) + 3600000;
      return { key, name: STEP_NAME[key], state, plannedStart: r ? iso(r.ps) : null, plannedEnd: pe, actualStart: r ? iso(r.a0) : null, actualEnd: state === "done" && r ? iso(r.a1) : null, late: late || lateDone, why: late ? (pe ? "Planned to finish " + pe.slice(0, 10) + " and has not" : "No finish date planned and the order is past due") : lateDone ? "Finished after its planned end" : "" };
    };
    const prep = mk("prep", J.get(o.id + ":prep")), main = mk("main", J.get(o.id + ":main"));
    const m: any = J.get(o.id + ":main"); if (m?.depts) main.name = m.depts;
    // the set-up sheet the setter signs off on the tablet before the machine runs: a check, not a queue, so it is never "late" by itself
    const signed = m ? Number(m.signed) : 0;
    const setup: Step = { key: "setup", name: STEP_NAME.setup, state: !m ? "na" : signed >= m.n ? "done" : signed > 0 ? "running" : "waiting", plannedStart: null, plannedEnd: main.plannedStart, actualStart: null, actualEnd: m && signed >= m.n ? iso(m.s1) : null, late: false,
      why: m && signed < m.n && main.state === "done" ? "No set-up sheet was signed" : m && signed < m.n && main.state === "running" ? "Running without a signed set-up sheet" : "" };
    // the cord has its own date: it is late once that has passed, or when it is only planned to finish after it
    const c: any = J.get(o.id + ":cord"); let cord: Step | null = null;
    if (c) { cord = mk("cord", c); const needed = c.due ? String(c.due).slice(0, 10) : null; cord.late = cordLate({ done: cord.state === "done", due: needed, end: cord.plannedEnd ? saDay(new Date(cord.plannedEnd)) : null, today }); cord.why = cord.late ? "Needed by " + needed + " for the next step" : ""; }
    const mainEnd = main.plannedEnd || (o.due ? day(o.due, -packLead) : null);
    const fin: Step = { key: "finishing", name: STEP_NAME.finishing, state: !P.has(o.id) ? "na" : packed > 0 ? "done" : main.state === "done" ? "running" : "waiting", plannedStart: null, plannedEnd: mainEnd, actualStart: null, actualEnd: null, late: false, why: "" };
    const over = finished.has(o.id); // sent within the tolerance, or closed short: nothing is still owed
    const packDone = over || (ord > 0 && packed >= ord - 0.0001), packPe = o.due ? day(o.due, -packLead) : main.plannedEnd ? day(main.plannedEnd.slice(0, 10), packLead) : null;
    const lastPack = u && packDone ? iso(u.p1) : null;
    const pack: Step = { key: "packing", name: STEP_NAME.packing, state: packDone ? "done" : packed > 0 ? "running" : "waiting", plannedStart: main.plannedEnd, plannedEnd: packPe, actualStart: u ? iso(u.p0) : null, actualEnd: lastPack, late: false, why: "" };
    pack.late = packDone ? !!(packPe && lastPack && Date.parse(lastPack) > Date.parse(packPe) + 86400000) : !!(packPe && Date.parse(packPe) + 86400000 < now);
    if (pack.late) pack.why = packDone ? "Packed after its planned date" : "Should have been packed by " + packPe!.slice(0, 10);
    const sentDone = over;
    const dispPe = o.due ? day(o.due, 0) : null; const lastSent = g && sentDone ? iso(g.d1) : null;
    const disp: Step = { key: "dispatch", name: STEP_NAME.dispatch, state: sentDone ? "done" : sent > 0 ? "running" : "waiting", plannedStart: null, plannedEnd: dispPe, actualStart: g ? iso(g.d0) : null, actualEnd: lastSent, late: false, why: "" };
    disp.late = sentDone ? !!(o.due && lastSent && new Date(lastSent).toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" }) > o.due) : !!(o.due && o.due < today);
    if (disp.late) disp.why = sentDone ? "Left after the due date" : "Due " + o.due + " and not fully despatched";
    out.set(o.id, cord ? [cord, prep, setup, main, fin, pack, disp] : [prep, setup, main, fin, pack, disp]);
  }
  return out;
}
/** The first step that is late and not finished: where the order is stuck. */
export const lateStepOf = (s: Step[]): Step | null => s.find((x) => x.late && x.state !== "done") || null;

// The list: filters by status, department, customer, search and late. Newest first. Closed orders (everything sent or closed short) are left out in SQL,
// so an old open order can never drop off the end of the list however many orders there are.
const OPEN_STATUSES = ["open", "waiting", "planned", "running", "made", "packed"];
/** The orders the list and the summary are worked out from. every = all that match, however many (for counting). */
async function listOrders(req: { query: Record<string, unknown> }, every = false) {
    await freshen(); // the dates the list shows are worked out from "now"
    const r = await lineRules();
    const status = text(req.query.status, 20), late = text(req.query.late) === "1", lateStep = text(req.query.lateStep, 12), dept = text(req.query.dept, 30);
    const limit = every ? Number.MAX_SAFE_INTEGER : Math.min(5000, Math.max(1, int(req.query.limit, 50))), offset = every ? 0 : Math.max(0, int(req.query.offset, 0));
    const where: string[] = ["o.status <> 'cancelled'"]; const v: unknown[] = [];
    const q = text(req.query.q, 80);
    if (q) { v.push("%" + q.replace(/[%_]/g, "") + "%"); where.push("(o.no ILIKE $" + v.length + " OR o.customer ILIKE $" + v.length + " OR o.po ILIKE $" + v.length + " OR EXISTS (SELECT 1 FROM ax_order_lines x WHERE x.order_id = o.id AND (x.product_code ILIKE $" + v.length + " OR x.product_name ILIKE $" + v.length + ")))"); }
    if (text(req.query.customer)) { v.push(text(req.query.customer, 120)); where.push("o.customer = $" + v.length); }
    if (dept) { v.push(dept); where.push("EXISTS (SELECT 1 FROM ax_order_lines x WHERE x.order_id = o.id AND x.dept = $" + v.length + " AND NOT x.cancelled)"); }
    if (late || lateStep || OPEN_STATUSES.includes(status)) where.push("o.closed_at IS NULL");
    else if (status === "dispatched") where.push("o.closed_at IS NOT NULL");
    // stage and lateness are worked out from the lines, so those filters run here on every matching open order, and the page is cut afterwards
    const filtered = late || !!lateStep || (!!status && status !== "dispatched");
    // open work: earliest due first, so what is overdue is at the top; everything else newest first
    let sql = "SELECT o.* FROM ax_orders o WHERE " + where.join(" AND ") + " ORDER BY " + (late || lateStep || OPEN_STATUSES.includes(status) ? "o.due ASC NULLS LAST, " : "") + "o.created_at DESC, o.id DESC";
    if (!filtered && !every) sql += " LIMIT " + limit + " OFFSET " + offset;
    const [orders, count] = await Promise.all([query(sql, v), filtered ? Promise.resolve(null) : query("SELECT count(*)::int AS n FROM ax_orders o WHERE " + where.join(" AND "), v)]);
    const lines = await loadLines(orders.map((o: any) => o.id));
    const by = new Map<number, LineView[]>();
    for (const l of lines) { const a = by.get(l.order_id) || []; a.push(lineOut(l, r)); by.set(l.order_id, a); }
    const allOrdered = new Map<number, number>(), finished = new Set<number>();
    for (const [id, ls] of by) { const live = ls.filter((l) => !l.cancelled); allOrdered.set(id, live.reduce((s, l) => s + l.qty, 0)); if (live.length && live.every((l) => l.stage === "dispatched")) finished.add(id); }
    const stepMap = await stepsFor(orders.map((o: any) => ({ id: o.id, due: o.due ? String(o.due).slice(0, 10) : null })), allOrdered, r.pack, finished);
    let out = orders.map((o: any) => {
      const ls = (by.get(o.id) || []).filter((l) => !dept || l.dept === dept);
      const live = ls.filter((l) => !l.cancelled);
      const stage = orderStage(ls);
      const ordered = live.reduce((s, l) => s + l.qty, 0), packed = live.reduce((s, l) => s + l.packedM, 0), produced = live.reduce((s, l) => s + l.producedM, 0);
      return { id: o.id, no: o.no, customer: o.customer, po: o.po, due: o.due ? String(o.due).slice(0, 10) : null, source: o.source, stockOrder: o.stock_order, createdAt: o.created_at, closedAt: o.closed_at, lines: ls.length, depts: [...new Set(ls.map((l) => l.dept))], stage, risk: worstRisk(live), orderedM: r1(ordered), producedM: r1(produced), packedM: r1(packed), progressPct: ordered > 0 ? Math.min(100, Math.round((packed / ordered) * 100)) : 0, overM: r1(ls.reduce((s, l) => s + l.overM, 0)), closedShort: live.some((l) => l.closedShort), notSentM: r1(live.reduce((s, l) => s + l.notSentM, 0)), steps: (stepMap.get(o.id) || []).map((x) => ({ key: x.key, state: x.state, late: x.late && x.state !== "done" })), lateStep: (lateStepOf(stepMap.get(o.id) || []) || { key: null }).key,
        // metres ordered and made in each department, for the strips on the Orders page
        ...(text(req.query.parts) === "1" ? { byDept: Object.fromEntries([...new Set(live.map((l) => l.dept))].map((d) => { const mine = live.filter((l) => l.dept === d); return [d, [r1(mine.reduce((s, l) => s + l.qty, 0)), r1(mine.reduce((s, l) => s + l.producedM, 0))]]; })) } : {}) };
    });
    if (status === "open") out = out.filter((o) => o.stage !== "dispatched" && o.stage !== "cancelled");
    else if (status && status !== "dispatched") out = out.filter((o) => o.stage === status);
    if (late) out = out.filter((o) => o.risk === "late");
    if (lateStep) out = out.filter((o) => o.lateStep === lateStep && o.stage !== "dispatched" && o.stage !== "cancelled");
    const total = count ? count[0].n : out.length;
    const page = filtered ? out.slice(offset, offset + limit) : out;
    return { rows: page, total, offset };
}
// Fields that say nothing are left out of the list, which is most of them on most orders.
const compact = <T extends Record<string, any>>(o: T) => ({
  ...Object.fromEntries(Object.entries(o).filter(([k, x]) => !(["source", "createdAt", "closedAt", "progressPct"].includes(k) || (k === "po" && x === "") || ((k === "stockOrder" || k === "closedShort") && x === false) || (k === "lateStep" && x === null) || ((k === "overM" || k === "notSentM") && x === 0)))),
  steps: (o.steps || []).map((x: { key: string; state: string; late: boolean }) => (x.late ? x : { key: x.key, state: x.state })),
});

router.get("/", view, async (req, res) => {
  try {
    const x = await listOrders(req);
    const rows = x.rows.map(compact);
    res.json(text(req.query.withTotal) === "1" ? { rows, total: x.total, offset: x.offset } : rows);
  } catch (e) { fail(res, e); }
});
// The counts behind the tiles, Home and the dashboards, so the orders themselves need not be sent to be counted. Takes the same search, department and step filters.
router.get("/summary", view, async (req, res) => {
  try {
    const q = { ...(req.query as Record<string, unknown>), status: "open" };
    const x = await listOrders({ query: q }, true);
    const since = addDays(saToday(), -6);
    const [made] = await query(`SELECT count(DISTINCT o.id)::int AS n, coalesce(sum(l.qty) FILTER (WHERE NOT l.cancelled), 0)::float AS m FROM ax_orders o LEFT JOIN ax_order_lines l ON l.order_id = o.id
      WHERE o.status <> 'cancelled' AND (o.created_at AT TIME ZONE 'Africa/Johannesburg')::date >= $1::date`, [since]);
    res.json({ ...orderSummary(x.rows as SummaryOrder[], saToday()), created7: { n: made.n, m: r1(made.m) } });
  } catch (e) { fail(res, e); }
});
router.get("/last", view, async (req, res) => {
  try {
    const name = text(req.query.customer, 120); if (!name) throw bad("Choose a customer.");
    const o = (await query("SELECT id, no, po, created_at FROM ax_orders WHERE customer = $1 AND status <> 'cancelled' ORDER BY created_at DESC LIMIT 1", [name]))[0];
    if (!o) { res.json({ order: null, lines: [] }); return; }
    const lines = await query("SELECT l.product_code AS \"productCode\", l.product_name AS \"productName\", CASE WHEN l.piece_len_cm > 0 THEN round(l.qty * 100 / l.piece_len_cm) ELSE l.qty END AS qty, CASE WHEN l.piece_len_cm > 0 THEN 'each' ELSE l.unit END AS unit, l.dept FROM ax_order_lines l WHERE l.order_id = $1 AND NOT l.cancelled ORDER BY l.line_no", [o.id]);
    res.json({ order: { id: o.id, no: o.no, po: o.po, createdAt: o.created_at }, lines });
  } catch (e) { fail(res, e); }
});

// The products a customer orders most, so the clerk can add them with one tap. shortcut: counts every line ever, no recency weighting, fine until a customer has years of history.
router.get("/usual", view, async (req, res) => {
  try {
    const name = text(req.query.customer, 120); if (!name) throw bad("Choose a customer.");
    res.json(await query("SELECT l.product_code AS \"productCode\", max(l.product_name) AS \"productName\", max(l.dept) AS dept, count(*)::int AS orders, round(avg(CASE WHEN l.piece_len_cm > 0 THEN l.qty * 100 / l.piece_len_cm ELSE l.qty END))::float AS \"typicalQty\" FROM ax_order_lines l JOIN ax_orders o ON o.id = l.order_id WHERE o.customer = $1 AND o.status <> 'cancelled' AND NOT l.cancelled GROUP BY l.product_code ORDER BY count(*) DESC, max(o.created_at) DESC LIMIT 8", [name]));
  } catch (e) { fail(res, e); }
});

// A pasted email or Excel block becomes a draft order to confirm: product codes are recognised, quantities read, a PO and a due date looked for.
// It never creates anything: the order clerk checks the draft and saves it (and nothing here reads a mailbox; see docs/ANTEX_APP.md).
export async function parseOrderText(raw: string) {
    raw = raw.slice(0, 20000); if (!raw.trim()) throw bad("Paste the order text first.");
    const lines = raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    const po = (/\b(?:P\.?O\.?|purchase order|order no\.?|order number)\s*(?:(?:no\.?|number)\s*)?[#:]?\s*([A-Z0-9][A-Z0-9\/\-]{2,24})/i.exec(raw) || [])[1] || "";
    let due = "";
    const d1 = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(raw), d2 = /\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](20\d{2})\b/.exec(raw);
    const MON = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"], d3 = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+(20\d{2})\b/i.exec(raw);
    if (d1) due = d1[0]; else if (d2) due = d2[3] + "-" + d2[2].padStart(2, "0") + "-" + d2[1].padStart(2, "0");
    else if (d3) due = d3[3] + "-" + String(MON.indexOf(d3[2].toLowerCase()) + 1).padStart(2, "0") + "-" + d3[1].padStart(2, "0"); // shortcut: one product per line, dates as 2026-12-30, 30/12/2026 or 30 December 2026
    const customers = await query("SELECT name FROM ax_customers WHERE active");
    const lower = raw.toLowerCase();
    const cust = customers.filter((c: any) => c.name.length > 3 && lower.includes(c.name.toLowerCase())).sort((a: any, b: any) => b.name.length - a.name.length)[0];
    const out: any[] = [];
    for (const ln of lines.slice(0, 200)) {
      const tokens = ln.toUpperCase().split(/[\s,;|\t]+/).map((t) => t.replace(/^[("']+|[)"':]+$/g, "")).filter((t) => t.length >= 4);
      let prod: any = tokens.length ? (await query("SELECT code, name, dept, unit FROM ax_products WHERE live AND upper(code) = ANY($1::text[]) LIMIT 1", [tokens]))[0] : null;
      // the customer's own code for a product (Advanced: customer codes) is recognised too
      if (!prod && tokens.length) prod = (await query("SELECT p.code, p.name, p.dept, p.unit FROM ax_customer_codes a JOIN ax_products p ON p.code = a.product_code WHERE p.live AND upper(a.alias) = ANY($1::text[]) AND ($2 = '' OR a.customer = $2) LIMIT 1", [tokens, cust ? cust.name : ""]))[0] || null;
      let confidence = prod ? "exact" : "none"; let candidates: any[] = [];
      if (!prod) {
        const words = ln.replace(/[^A-Za-z0-9. ]/g, " ").split(/\s+/).filter((w) => w.length >= 3 && !/^\d+$/.test(w)).slice(0, 5);
        if (words.length) {
          const conds = words.map((_, i) => "(code ILIKE $" + (i + 1) + " OR name ILIKE $" + (i + 1) + ")").join(" AND ");
          candidates = await query("SELECT code, name, dept, unit FROM ax_products WHERE live AND " + conds + " ORDER BY code LIMIT 4", words.map((w) => "%" + w + "%"));
          if (candidates.length === 1) { prod = candidates[0]; confidence = "guess"; }
        }
      }
      const rest = prod ? ln.replace(new RegExp(prod.code.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), " ") : ln;
      const qm = /(\d[\d ,]*(?:\.\d+)?)\s*(?:m\b|mtr|mtrs|meter|meters|metre|metres|rolls?|pcs|pieces|each|units?)?/gi; let best: number | null = null; let mm: RegExpExecArray | null;
      while ((mm = qm.exec(rest))) { const n = Number(mm[1].replace(/[ ,]/g, "")); if (n > 0 && (best === null || /m|roll|pcs|piece|each|unit/i.test(mm[0].replace(/[\d., ]/g, "")))) best = n; }
      if (prod || candidates.length) out.push({ raw: ln, productCode: prod ? prod.code : "", productName: prod ? prod.name : "", qty: best, confidence, candidates });
    }
  return { customer: cust ? cust.name : "", po, due, lines: out, note: "This is a draft. Check every line before saving." };
}

router.post("/parse", view, async (req, res) => {
  try { res.json(await parseOrderText(String((req.body && req.body.text) || ""))); } catch (e) { fail(res, e); }
});

/** What is typed for a product (metres, or pieces when it is sold by the piece) as the metres kept on the order line. */
function sold(p: { unit: string; piece_len_cm?: unknown; code: string }, typed: number): { metres: number; lenCm: number | null } {
  if (p.unit !== "each") return { metres: typed, lenCm: null };
  const len = Number(p.piece_len_cm) || 0; if (!len) throw bad(p.code + " is sold by the piece but has no piece length. Fill it in under Settings, Products.");
  return { metres: metresOfPieces(typed, len), lenCm: len };
}

export async function makeQueueJob(q: Q, orderId: number, line: any, order: any, who: string, cordNeed?: number) {
  const no = await nextDocNo("JC", q, 4);
  const seq = Number((await q("SELECT coalesce(max(seq),0)+1 AS s FROM ax_jobs WHERE dept = $1", [line.dept]))[0].s);
  // the job holds only what this run weighs (the set-up sample). Until then the order line's weight, then the product's, is read where needed (weightFor).
  const j = await q("INSERT INTO ax_jobs (no, kind, order_id, line_id, product_code, product_name, customer, dept, metres, status, seq, due, created_by, group_tag) VALUES ($1,'main',$2,$3,$4,$5,$6,$7,$8,'queued',$9,$10,$11,$12) RETURNING id",
    [no, orderId, line.id, line.product_code, line.product_name, order.customer, line.dept, line.qty, seq, line.due || order.due, who, line.group_tag || ""]);
  const cord = await makeCordJob(q, j[0], { ...line, order_id: orderId }, order, who, cordNeed);
  return { id: j[0].id, no, cord };
}

/**
 * Cancelling something that is on a machine now never leaves a run open. The office says what happens: "stop" ends the job (done with what it made, or cancelled if it made
 * nothing); "keep" moves it, with its warping or winding job, onto a stock order so what it makes can still be packed.
 */
async function running(q: Q, where: "order_id" | "line_id", id: number) {
  return q("SELECT * FROM ax_jobs WHERE (" + where + " = $1 OR (kind = 'main' AND feeds_job IN (SELECT id FROM ax_jobs WHERE " + where + " = $1))) AND status IN ('running','stopped') ORDER BY (kind = 'main') DESC, id", [id]);
}
const askRunning = (rows: any[]) => Object.assign(new Error("Job " + rows.map((r) => r.no + " on " + r.machine).join(", ") + (rows.length === 1 ? " is" : " are") + " still on the machine. Stop it, or keep it running for stock?"), { status: 409, needsRunning: true });
async function settleRunning(q: Q, rows: any[], how: "stop" | "keep", who: string) {
  if (how === "stop") {
    const ids = rows.map((r) => r.id);
    await q("UPDATE ax_stops SET ended_at = now() WHERE job_id = ANY($1::int[]) AND ended_at IS NULL", [ids]);
    await q("UPDATE ax_jobs SET status = CASE WHEN produced_m > 0 THEN 'done' ELSE 'cancelled' END, actual_end = now(), updated_at = now() WHERE id = ANY($1::int[])", [ids]);
    await refreshSpeeds(rows.map((r) => r.product_code), q);
    return;
  }
  const st = await settings(); const customer = String(st.stockOrderCustomer || "STOCK");
  const cust = (await q("INSERT INTO ax_customers (name) VALUES ($1) ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id", [customer]))[0];
  const mains = rows.filter((r) => r.kind === "main");
  for (const j of mains) {
    const no = await nextDocNo("ORD", q, 5);
    const o = (await q("INSERT INTO ax_orders (no, customer_id, customer, source, stock_order, notes, created_by) VALUES ($1,$2,$3,'back_office',TRUE,$4,$5) RETURNING id", [no, cust.id, customer, "Job " + j.no + " kept running for stock after its order was cancelled", who]))[0];
    const l = (await q("INSERT INTO ax_order_lines (order_id, line_no, product_code, product_name, dept, qty, unit, piece_weight_gpm, piece_len_cm) VALUES ($1,1,$2,$3,$4,$5,'m',$6,(SELECT CASE WHEN unit = 'each' THEN piece_len_cm END FROM ax_products WHERE code = $2)) RETURNING id", [o.id, j.product_code, j.product_name, j.dept, j.metres, j.piece_weight_gpm]))[0];
    await q("UPDATE ax_jobs SET order_id = $2, line_id = $3, customer = $4, due = NULL, feeds_job = CASE WHEN id = $1 THEN NULL ELSE feeds_job END, updated_at = now() WHERE id = $1 OR (kind = 'prep' AND feeds_job = $1)", [j.id, o.id, l.id, customer]);
    // cord still being made for a job that is kept goes with it, so it is not cancelled with the old order
    await q("UPDATE ax_jobs SET order_id = $2, customer = $3, due = NULL, updated_at = now() WHERE status NOT IN ('done','cancelled') AND ((kind = 'main' AND feeds_job = $1) OR feeds_job IN (SELECT id FROM ax_jobs WHERE kind = 'main' AND feeds_job = $1))", [j.id, o.id, customer]);
    await event("order", who, j.no + " kept running for stock on " + no, { orderId: o.id, jobId: j.id }, q);
  }
}

router.post("/", edit, async (req, res) => {
  try {
    const b = req.body || {}; const who = actor(req);
    const stock = bool(b.stockOrder); const st = await settings();
    const customer = stock ? String(st.stockOrderCustomer || "STOCK") : text(b.customer, 120);
    if (!customer) throw bad("Choose a customer, or tick make to stock.");
    const inLines: any[] = Array.isArray(b.lines) ? b.lines : [];
    if (!inLines.length) throw bad("Add at least one line.");
    const due = dayStr(b.due);
    // a line may give the customer's own code instead of ours: turn it into our product code
    for (const l of inLines) { if (!text(l.productCode, 60) && text(l.customerCode, 60)) { const a = (await query("SELECT product_code FROM ax_customer_codes WHERE customer = $1 AND upper(alias) = upper($2)", [customer, text(l.customerCode, 60)]))[0]; if (a) l.productCode = a.product_code; } }
    const codes = inLines.map((l) => text(l.productCode, 60)); const prods = await query("SELECT code, name, dept, unit, piece_len_cm FROM ax_products WHERE code = ANY($1::text[])", [codes]);
    const pm = new Map(prods.map((p: any) => [p.code, p]));
    for (const l of inLines) { const p = pm.get(text(l.productCode, 60)); if (!p) throw bad("Product " + text(l.productCode, 60) + " is not on the list."); if (!(num(l.qty)! > 0)) throw bad("Every line needs a quantity above zero (" + p.code + ")."); }
    const po = text(b.po, 60);
    if (po && !stock && !bool(b.confirmDuplicatePo)) {
      const same = (await query("SELECT no FROM ax_orders WHERE customer = $1 AND lower(po) = lower($2) AND status <> 'cancelled' ORDER BY id DESC LIMIT 1", [customer, po]))[0];
      if (same) { res.status(409).json({ message: customer + " already has order " + same.no + " with order number " + po + ". Enter it again only if it really is a second order.", needsConfirm: true, duplicatePo: true }); return; }
    }
    const result = await withTx(async (q: Q) => {
      const cust = (await q("INSERT INTO ax_customers (name) VALUES ($1) ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id", [customer]))[0];
      const no = await nextDocNo("ORD", q, 5);
      const o = (await q("INSERT INTO ax_orders (no, customer_id, customer, po, due, source, stock_order, notes, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *", [no, cust.id, customer, text(b.po, 60), due, ["back_office", "department", "pasted"].includes(b.source) ? b.source : "back_office", stock, text(b.notes, 500), who]))[0];
      const jobs: string[] = [];
      let n = 1;
      for (const l of inLines) {
        const p = pm.get(text(l.productCode, 60)) as any;
        const ld = dayStr(l.due);
        const s = sold(p, num(l.qty)!);
        const row = (await q("INSERT INTO ax_order_lines (order_id, line_no, product_code, product_name, dept, qty, unit, due, notes, group_tag, customer_code, piece_len_cm) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *", [o.id, n++, p.code, p.name, p.dept, s.metres, "m", ld, text(l.notes, 300), text(l.groupTag, 30), await aliasFor(q, customer, p.code, text(l.customerCode, 60)), s.lenCm]))[0];
        const j = await makeQueueJob(q, o.id, row, o, who); jobs.push(j.no); if (j.cord) jobs.push(j.cord);
      }
      await event("order", who, "Order " + no + " entered with " + inLines.length + " line" + (inLines.length === 1 ? "" : "s") + " for " + customer, { orderId: o.id }, q);
      return { id: o.id, no, jobs };
    });
    res.status(201).json(result);
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- the customer's own product codes
router.get("/aliases", view, async (req, res) => {
  try {
    const c = text(req.query.customer, 120), q = text(req.query.q, 60).replace(/[%_]/g, "");
    res.json(await query("SELECT a.id, a.customer, a.product_code AS \"productCode\", a.alias, p.name AS \"productName\" FROM ax_customer_codes a LEFT JOIN ax_products p ON p.code = a.product_code WHERE ($1 = '' OR a.customer = $1) AND ($2 = '' OR a.alias ILIKE $2 || '%' OR a.product_code ILIKE $2 || '%') ORDER BY a.customer, a.alias LIMIT 300", [c, q]));
  } catch (e) { fail(res, e); }
});
// Order entry search: the customer's own codes that start with what was typed, with the product they stand for.
router.get("/aliases/search", view, async (req, res) => {
  try {
    const c = text(req.query.customer, 120), q = text(req.query.q, 60).replace(/[%_]/g, ""); if (!c || q.length < 1) { res.json([]); return; }
    res.json(await query("SELECT a.alias, p.code, p.name, p.dept, p.unit, p.piece_len_cm::float AS \"pieceLenCm\", p.packaging FROM ax_customer_codes a JOIN ax_products p ON p.code = a.product_code AND p.live WHERE a.customer = $1 AND a.alias ILIKE $2 || '%' ORDER BY a.alias LIMIT 8", [c, q]));
  } catch (e) { fail(res, e); }
});
router.post("/aliases", edit, async (req, res) => {
  try {
    const b = req.body || {}; const customer = text(b.customer, 120), code = text(b.productCode, 60), alias = text(b.alias, 60);
    if (!customer) throw bad("Choose the customer."); if (!alias) throw bad("Type the customer's own code.");
    if (!(await query("SELECT 1 FROM ax_products WHERE code = $1", [code])).length) throw bad("That product is not on the list.");
    const r = await query("INSERT INTO ax_customer_codes (customer, product_code, alias) VALUES ($1,$2,$3) ON CONFLICT (customer, alias) DO UPDATE SET product_code = EXCLUDED.product_code RETURNING id", [customer, code, alias]);
    await event("order", actor(req), "Customer code " + alias + " for " + customer + " set to product " + code);
    res.status(201).json({ id: r[0].id });
  } catch (e) { fail(res, e); }
});
router.delete("/aliases/:id", edit, async (req, res) => {
  try { const r = await query("DELETE FROM ax_customer_codes WHERE id = $1 RETURNING id", [int(req.params.id)]); if (!r.length) throw missing("Customer code"); res.json({ ok: true }); } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- delivery quote that nets finished stock, duplicate PO check, job groups
// Free finished stock of a product (packed, not given to another order): what the quote takes off before it asks the planner how long the rest takes.
router.get("/stock-check", view, async (req, res) => {
  try {
    const code = text(req.query.product, 60), metres = num(req.query.metres); if (!code || !metres || metres <= 0) throw bad("A product and metres are required.");
    const free = Number((await query("SELECT coalesce(sum(metres),0) AS m FROM ax_units WHERE kind = 'unit' AND status = 'stock' AND product_code = $1", [code]))[0].m);
    const net = Math.min(metres, free);
    const away = (await balances()).filter((a) => a.productCode === code && a.unit === "m" && a.qty > 0);
    const names = new Map((await allPlaces()).map((p) => [p.key, p.name]));
    res.json({ product: code, metres, freeM: r1(free), fromStockM: r1(net), toMakeM: r1(metres - net), away: away.map((a) => ({ place: names.get(a.warehouse) || a.warehouse, metres: a.qty })) });
  } catch (e) { fail(res, e); }
});
router.get("/duplicate", view, async (req, res) => {
  try {
    const c = text(req.query.customer, 120), po = text(req.query.po, 60); if (!c || !po) { res.json([]); return; }
    res.json(await query("SELECT id, no, created_at AS \"createdAt\" FROM ax_orders WHERE customer = $1 AND lower(po) = lower($2) AND status <> 'cancelled' ORDER BY id DESC LIMIT 5", [c, po]));
  } catch (e) { fail(res, e); }
});
// Lines that carry a group tag, so the planner can run them together. shortcut: the planner does not read the tag yet; this is the list it can use.
router.get("/groups", view, async (_req, res) => {
  try {
    res.json(await query("SELECT j.group_tag AS \"groupTag\", j.dept, j.product_code AS \"productCode\", count(*)::int AS jobs, sum(j.metres)::float AS metres, string_agg(j.no, ', ' ORDER BY j.no) AS \"jobNos\" FROM ax_jobs j WHERE j.group_tag <> '' AND j.kind = 'main' AND j.status IN ('queued','draft','planned','ready') GROUP BY j.group_tag, j.dept, j.product_code ORDER BY j.group_tag"));
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- on time in full, for each customer
// On time = the order's last dispatch left on or before its due date. In full = at least 98% of the metres ordered have left. Only orders due by today, not stock orders.
router.get("/otif", view, async (req, res) => {
  try {
    const days = Math.min(730, Math.max(7, int(req.query.days, 180))); const tol = closeShortPct(await settings());
    const rows = await query(`SELECT o.id, o.customer, o.due::text AS due, (SELECT coalesce(sum(l.qty),0) FROM ax_order_lines l WHERE l.order_id = o.id AND NOT l.cancelled)::float AS ordered,
      coalesce((SELECT sum(s.qty) FROM ax_line_sent s WHERE s.order_id = o.id),0)::float AS sent,
      (SELECT max(s.last_at) FROM ax_line_sent s WHERE s.order_id = o.id) AS last_out
      FROM ax_orders o WHERE o.status <> 'cancelled' AND NOT o.stock_order AND o.due IS NOT NULL AND o.due <= $1::date AND o.due >= $1::date - $2::int`, [saToday(), days]);
    const by = new Map<string, { customer: string; orders: number; onTime: number; inFull: number; otif: number }>();
    for (const r of rows) {
      const c = by.get(r.customer) || { customer: r.customer, orders: 0, onTime: 0, inFull: 0, otif: 0 }; by.set(r.customer, c);
      const inFull = lineSettled(r.ordered, r.sent, tol); // closed short by hand is not "in full": the metres did not arrive
      const onTime = inFull && !!r.last_out && new Date(r.last_out).toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" }) <= r.due;
      c.orders++; if (inFull) c.inFull++; if (onTime) c.onTime++; if (onTime && inFull) c.otif++;
    }
    const list = [...by.values()].map((c) => ({ ...c, otifPct: c.orders ? Math.round((c.otif / c.orders) * 100) : null })).sort((a, b) => b.orders - a.orders);
    const tot = list.reduce((s, c) => ({ orders: s.orders + c.orders, otif: s.otif + c.otif }), { orders: 0, otif: 0 });
    res.json({ days, rows: list, totalPct: tot.orders ? Math.round((tot.otif / tot.orders) * 100) : null, orders: tot.orders, target: pickTarget(await loadTargets(), "on_time_pct", {}, saToday()) });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- PO files kept with the order (small: up to about 1.5 MB each)
router.get("/:id/files", view, async (req, res) => {
  try { res.json(await query("SELECT id, name, mime, size, created_by AS \"createdBy\", created_at AS \"createdAt\" FROM ax_order_files WHERE order_id = $1 ORDER BY id", [int(req.params.id)])); } catch (e) { fail(res, e); }
});
router.post("/:id/files", edit, async (req, res) => {
  try {
    const b = req.body || {}; const name = text(b.name, 160).replace(/[\\/]/g, "_"), data = String(b.data || "").replace(/^data:[^,]*,/, "");
    if (!name) throw bad("The file has no name."); if (!data || !/^[A-Za-z0-9+/=\r\n]+$/.test(data)) throw bad("The file could not be read.");
    if (data.length > 2_000_000) throw bad("That file is too big (the limit is about 1.5 MB). Make it smaller or keep it somewhere else and note where in the order note.");
    if (!(await query("SELECT 1 FROM ax_orders WHERE id = $1", [int(req.params.id)])).length) throw missing("Order");
    const r = await query("INSERT INTO ax_order_files (order_id, name, mime, size, data, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [int(req.params.id), name, text(b.mime, 80), Math.floor(data.length * 0.75), data, actor(req)]);
    await event("order", actor(req), "File added: " + name, { orderId: int(req.params.id) });
    res.status(201).json({ id: r[0].id });
  } catch (e) { fail(res, e); }
});
router.get("/files/:fid", view, async (req, res) => {
  try {
    const f = (await query("SELECT * FROM ax_order_files WHERE id = $1", [int(req.params.fid)]))[0]; if (!f) throw missing("File");
    res.setHeader("Cache-Control", "no-store"); res.setHeader("Content-Type", "application/octet-stream"); res.setHeader("Content-Disposition", "attachment; filename=\"" + String(f.name).replace(/[^\w. -]/g, "_") + "\""); res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(Buffer.from(f.data, "base64"));
  } catch (e) { fail(res, e); }
});
router.delete("/files/:fid", edit, async (req, res) => {
  try { const r = await query("DELETE FROM ax_order_files WHERE id = $1 RETURNING order_id, name", [int(req.params.fid)]); if (!r.length) throw missing("File"); await event("order", actor(req), "File removed: " + r[0].name, { orderId: r[0].order_id }); res.json({ ok: true }); } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- customer status links (read only page for one customer's open orders)
// Same pattern as the customer portal: a long random token, only its hash is stored, it expires and can be revoked. The public page shows an allow-listed set of fields and nothing else.
const hashOf = (t: string) => createHash("sha256").update(t).digest("hex");
router.get("/links", view, async (req, res) => {
  try { res.json(await query("SELECT id, customer, label, revoked, expires_at AS \"expiresAt\", created_by AS \"createdBy\", created_at AS \"createdAt\", last_seen AS \"lastSeen\" FROM ax_customer_links WHERE ($1 = '' OR customer = $1) ORDER BY id DESC LIMIT 100", [text(req.query.customer, 120)])); } catch (e) { fail(res, e); }
});
router.post("/links", edit, async (req, res) => {
  try {
    const b = req.body || {}; const customer = text(b.customer, 120); if (!customer) throw bad("Choose the customer.");
    if (!(await query("SELECT 1 FROM ax_customers WHERE name = $1", [customer])).length) throw bad("That customer is not on the list.");
    const days = Math.min(365, Math.max(1, int(b.days, 90))); const token = randomBytes(32).toString("base64url");
    const r = await query("INSERT INTO ax_customer_links (customer, token_hash, label, expires_at, created_by) VALUES ($1,$2,$3, now() + ($4 || ' days')::interval, $5) RETURNING id, expires_at AS \"expiresAt\"", [customer, hashOf(token), text(b.label, 80), String(days), actor(req)]);
    await event("order", actor(req), "Status link made for " + customer);
    // the token is shown once: only its hash is kept
    res.status(201).json({ id: r[0].id, token, path: "/status/" + token, expiresAt: r[0].expiresAt });
  } catch (e) { fail(res, e); }
});
router.post("/links/:id/revoke", edit, async (req, res) => {
  try { const r = await query("UPDATE ax_customer_links SET revoked = TRUE WHERE id = $1 RETURNING customer", [int(req.params.id)]); if (!r.length) throw missing("Link"); await event("order", actor(req), "Status link revoked for " + r[0].customer); res.json({ ok: true }); } catch (e) { fail(res, e); }
});

const hits = new Map<string, { n: number; at: number }>();
/** The public page's data. Mounted before the sign-in gate in routes/index.ts. Read only, one customer's open orders, fields chosen here one by one. */
export const publicStatus = async (req: any, res: any) => {
  res.setHeader("Cache-Control", "no-store"); res.setHeader("Referrer-Policy", "no-referrer"); res.setHeader("X-Robots-Tag", "noindex, nofollow");
  try {
    // shortcut: a small per-address brake in memory (one server), so a link cannot be guessed by hammering; upgrade to a shared limiter if the API runs on several servers
    const ip = String(req.ip || ""), now = Date.now(); if (hits.size > 2000) for (const [k, v] of hits) if (now - v.at > 60000) hits.delete(k); const h = hits.get(ip); if (!h || now - h.at > 60000) hits.set(ip, { n: 1, at: now }); else if (++h.n > 40) { res.status(429).json({ error: "Too many tries. Wait a minute." }); return; }
    const token = String(req.params.token || ""); if (token.length < 30 || token.length > 100) { res.status(404).json({ error: "This link is not valid." }); return; }
    const l = (await query("SELECT id, customer FROM ax_customer_links WHERE token_hash = $1 AND NOT revoked AND expires_at > now()", [hashOf(token)]))[0];
    if (!l) { res.status(404).json({ error: "This link is not valid or has expired. Ask Antex for a new one." }); return; }
    await query("UPDATE ax_customer_links SET last_seen = now() WHERE id = $1", [l.id]);
    const r = await lineRules(); const pack = r.pack;
    const orders = await query("SELECT * FROM ax_orders WHERE customer = $1 AND NOT stock_order AND status <> 'cancelled' AND (closed_at IS NULL OR closed_at > now() - interval '30 days') ORDER BY due NULLS LAST, id DESC LIMIT 200", [l.customer]);
    const lines = await loadLines(orders.map((o: any) => o.id));
    const by = new Map<number, LineView[]>(); for (const x of lines) { const a = by.get(x.order_id) || []; a.push(lineOut(x, r)); by.set(x.order_id, a); }
    const out = orders.map((o: any) => {
      const ls = (by.get(o.id) || []).filter((x) => x.stage !== "cancelled"); const stage = orderStage(ls);
      const ends = ls.map((x) => x.predictedEnd).filter(Boolean) as string[]; const finish = ends.length ? ends.sort().pop()! : null;
      const due = o.due ? String(o.due).slice(0, 10) : null;
      const predicted = stage === "dispatched" || stage === "packed" ? null : finish ? new Date(Date.parse(finish) + pack * 86400000).toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" }) : null;
      const notSentM = r1(ls.reduce((s, x) => s + (x.closedShort ? x.notSentM : 0), 0));
      return { no: o.no, po: o.po, due, stage, predictedDelivery: predicted, late: ls.some((x) => x.risk === "late"), notSentM,
        orderedM: r1(ls.reduce((s, x) => s + x.qty, 0)), packedM: r1(ls.reduce((s, x) => s + x.packedM, 0)), dispatchedM: r1(ls.reduce((s, x) => s + x.dispatchedM, 0)),
        lines: ls.map((x) => ({ product: x.customerCode || x.productCode, description: x.productName, orderedM: x.qty, packedM: x.packedM, dispatchedM: x.dispatchedM, notSentM: x.closedShort ? x.notSentM : 0 })) };
    }).filter((o: any) => o.stage !== "dispatched" || o.notSentM > 0);
    res.json({ customer: l.customer, asAt: new Date().toISOString(), orders: out });
  } catch (e) { res.status(500).json({ error: "The page is unavailable. Try again shortly." }); }
};

router.get("/:id", view, async (req, res) => {
  try {
    const r = await lineRules();
    const o = (await query("SELECT * FROM ax_orders WHERE id = $1", [int(req.params.id)]))[0]; if (!o) throw missing("Order");
    const lines = (await loadLines([o.id])).map((l) => lineOut(l, r));
    const [jobs, units, rejects, events] = await Promise.all([
      query("SELECT id, no, kind, prep_type AS \"prepType\", line_id AS \"lineId\", dept, machine, status, metres, produced_m AS \"producedM\", planned_start AS \"plannedStart\", planned_end AS \"plannedEnd\", actual_start AS \"actualStart\", actual_end AS \"actualEnd\" FROM ax_jobs WHERE order_id = $1 AND status <> 'cancelled' ORDER BY kind, seq", [o.id]),
      query("SELECT id, label, kind, line_id AS \"lineId\", product_code AS \"productCode\", packaging, metres, gross_g AS \"grossG\", net_g AS \"netG\", status, location, packer, packed_at AS \"packedAt\", dispatch_id AS \"dispatchId\" FROM ax_units WHERE order_id = $1 AND status <> 'void' ORDER BY id", [o.id]),
      query("SELECT stage, reason, sum(kg)::float AS kg, sum(metres)::float AS metres FROM ax_rejects WHERE order_id = $1 GROUP BY stage, reason ORDER BY 3 DESC", [o.id]),
      query("SELECT at, kind, who, text FROM ax_events WHERE order_id = $1 ORDER BY at DESC LIMIT 100", [o.id]),
    ]);
    const live = lines.filter((l) => l.stage !== "cancelled");
    const finished = new Set(live.length && live.every((l) => l.stage === "dispatched") ? [o.id] : []);
    res.json({ id: o.id, no: o.no, customer: o.customer, po: o.po, due: o.due ? String(o.due).slice(0, 10) : null, source: o.source, stockOrder: o.stock_order, notes: o.notes, createdBy: o.created_by, createdAt: o.created_at, status: o.status,
      stage: orderStage(lines), risk: worstRisk(live), steps: (await stepsFor([{ id: o.id, due: o.due ? String(o.due).slice(0, 10) : null }], new Map([[o.id, live.reduce((s, l) => s + l.qty, 0)]]), r.pack, finished)).get(o.id) || [], closedAt: o.closed_at, closeReason: o.close_reason, lines, jobs, units, rejects, events, daysToDue: o.due ? daysBetween(saToday(), String(o.due).slice(0, 10)) : null });
  } catch (e) { fail(res, e); }
});

router.put("/:id", edit, async (req, res) => {
  try {
    const b = req.body || {}; const who = actor(req);
    const o = (await query("SELECT * FROM ax_orders WHERE id = $1", [int(req.params.id)]))[0]; if (!o) throw missing("Order");
    const sets: string[] = []; const v: unknown[] = [o.id]; const said: string[] = [];
    const put = (col: string, val: unknown, say: string) => { v.push(val); sets.push(col + " = $" + v.length); said.push(say); };
    if ("po" in b && text(b.po, 60) !== o.po) put("po", text(b.po, 60), "PO changed to " + text(b.po, 60));
    if ("due" in b && dayStr(b.due) !== (o.due ? String(o.due).slice(0, 10) : null)) { put("due", dayStr(b.due), "Due date changed to " + (dayStr(b.due) || "none")); }
    if ("notes" in b) put("notes", text(b.notes, 500), "Notes changed");
    if (b.cancel === true) {
      const packed = Number((await query("SELECT count(*)::int AS n FROM ax_units WHERE order_id = $1 AND status <> 'void'", [o.id]))[0].n);
      if (packed) throw bad("This order already has packed stock. Void or move the units first.");
      put("status", "cancelled", "Order cancelled");
    }
    const how = b.running === "stop" || b.running === "keep" ? b.running : null;
    if (b.cancel === true && !how) { const on = await running((t, p) => query(t, p as unknown[]), "order_id", o.id); if (on.length) throw askRunning(on); }
    if (!sets.length) throw bad("Nothing to change.");
    await withTx(async (q: Q) => { // one step: a cancel must not leave the order live with its jobs already cancelled, or the other way round
      if (b.cancel === true) {
        const on = await running(q, "order_id", o.id);
        if (on.length) { if (!how) throw askRunning(on); await settleRunning(q, on, how, who); }
        await q("UPDATE ax_jobs SET status = 'cancelled', updated_at = now() WHERE order_id = $1 AND status NOT IN ('running','stopped','done')", [o.id]);
        await q("UPDATE ax_order_lines SET cancelled = TRUE WHERE order_id = $1", [o.id]);
      }
      await q("UPDATE ax_orders SET " + sets.join(", ") + ", updated_at = now() WHERE id = $1", v);
      if ("due" in b) { await q("UPDATE ax_jobs SET due = $2, updated_at = now() WHERE order_id = $1 AND status NOT IN ('done','cancelled') AND line_id IN (SELECT id FROM ax_order_lines WHERE order_id = $1 AND due IS NULL)", [o.id, dayStr(b.due)]); await cordFollowsDue(q, (await q("SELECT id FROM ax_order_lines WHERE order_id = $1 AND due IS NULL", [o.id])).map((x: any) => x.id)); }
      await event("order", who, said.join(". "), { orderId: o.id }, q);
    });
    res.json({ ok: true });
  } catch (e: any) { if (e && e.needsRunning) { res.status(409).json({ message: e.message, needsRunning: true }); return; } fail(res, e); }
});

router.post("/:id/lines", edit, async (req, res) => {
  try {
    const b = req.body || {}; const who = actor(req);
    const o = (await query("SELECT * FROM ax_orders WHERE id = $1", [int(req.params.id)]))[0]; if (!o) throw missing("Order");
    const p = (await query("SELECT code, name, dept, unit, piece_len_cm FROM ax_products WHERE code = $1", [text(b.productCode, 60)]))[0]; if (!p) throw bad("That product is not on the list.");
    if (!(num(b.qty)! > 0)) throw bad("A quantity above zero is required.");
    const r = await withTx(async (q: Q) => {
      const n = Number((await q("SELECT coalesce(max(line_no),0)+1 AS n FROM ax_order_lines WHERE order_id = $1", [o.id]))[0].n);
      const s = sold(p, num(b.qty)!);
      const row = (await q("INSERT INTO ax_order_lines (order_id, line_no, product_code, product_name, dept, qty, unit, due, notes, group_tag, customer_code, piece_len_cm) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *", [o.id, n, p.code, p.name, p.dept, s.metres, "m", dayStr(b.due), text(b.notes, 300), text(b.groupTag, 30), await aliasFor(q, o.customer, p.code, text(b.customerCode, 60)), s.lenCm]))[0];
      const j = await makeQueueJob(q, o.id, row, { ...o, due: o.due }, who);
      await refreshClosed(q, [o.id]);
      await event("order", who, "Line " + n + " added: " + p.code + ", " + num(b.qty) + (s.lenCm ? " pieces" : " m"), { orderId: o.id, jobId: j.id }, q);
      return { id: row.id, job: j.no };
    });
    res.status(201).json(r);
  } catch (e) { fail(res, e); }
});

// Changing a line. The quantity change is the one back office makes most (the customer changes the order): a job that has not started follows it at once,
// a job that has started keeps its metres and the change is written in the history so the floor and the office see the same story.
router.put("/lines/:id", edit, async (req, res) => {
  try {
    const b = req.body || {}; const who = actor(req);
    const l = (await query("SELECT l.*, o.no AS order_no FROM ax_order_lines l JOIN ax_orders o ON o.id = l.order_id WHERE l.id = $1", [int(req.params.id)]))[0]; if (!l) throw missing("Line");
    await assertDept(req, l.dept);
    const sets: string[] = []; const v: unknown[] = [l.id]; const said: string[] = [];
    const put = (col: string, val: unknown) => { v.push(val); sets.push(col + " = $" + v.length); };
    let newQty: number | null = null;
    // a line sold by the piece is changed in pieces, and kept in metres of cord
    if ("qty" in b) { const typed = num(b.qty); if (typed === null || typed <= 0) throw bad("A quantity above zero is required."); const len = Number(l.piece_len_cm) || 0; newQty = len ? metresOfPieces(typed, len) : typed; if (newQty !== Number(l.qty)) { put("qty", newQty); said.push("Quantity changed from " + (len ? piecesOf(Number(l.qty), len) + " pieces" : Number(l.qty)) + " to " + typed + (len ? " pieces" : "")); } }
    if ("due" in b) { put("due", dayStr(b.due)); said.push("Due date " + (dayStr(b.due) || "cleared")); }
    if ("notes" in b) put("notes", text(b.notes, 300));
    if ("packaging" in b) put("packaging", text(b.packaging, 30));
    if ("pieceWeightGpm" in b) { put("piece_weight_gpm", num(b.pieceWeightGpm)); said.push("Piece weight set to " + num(b.pieceWeightGpm) + " g per metre"); }
    if (b.cancelled === true) {
      const packed = Number((await query("SELECT count(*)::int AS n FROM ax_units WHERE line_id = $1 AND status <> 'void'", [l.id]))[0].n);
      if (packed) throw bad("This line already has packed stock.");
      put("cancelled", true); said.push("Line cancelled");
    }
    const how = b.running === "stop" || b.running === "keep" ? b.running : null;
    if (b.cancelled === true && !how) { const on = await running((t, p) => query(t, p as unknown[]), "line_id", l.id); if (on.length) throw askRunning(on); }
    if (!sets.length) throw bad("Nothing to change.");
    await withTx(async (q: Q) => { // the line, its jobs and the history line are written together or not at all
      if (b.cancelled === true) {
        const on = await running(q, "line_id", l.id);
        if (on.length) { if (!how) throw askRunning(on); await settleRunning(q, on, how, who); }
        await cancelCords(q, [l.id]);
        await q("UPDATE ax_jobs SET status = 'cancelled', updated_at = now() WHERE line_id = $1 AND status NOT IN ('running','stopped','done')", [l.id]);
      }
      await q("UPDATE ax_order_lines SET " + sets.join(", ") + " WHERE id = $1", v);
      if (newQty !== null && newQty !== Number(l.qty)) {
        const jobs = await q("SELECT id, status, metres::float AS metres FROM ax_jobs WHERE line_id = $1 AND kind = 'main' AND status <> 'cancelled' ORDER BY id", [l.id]);
        if (jobs.some((j: any) => ["running", "stopped", "done"].includes(j.status))) said.push("A job on this line has already started, so its metres were not changed: the department decides");
        else if (jobs.length) { await spread(q, jobs, newQty); said.push("Not started yet, so the job followed"); if (await followCord(q, l.id, l.product_code, newQty)) said.push("So did its cord job"); }
      }
      if ("due" in b) { await q("UPDATE ax_jobs SET due = $2, updated_at = now() WHERE line_id = $1 AND status NOT IN ('done','cancelled')", [l.id, dayStr(b.due)]); await cordFollowsDue(q, [l.id]); }
      await refreshClosed(q, [l.order_id]);
      await event("order", who, "Line " + l.line_no + " (" + l.product_code + "): " + said.join(". "), { orderId: l.order_id }, q);
    });
    res.json({ ok: true });
  } catch (e: any) { if (e && e.needsRunning) { res.status(409).json({ message: e.message, needsRunning: true }); return; } fail(res, e); }
});

// ---------------------------------------------------------------- close short, and reopen
// "We are not sending the rest": each line or the whole order, with a reason. Work that has not started is cancelled; work that has started counts as done with what it made.
router.post("/:id/close-short", edit, async (req, res) => {
  try {
    const b = req.body || {}; const who = actor(req); const why = text(b.reason, 200); if (!why) throw bad("Say why the rest is not being sent.");
    const o = (await query("SELECT * FROM ax_orders WHERE id = $1 AND status <> 'cancelled'", [int(req.params.id)]))[0]; if (!o) throw missing("Order");
    const r = await lineRules(); const only = int(b.lineId) || 0;
    const open = (await loadLines([o.id])).map((l) => lineOut(l, r)).filter((l) => !l.cancelled && l.stage !== "dispatched" && (!only || l.id === only));
    if (!open.length) throw bad(only ? "That line is already finished." : "Everything on this order has been sent already.");
    for (const l of open) await assertDept(req, l.dept);
    const running = await query("SELECT no, machine FROM ax_jobs WHERE (line_id = ANY($1::int[]) OR (" + CORD_JOBS + ")) AND status = 'running'", [open.map((l) => l.id)]);
    if (running.length) throw bad("Job " + running[0].no + " is still running on " + running[0].machine + ". Finish or stop it on the tablet first.");
    await withTx(async (q: Q) => {
      const ids = open.map((l) => l.id);
      await q("UPDATE ax_jobs SET status = 'done', actual_end = coalesce(actual_end, now()), updated_at = now() WHERE (line_id = ANY($1::int[]) OR (" + CORD_JOBS + ")) AND status NOT IN ('done','cancelled') AND produced_m > 0", [ids]);
      await cancelCords(q, ids);
      await q("UPDATE ax_jobs SET status = 'cancelled', updated_at = now() WHERE line_id = ANY($1::int[]) AND status NOT IN ('done','cancelled')", [ids]);
      await q("UPDATE ax_order_lines SET closed_short_at = now(), closed_short_reason = $2 WHERE id = ANY($1::int[])", [ids, why]);
      await refreshSpeeds(open.map((l) => l.productCode), q);
      await refreshClosed(q, [o.id]);
      await q("UPDATE ax_orders SET close_reason = $2, updated_at = now() WHERE id = $1", [o.id, why]);
      await event("order", who, "Closed short (" + open.map((l) => "line " + l.lineNo + ": " + r1(Math.max(0, l.qty - l.dispatchedM)) + " " + l.unit + " not sent").join(", ") + "). " + why, { orderId: o.id }, q);
    });
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// Closing by mistake is undone here: the line is open again, and what still has to be made goes back into the department's queue.
router.post("/lines/:id/reopen", edit, async (req, res) => {
  try {
    const who = actor(req);
    const l = (await query("SELECT l.*, o.no AS order_no FROM ax_order_lines l JOIN ax_orders o ON o.id = l.order_id WHERE l.id = $1", [int(req.params.id)]))[0]; if (!l) throw missing("Line");
    if (!l.closed_short_at) throw bad("That line is not closed short.");
    await assertDept(req, l.dept);
    const o = (await query("SELECT * FROM ax_orders WHERE id = $1", [l.order_id]))[0];
    await withTx(async (q: Q) => {
      await q("UPDATE ax_order_lines SET closed_short_at = NULL, closed_short_reason = '' WHERE id = $1", [l.id]);
      const made = Number((await q("SELECT coalesce(sum(produced_m), 0)::float AS m FROM ax_jobs WHERE line_id = $1 AND kind = 'main' AND status <> 'cancelled'", [l.id]))[0].m);
      const going = (await q("SELECT 1 FROM ax_jobs WHERE line_id = $1 AND kind = 'main' AND status NOT IN ('done','cancelled')", [l.id])).length;
      const left = Number(l.qty) - made;
      if (!going && left > 0.5) {
        // cord made for the first run and not yet used is used first
        const cordMade = Number((await q("SELECT coalesce(sum(produced_m), 0)::float AS m FROM ax_jobs WHERE " + CORD_JOBS + " AND status <> 'cancelled'", [[l.id]]))[0].m);
        const per = Number((await q("SELECT made_from_per_m::float AS per FROM ax_products WHERE code = $1", [l.product_code]))[0]?.per) || 1;
        const spare = Math.max(0, cordMade - cordMetres(made, per));
        await makeQueueJob(q, l.order_id, { ...l, qty: left }, o, who, Math.max(0, cordMetres(left, per) - spare));
      }
      await refreshClosed(q, [l.order_id]);
      await event("order", who, "Line " + l.line_no + " (" + l.product_code + ") reopened", { orderId: l.order_id }, q);
    });
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

export default router;
