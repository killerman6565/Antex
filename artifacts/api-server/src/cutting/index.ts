import { Router, type IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { audit } from "../lib/audit";
import { jobsDb } from "../lib/jobsDb.js";
import { requirementsFor } from "../purchasing/requirements";
import { createTrimRequisition } from "../trims/index";
import { recomputeOrderTotals } from "../om/jobs";
import { factoryRate } from "../costing/rate";
import { saToday, text, num, fail, bad, missing, type Q } from "../purchasing/util";

// Cutting: the cut sheet (the cutting job, JC-0001) as a first-class document linked to a job. Made from a job's bill of materials and unit breakdown, fabric
// issued by the existing Issue by cut sheet screen, trims requisitioned when it is issued, lays recorded by roll, units cut by colour and size, recuts with a
// reason and a cost, closed with a reconciliation (the existing close), and rolled up into the job's units. Mounted at /api/cutting.
const router: IRouter = Router();
const view = requirePerm("cutting.view");
const edit = requirePerm("cutting.edit");
const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const actor = (req: any) => text(req.body && req.body.by, 80) || "Demo user";

async function sheet(id: number) {
  const job = await jobsDb.getById(id);
  if (!job) throw missing("Cut sheet");
  const row = (await query("SELECT order_id, units, to_char(cutting_started,'YYYY-MM-DD\"T\"HH24:MI') AS started, to_char(cutting_finished,'YYYY-MM-DD\"T\"HH24:MI') AS finished, cutter, requisition_id FROM cut_sheets WHERE id = $1", [id]))[0] || {};
  return { job, row };
}

// ---- list and board ----

const FABRIC_READY = (job: any) => (job.lines || []).length > 0 && (job.lines || []).every((l: any) => (l.issued || []).length > 0);

router.get("/sheets", view, async (req, res) => {
  try {
    const status = text(req.query.status, 20).toUpperCase();
    const jobs = (await jobsDb.getAll()).filter((j) => !status || j.status === status);
    const rows = await query("SELECT c.id, c.order_id, c.requisition_id, to_char(c.cutting_started,'YYYY-MM-DD') AS started, c.cutting_started AS started_at, c.cutting_finished AS finished_at, c.cutter AS cutter_name, c.expected_minutes AS exp_min, o.client AS cust, o.style_name, o.delivery_date, o.order_no AS o_no, (SELECT COALESCE(SUM(cut),0) FROM cut_sheet_units u WHERE u.cut_sheet_id = c.id) AS cut, (SELECT COALESCE(SUM(ordered),0) FROM cut_sheet_units u WHERE u.cut_sheet_id = c.id) AS ordered, r.status AS req_status FROM cut_sheets c LEFT JOIN orders o ON o.id = c.order_id LEFT JOIN requisitions r ON r.id = c.requisition_id");
    const by = new Map(rows.map((r) => [Number(r.id), r]));
    res.json(jobs.map((j) => {
      const r: any = by.get(Number(j.id)) || {};
      return { id: Number(j.id), jobNo: j.jobNo, orderNo: j.orderNo, orderId: r.order_id || null, customer: j.customer || r.cust || "", style: r.style_name || j.patternStyle || "", due: j.deliveryDate || r.delivery_date || "", status: j.status, unitsRequired: j.unitsRequired, unitsCut: Number(r.cut || 0), plannedMetres: j.plannedMetres || 0, issuedMetres: j.issuedMetres || 0, usedMetres: j.actualMetresUsed ?? null, fabricIssued: FABRIC_READY(j), trims: r.requisition_id ? r.req_status : "none", started: r.started || "",
      // Added for the cutting tablet: when cutting started and finished, who cuts, and the laying clock (laying is its own job, kept on the cut sheet record).
      startedAt: r.started_at ? new Date(r.started_at).toISOString() : null, finishedAt: r.finished_at ? new Date(r.finished_at).toISOString() : null, cutter: r.cutter_name || "", expectedMinutes: r.exp_min === null || r.exp_min === undefined ? null : Number(r.exp_min),
      layRunning: j.layRunning === true, layStartedAt: j.layStartedAt || null, layer: j.layer || "", layMinutes: Number(j.layMinutes) || 0 };
    }));
  } catch (e) { fail(res, e); }
});

// Today's work: open cut sheets in the order the jobs start sewing (the plan bar's start day, else the delivery date), with fabric and trims ready or not.
router.get("/board", view, async (_req, res) => {
  try {
    const jobs = (await jobsDb.getAll()).filter((j) => j.status !== "CLOSED");
    const meta = await query("SELECT c.id, c.order_id, c.requisition_id, r.status AS req_status, (SELECT min(p.start_day) FROM robot_order_plan p WHERE p.order_id = c.order_id::text AND p.status <> 'cancelled') AS start_day, o.delivery_date, o.client AS cust, o.style_name FROM cut_sheets c LEFT JOIN orders o ON o.id = c.order_id LEFT JOIN requisitions r ON r.id = c.requisition_id");
    const by = new Map(meta.map((m) => [Number(m.id), m]));
    const rows = jobs.map((j) => {
      const m: any = by.get(Number(j.id)) || {};
      const trimsReady = !m.requisition_id || ["picked", "closed"].includes(m.req_status);
      return { id: Number(j.id), jobNo: j.jobNo, orderNo: j.orderNo, customer: j.customer || m.cust || "", style: m.style_name || j.patternStyle || "", units: j.unitsRequired, status: j.status, startDay: m.start_day || "", due: j.deliveryDate || m.delivery_date || "", fabricReady: FABRIC_READY(j), trimsReady, trimsStatus: m.requisition_id ? m.req_status : "no requisition", ready: FABRIC_READY(j) && trimsReady };
    }).sort((a, b) => (a.startDay || a.due || "9999").localeCompare(b.startDay || b.due || "9999"));
    res.json({ today: saToday(), rows });
  } catch (e) { fail(res, e); }
});

// ---- one cut sheet ----

router.get("/sheets/:id", view, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { job, row } = await sheet(id);
    const units = await query("SELECT * FROM cut_sheet_units WHERE cut_sheet_id = $1 ORDER BY order_colourway_id, size", [id]);
    const lays = await query("SELECT * FROM cut_lays WHERE cut_sheet_id = $1 ORDER BY id", [id]);
    const recuts = await query("SELECT r.*, c.name AS reason FROM recuts r LEFT JOIN reason_codes c ON c.id = r.reason_id WHERE r.cut_sheet_id = $1 ORDER BY r.id", [id]);
    const order = row.order_id ? (await query("SELECT id, order_no, client, style_name, delivery_date FROM orders WHERE id = $1", [row.order_id]))[0] : null;
    const req_ = row.requisition_id ? (await query("SELECT id, req_no, status FROM requisitions WHERE id = $1", [row.requisition_id]))[0] : null;
    const runs = await query("SELECT r.id, r.bundle_size, r.colour, (SELECT count(*)::int FROM bundles b WHERE b.run_id = r.id) AS bundles, (SELECT COALESCE(SUM(qty),0)::int FROM bundles b WHERE b.run_id = r.id) AS units FROM bundle_runs r WHERE r.cut_sheet = $1 ORDER BY r.id", [job.jobNo]).catch(() => []);
    const usedByRoll: Record<string, number> = {};
    for (const l of lays) usedByRoll[l.roll_id] = r3((usedByRoll[l.roll_id] || 0) + Number(l.metres_used));
    res.json({
      id, jobNo: job.jobNo, orderNo: job.orderNo, orderId: row.order_id || null, order, customer: job.customer, style: (order && order.style_name) || job.patternStyle || "", due: job.deliveryDate || (order && order.delivery_date) || "", status: job.status,
      unitsRequired: job.unitsRequired, plannedMetres: job.plannedMetres, theoreticalMetres: job.theoreticalMetres, issuedMetres: job.issuedMetres || 0, actualMetresUsed: job.actualMetresUsed ?? null, reconciliation: job.reconciliation || null, closedAt: job.closedAt || null,
      lines: (job.lines || []).map((l: any, i: number) => ({ index: i, type: l.type, role: l.role, rating: l.rating, requiredMetres: l.requiredMetres, theoreticalMetres: l.theoreticalMetres, markers: l.markers || [], issued: (l.issued || []).map((x: any) => ({ rollId: x.rollId, metres: x.metres, usedInLays: usedByRoll[x.rollId] || 0 })), actualMetres: l.actualMetres ?? null })),
      startedAt: row.started || null, finishedAt: row.finished || null, cutter: row.cutter || "", requisition: req_ ? { id: Number(req_.id), reqNo: req_.req_no, status: req_.status } : null,
      units: units.map((u) => ({ colourwayId: Number(u.order_colourway_id), colour: u.colour, size: u.size, ordered: u.ordered, cut: u.cut, perfects: u.perfects, rejects: u.rejects })),
      lays: lays.map((l) => ({ id: Number(l.id), marker: l.marker_label, layNo: l.lay_no, rollId: l.roll_id, metres: Number(l.metres_used), plies: l.plies, endPieceM: Number(l.end_piece_m), cutBy: l.cut_by, at: l.at })),
      layMetres: r3(lays.reduce((a, l) => a + Number(l.metres_used), 0)),
      recuts: recuts.map((r) => ({ id: Number(r.id), size: r.size, qty: r.qty, reasonId: r.reason_id, reason: r.reason || "", foundAt: r.found_at_stage, foundBy: r.found_by, fabricM: Number(r.fabric_m), minutes: Number(r.minutes), cost: Number(r.cost), rollId: r.roll_id, note: r.note, at: r.at })),
      bundleRuns: runs.map((r) => ({ id: r.id, bundleSize: r.bundle_size, colour: r.colour, bundles: r.bundles, units: r.units })),
    });
  } catch (e) { fail(res, e); }
});

// Make a cut sheet from a job: one fabric line per fabric on its bill of materials (rating and metres from the BOM x units), the unit breakdown from the job's sizes.
router.post("/sheets/from-job", edit, async (req, res) => {
  try {
    const orderId = num(req.body && req.body.orderId);
    if (orderId === null) throw bad("Choose a job.");
    const order = (await query("SELECT id, order_no, client, style_name, delivery_date FROM orders WHERE id = $1", [orderId]))[0];
    if (!order) throw missing("Job");
    if ((await query("SELECT 1 FROM cut_sheets WHERE order_id = $1 AND status <> 'CLOSED'", [orderId])).length && !(req.body && req.body.another)) throw bad("This job already has an open cut sheet. Tick \"another cut sheet\" to make a second.");
    const rq: any = await requirementsFor(orderId);
    const fabric = rq.lines.filter((l: any) => l.kind === "fabric");
    if (!fabric.length) throw bad("This job's style has no fabric on its bill of materials, so there is nothing to cut. Add one in Styles, Bill of materials.");
    const units = await query("SELECT u.order_colourway_id, c.colour, u.size, u.ordered FROM order_units u JOIN order_colourways c ON c.id = u.order_colourway_id WHERE u.order_id = $1 ORDER BY c.position, c.id, u.position, u.size", [orderId]);
    const total = units.reduce((a, u) => a + Number(u.ordered), 0);
    if (!(total > 0)) throw bad("This job has no units ordered.");
    const lines = fabric.map((l: any) => {
      const rating = r3(l.required / total);
      return { type: l.description, role: "Body", rating, theoreticalMetres: r2(l.required), markers: [], requiredMetres: r2(l.required), markerLength: 0, issued: [], actualMetres: null };
    });
    let job = await jobsDb.create({ jobNo: "", orderNo: order.order_no, orderId: String(orderId), customer: order.client, productId: "", patternStyle: order.style_name, deliveryDate: order.delivery_date || "", unitsRequired: total, lines, theoreticalMetres: r2(lines.reduce((a: number, l: any) => a + l.theoreticalMetres, 0)), plannedMetres: r2(lines.reduce((a: number, l: any) => a + l.requiredMetres, 0)), status: "DRAFT", createdBy: actor(req) });
    job = await jobsDb.update(job.id, { jobNo: "JC-" + String(job.id).padStart(4, "0") });
    await query("UPDATE cut_sheets SET order_id = $2, units = $3 WHERE id = $1", [job.id, orderId, total]);
    for (const u of units) await query("INSERT INTO cut_sheet_units (cut_sheet_id, order_colourway_id, colour, size, ordered) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING", [job.id, u.order_colourway_id, u.colour, u.size, u.ordered]);
    await audit(req, "create", "cut_sheet", job.id, null, { orderId });
    res.status(201).json({ id: Number(job.id), jobNo: job.jobNo });
  } catch (e) { fail(res, e); }
});

// Units cut by colour and size. Rolls up into the job's units (cut) and its totals straight away.
router.put("/sheets/:id/units", edit, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { row } = await sheet(id);
    const rows: any[] = Array.isArray(req.body && req.body.rows) ? req.body.rows : [];
    if (!rows.length) throw bad("Send the units to save.");
    const whole = (v: unknown, name: string) => { const n = Number(v); if (!Number.isInteger(n) || n < 0) throw bad(name + " must be a whole number, 0 or more."); return n; };
    // All rows are saved together with the roll-up: if one row is wrong nothing is saved, and the job totals always agree with the rows.
    await withTx(async (q) => {
      for (const r of rows) {
        const cut = whole(r.cut ?? 0, "Cut"), perfects = whole(r.perfects ?? 0, "Perfects"), rejects = whole(r.rejects ?? 0, "Rejects");
        if (perfects + rejects > cut) throw bad(`${r.colour || ""} ${r.size}: perfects plus rejects cannot be more than the ${cut} cut.`);
        const upd = await q("UPDATE cut_sheet_units SET cut = $4, perfects = $5, rejects = $6 WHERE cut_sheet_id = $1 AND order_colourway_id = $2 AND size = $3 RETURNING size", [id, Number(r.colourwayId || 0), text(r.size, 12), cut, perfects, rejects]);
        if (!upd.length) throw bad("There is no " + text(r.size, 12) + " row on this cut sheet.");
      }
      if (row.order_id) await rollUp(Number(row.order_id), q);
    });
    await audit(req, "units", "cut_sheet", id);
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// The job's units cut, from the cut sheets: a colour and size that has units recorded on its cut sheets takes their sum; one that has none keeps what it had
// (quantities typed on the older screens are not wiped by a cut sheet that has not recorded that size yet).
export async function rollUp(orderId: number, q: Q = query) {
  await q("UPDATE order_units ou SET cut = s.total FROM (SELECT cs.order_id, cu.order_colourway_id, cu.size, SUM(cu.cut) AS total FROM cut_sheet_units cu JOIN cut_sheets cs ON cs.id = cu.cut_sheet_id WHERE cs.order_id = $1 GROUP BY cs.order_id, cu.order_colourway_id, cu.size HAVING SUM(cu.cut) > 0) s WHERE ou.order_id = s.order_id AND ou.order_colourway_id = s.order_colourway_id AND ou.size = s.size", [orderId]);
  await recomputeOrderTotals(orderId, q);
}

// Lays: the roll must have been issued to this cut sheet, and the metres used from it cannot be more than was issued.
router.post("/sheets/:id/lays", edit, async (req, res) => {
  try {
    const id = Number(req.params.id), b = req.body || {};
    const { job } = await sheet(id);
    if (job.status === "DRAFT") throw bad("Issue the fabric to this cut sheet first (Materials, Issue by cut sheet).");
    if (job.status === "CLOSED") throw bad("This cut sheet is closed.");
    const rollId = text(b.rollId, 60);
    const issued = (job.lines || []).flatMap((l: any) => l.issued || []).find((x: any) => x.rollId === rollId);
    if (!issued) throw bad("Roll " + (rollId || "(none)") + " was not issued to this cut sheet.");
    const metres = num(b.metres), plies = num(b.plies) ?? 0, end = num(b.endPieceM) ?? 0;
    if (metres === null || metres <= 0) throw bad("Enter the metres used.");
    if (plies < 0 || !Number.isInteger(plies) || end < 0) throw bad("Plies must be a whole number and the end piece 0 or more.");
    const used = Number((await query("SELECT COALESCE(SUM(metres_used),0) AS m FROM cut_lays WHERE cut_sheet_id = $1 AND roll_id = $2", [id, rollId]))[0].m);
    if (used + metres > Number(issued.metres) + 0.005) throw bad("Roll " + rollId + " had " + issued.metres + " m issued and " + r3(used) + " m is already used in lays.");
    const lay = Number(b.layNo) > 0 ? Number(b.layNo) : Number((await query("SELECT COALESCE(MAX(lay_no),0)+1 AS n FROM cut_lays WHERE cut_sheet_id = $1", [id]))[0].n);
    const ins = await query("INSERT INTO cut_lays (cut_sheet_id, marker_label, lay_no, roll_id, metres_used, plies, end_piece_m, cut_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id", [id, text(b.marker, 20), lay, rollId, metres, plies, end, text(b.cutBy, 60) || actor(req)]);
    // A lay recorded from the tablet while laying (fromLaying) does not start the cutting clock: laying and cutting are separate jobs there.
    if (b.fromLaying !== true && !(await query("SELECT 1 FROM cut_sheets WHERE id = $1 AND cutting_started IS NOT NULL", [id])).length) await query("UPDATE cut_sheets SET cutting_started = now(), cutter = $2 WHERE id = $1", [id, text(b.cutBy, 60) || actor(req)]);
    await audit(req, "lay", "cut_sheet", id, null, { rollId, metres });
    res.status(201).json({ id: Number(ins[0].id), layNo: lay });
  } catch (e) { fail(res, e); }
});

router.delete("/sheets/:id/lays/:layId", edit, async (req, res) => {
  try {
    const { job } = await sheet(Number(req.params.id));
    if (job.status === "CLOSED") throw bad("This cut sheet is closed.");
    const r = await query("DELETE FROM cut_lays WHERE id = $1 AND cut_sheet_id = $2 RETURNING id", [Number(req.params.layId), Number(req.params.id)]);
    if (!r.length) throw missing("Lay");
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// Starting a job is the one thing the cutter is asked to do. It also ends the job that was running at the same table (the end is recorded as implied, so nobody has to remember to stop it), and
// says how long this one is expected to take. A job that is stopped by hand and ran well over is asked why; a job that is stopped by the next start is listed for the supervisor to ask.
export const OVERRUN_REASONS = ["Waiting for fabric", "Fabric problem", "Marker or pattern problem", "Machine or table problem", "Short of people", "Rework or recut", "Waiting for a table", "Other"];
async function cutSettings(): Promise<{ perUnit: number; overrunPct: number }> {
  const { getSettings } = await import("../appSettings"); const s = await getSettings();
  return { perUnit: Number(s["flow.cutMinutesPerUnit"]) || 0.5, overrunPct: Number(s["flow.overrunPct"]) || 50 };
}
router.post("/sheets/:id/start", edit, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { job, row } = await sheet(id);
    if (job.status !== "ISSUED") throw bad("Fabric must be issued before cutting starts.");
    const cutter = text(req.body && req.body.cutter, 60), station = text(req.body && req.body.stationId, 40);
    const cs = await cutSettings(); const expected = Math.round((Number(job.unitsRequired) || 0) * cs.perUnit);
    // the job that was still running at this table (or for this cutter) is ended now
    const running = await query("SELECT id, order_id FROM cut_sheets WHERE id <> $1 AND cutting_started IS NOT NULL AND cutting_finished IS NULL AND (($2 <> '' AND cut_station = $2) OR ($2 = '' AND $3 <> '' AND cutter = $3))", [id, station, cutter]);
    for (const r of running) {
      await query("UPDATE cut_sheets SET cutting_finished = now(), finish_kind = 'implied' WHERE id = $1", [r.id]);
      if (r.order_id) await query("INSERT INTO critical_path_actuals_v2 (order_id, step_key, actual_date, source) VALUES ($1,'s16',$2,'records') ON CONFLICT DO NOTHING", [String(r.order_id), saToday()]);
    }
    await query("UPDATE cut_sheets SET cutting_started = COALESCE(cutting_started, now()), cutter = COALESCE(NULLIF($2,''), cutter), cut_station = COALESCE(NULLIF($3,''), cut_station), expected_minutes = COALESCE(expected_minutes, $4) WHERE id = $1", [id, cutter, station, expected || null]);
    void row; res.json({ ok: true, expectedMinutes: expected, endedPrevious: running.length });
  } catch (e) { fail(res, e); }
});
router.post("/sheets/:id/finish", edit, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { job, row } = await sheet(id);
    if (job.status !== "ISSUED") throw bad("Only an issued cut sheet can be finished.");
    await query("UPDATE cut_sheets SET cutting_started = COALESCE(cutting_started, now()), cutting_finished = now(), finish_kind = 'tapped' WHERE id = $1", [id]);
    if (row.order_id) await query("INSERT INTO critical_path_actuals_v2 (order_id, step_key, actual_date, source) VALUES ($1,'s16',$2,'records') ON CONFLICT DO NOTHING", [String(row.order_id), saToday()]);
    await audit(req, "finish", "cut_sheet", id);
    const t = (await query("SELECT EXTRACT(EPOCH FROM (cutting_finished - cutting_started))/60 AS m, expected_minutes FROM cut_sheets WHERE id = $1", [id]))[0]; const cs = await cutSettings();
    const minutes = Math.round(Number(t.m)); const exp = t.expected_minutes === null ? null : Number(t.expected_minutes);
    res.json({ ok: true, minutes, expectedMinutes: exp, over: exp !== null && exp > 0 && minutes > exp * (1 + cs.overrunPct / 100), reasons: OVERRUN_REASONS });
  } catch (e) { fail(res, e); }
});
// Laying is its own job before cutting: start it, lay the plies (each lay is recorded by roll with its plies), stop it. The clock lives in the cut sheet's record (no new table),
// so the minutes laid add up over several stints. Cutting is started and stopped as before.
router.post("/sheets/:id/laying/start", edit, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { job } = await sheet(id);
    if (job.status !== "ISSUED") throw bad("Fabric must be issued before laying starts.");
    if (job.layRunning === true) throw bad("Laying is already running on this cut sheet.");
    const by = text(req.body && req.body.cutter, 60) || actor(req); const now = new Date().toISOString();
    await jobsDb.update(id, { layRunning: true, layStartedAt: now, layFirstAt: job.layFirstAt || now, layer: by, layStation: text(req.body && req.body.stationId, 40) });
    await audit(req, "lay-start", "cut_sheet", id);
    res.json({ ok: true, startedAt: now });
  } catch (e) { fail(res, e); }
});
router.post("/sheets/:id/laying/stop", edit, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { job } = await sheet(id);
    if (job.layRunning !== true) throw bad("Laying is not running on this cut sheet.");
    const minutes = Math.max(1, Math.round((Date.now() - new Date(job.layStartedAt).getTime()) / 60000)); const total = (Number(job.layMinutes) || 0) + minutes;
    await jobsDb.update(id, { layRunning: false, layFinishedAt: new Date().toISOString(), layMinutes: total });
    await audit(req, "lay-stop", "cut_sheet", id, null, { minutes });
    res.json({ ok: true, minutes, totalMinutes: total });
  } catch (e) { fail(res, e); }
});
router.post("/sheets/:id/reason", edit, async (req, res) => {
  try {
    const reason = text(req.body && req.body.reason, 80); if (!OVERRUN_REASONS.includes(reason)) throw bad("Choose a reason from the list.");
    const u = await query("UPDATE cut_sheets SET overrun_reason = $2 WHERE id = $1 RETURNING id", [Number(req.params.id), reason]); if (!u.length) throw missing("Cut sheet");
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
// How the cutting room is flowing: jobs started a day, how long each really took against what was expected, how many ends were implied, and the ones that ran long with no reason.
router.get("/flow", view, async (req, res) => {
  try {
    const days = Math.min(90, Math.max(1, Number(req.query.days) || 14)); const cs = await cutSettings();
    const rows = await query(`SELECT id, cut_no AS job_no, order_no, customer, data->>'patternStyle' AS style, units AS units_required, cutter, cut_station, finish_kind, overrun_reason, expected_minutes,
        to_char(cutting_started AT TIME ZONE 'Africa/Johannesburg','YYYY-MM-DD') AS day, to_char(cutting_started AT TIME ZONE 'Africa/Johannesburg','HH24:MI') AS at_start, to_char(cutting_finished AT TIME ZONE 'Africa/Johannesburg','HH24:MI') AS at_finish,
        EXTRACT(EPOCH FROM (COALESCE(cutting_finished, now()) - cutting_started))/60 AS minutes, cutting_finished IS NOT NULL AS finished
      FROM cut_sheets WHERE cutting_started >= now() - ($1::int * interval '1 day') ORDER BY cutting_started DESC`, [days]);
    const jobs = rows.map((r: any) => { const exp = r.expected_minutes === null ? null : Number(r.expected_minutes); const m = Math.round(Number(r.minutes)); const over = exp !== null && exp > 0 && m > exp * (1 + cs.overrunPct / 100);
      return { id: Number(r.id), jobNo: r.job_no, orderNo: r.order_no, customer: r.customer, style: r.style, units: Number(r.units_required) || 0, cutter: r.cutter, day: r.day, start: r.at_start, finish: r.finished ? r.at_finish : "", minutes: m, expectedMinutes: exp, finishKind: r.finish_kind, finished: !!r.finished, over, overrunReason: r.overrun_reason, needsReason: over && !r.overrun_reason && r.finished }; });
    const byDay = new Map<string, { started: number; minutes: number; finishedJobs: number }>();
    for (const j of jobs) { const d = byDay.get(j.day) || { started: 0, minutes: 0, finishedJobs: 0 }; d.started++; if (j.finished) { d.minutes += j.minutes; d.finishedJobs++; } byDay.set(j.day, d); }
    const done = jobs.filter((j) => j.finished);
    res.json({ days, expectedPerUnit: cs.perUnit, overrunPct: cs.overrunPct, reasons: OVERRUN_REASONS, jobs: jobs.slice(0, 60),
      perDay: Array.from(byDay.entries()).sort().map(([day, d]) => ({ day, started: d.started, avgMinutes: d.finishedJobs ? Math.round(d.minutes / d.finishedJobs) : null })),
      summary: { started: jobs.length, running: jobs.filter((j) => !j.finished).length, avgMinutes: done.length ? Math.round(done.reduce((a, j) => a + j.minutes, 0) / done.length) : null, impliedEnds: done.filter((j) => j.finishKind === "implied").length, overExpected: done.filter((j) => j.over).length, overNoReason: done.filter((j) => j.needsReason).length } });
  } catch (e) { fail(res, e); }
});

// Hooks the older screens call: when fabric is issued (trims are requisitioned, the job's "cut sheet issued" step is ticked) and when a cut sheet is closed.
export async function afterCutSheetIssued(job: any): Promise<void> {
  try {
    const row = (await query("SELECT order_id, requisition_id FROM cut_sheets WHERE id = $1", [Number(job.id)]))[0];
    let orderId = row && row.order_id ? Number(row.order_id) : null;
    if (orderId === null && job.orderId && /^\d+$/.test(String(job.orderId))) { orderId = Number(job.orderId); await query("UPDATE cut_sheets SET order_id = $2 WHERE id = $1", [Number(job.id), orderId]); }
    if (orderId === null) return;
    await query("INSERT INTO critical_path_actuals_v2 (order_id, step_key, actual_date) VALUES ($1,'cutissue',$2) ON CONFLICT DO NOTHING", [String(orderId), saToday()]);
    if (!row || !row.requisition_id) {
      try {
        const r = await createTrimRequisition({ fromJob: true, orderId, toLocation: "Cutting room", notes: "Made when " + job.jobNo + " was issued" }, "System", Number(job.id));
        await query("UPDATE cut_sheets SET requisition_id = $2 WHERE id = $1", [Number(job.id), r.id]);
      } catch { /* no trims on the bill of materials: nothing to requisition */ }
    }
  } catch (e: any) { console.error("[cutting] after issue:", e.message); }
}
export async function afterCutSheetClosed(job: any): Promise<void> {
  try {
    const row = (await query("SELECT order_id FROM cut_sheets WHERE id = $1", [Number(job.id)]))[0];
    if (row && row.order_id) await rollUp(Number(row.order_id));
  } catch (e: any) { console.error("[cutting] after close:", e.message); }
}

router.post("/sheets/:id/issue-trims", edit, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { row } = await sheet(id);
    if (!row.order_id) throw bad("This cut sheet is not linked to a job, so there is no bill of materials to take the trims from.");
    if (row.requisition_id) throw bad("A trims requisition has already been made for this cut sheet.");
    const r = await createTrimRequisition({ fromJob: true, orderId: Number(row.order_id), allowancePct: req.body && req.body.allowancePct, toLocation: "Cutting room" }, actor(req), id);
    await query("UPDATE cut_sheets SET requisition_id = $2 WHERE id = $1", [id, r.id]);
    await audit(req, "requisition", "cut_sheet", id);
    res.status(201).json({ requisitionId: r.id, skipped: r.skipped });
  } catch (e) { fail(res, e); }
});

// ---- bundles from the cut sheet ----
// One bundle run per colour from the units cut (or ordered if none are recorded yet), using the bundles module's own tables.
router.post("/sheets/:id/bundles", edit, async (req, res) => {
  try {
    const id = Number(req.params.id), b = req.body || {};
    const { job, row } = await sheet(id);
    const bundleSize = b.bundleSize === undefined || b.bundleSize === "" ? 10 : Number(b.bundleSize);
    if (!Number.isInteger(bundleSize) || bundleSize < 1 || bundleSize > 500) throw bad("Bundle size must be a whole number from 1 to 500.");
    const units = await query("SELECT colour, size, ordered, cut FROM cut_sheet_units WHERE cut_sheet_id = $1 ORDER BY order_colourway_id, size", [id]);
    if (!units.length) throw bad("This cut sheet has no unit breakdown.");
    const useCut = units.some((u) => u.cut > 0);
    const byColour = new Map<string, { size: string; qty: number }[]>();
    for (const u of units) { const q = useCut ? u.cut : u.ordered; if (q > 0) byColour.set(u.colour, [...(byColour.get(u.colour) || []), { size: u.size, qty: q }]); }
    if (!byColour.size) throw bad("Nothing has been cut yet, and no units are ordered.");
    const { getPool } = await import("../lib/pg");
    const { initBundles, makeBundles } = await import("../robot/bundles");
    const pool = getPool();
    await initBundles(pool);
    // The runs are made in one transaction with the "already made" check inside it (behind a lock on the cut sheet), so a half failure leaves nothing behind and a double click makes one set.
    const made: any[] = await withTx(async (q) => {
      await q("SELECT id FROM cut_sheets WHERE id = $1 FOR UPDATE", [id]);
      if ((await q("SELECT 1 FROM bundle_runs WHERE cut_sheet = $1", [job.jobNo])).length && !b.another) throw bad("Bundles have already been made for this cut sheet.");
      const out: any[] = [];
      for (const [colour, sizes] of byColour) {
        const defs = makeBundles(sizes, bundleSize);
        const ins = await q("INSERT INTO bundle_runs (style, cut_sheet, customer, colour, order_no, bundle_size, sizes, created_at, created_by, line_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'') RETURNING id", [job.patternStyle || row.style || "Style", job.jobNo, job.customer || "", colour, job.orderNo || "", bundleSize, JSON.stringify(sizes), new Date().toISOString(), actor(req)]);
        const runId = ins[0].id;
        const values: any[] = [];
        const rowsSql = defs.map((d, i) => { values.push(runId, d.no, d.size, d.qty); return "($" + (i * 4 + 1) + ",$" + (i * 4 + 2) + ",$" + (i * 4 + 3) + ",$" + (i * 4 + 4) + ")"; });
        if (rowsSql.length) await q("INSERT INTO bundles (run_id, no, size, qty) VALUES " + rowsSql.join(","), values);
        out.push({ runId, colour, bundles: defs.length });
      }
      return out;
    });
    await audit(req, "bundles", "cut_sheet", id, null, { runs: made.length });
    res.status(201).json({ runs: made, basis: useCut ? "units cut" : "units ordered" });
  } catch (e) { fail(res, e); }
});

// ---- recuts ----

const recutOut = (r: any) => ({ id: Number(r.id), cutSheetId: r.cut_sheet_id === null ? null : Number(r.cut_sheet_id), jobNo: r.cut_no || "", orderNo: r.order_no || "", size: r.size, qty: r.qty, reasonId: r.reason_id, reason: r.reason || "", foundAt: r.found_at_stage, foundBy: r.found_by, fabricM: Number(r.fabric_m), minutes: Number(r.minutes), cost: Number(r.cost), rollId: r.roll_id, note: r.note, at: r.at });

router.get("/recuts", view, async (req, res) => {
  try {
    const from = text(req.query.from, 10) || "0001-01-01", to = text(req.query.to, 10) || "9999-12-31";
    const rows = await query("SELECT r.*, c.name AS reason, cs.cut_no, cs.order_no FROM recuts r LEFT JOIN reason_codes c ON c.id = r.reason_id LEFT JOIN cut_sheets cs ON cs.id = r.cut_sheet_id WHERE r.at::date >= $1::date AND r.at::date <= $2::date ORDER BY r.id DESC LIMIT 500", [from, to]);
    const byReason: Record<string, { qty: number; cost: number; count: number }> = {};
    for (const r of rows) { const k = r.reason || "Unknown"; const x = (byReason[k] ||= { qty: 0, cost: 0, count: 0 }); x.qty += r.qty; x.cost += Number(r.cost); x.count++; }
    res.json({ rows: rows.map(recutOut), byReason: Object.entries(byReason).map(([reason, v]) => ({ reason, qty: v.qty, count: v.count, cost: r2(v.cost) })).sort((a, b) => b.cost - a.cost), totalCost: r2(rows.reduce((a, r) => a + Number(r.cost), 0)), totalQty: rows.reduce((a, r) => a + r.qty, 0) });
  } catch (e) { fail(res, e); }
});

// A recut: garments cut again. The cost is the fabric (metres at the roll's cost) plus the minutes at the rate given (default R1.20 a minute, the factory's labour rate can be set per recut).
router.post("/recuts", edit, async (req, res) => {
  try {
    const b = req.body || {};
    const sheetId = num(b.cutSheetId);
    let orderId: number | null = null;
    if (sheetId !== null) { const { row } = await sheet(sheetId); orderId = row.order_id ? Number(row.order_id) : null; }
    else orderId = num(b.orderId);
    const qty = Number(b.qty);
    if (!Number.isInteger(qty) || qty < 1) throw bad("Enter how many garments are being cut again (a whole number, 1 or more).");
    const reasonId = text(b.reasonId, 40);
    const reason = (await query("SELECT id, code FROM reason_codes WHERE id = $1 AND kind = 'recut' AND active", [reasonId]))[0];
    if (!reason) throw bad("Choose a reason.");
    if (reason.code === "OTHER" && !text(b.note, 300)) throw bad("\"Other\" needs a note saying what happened.");
    const stage = text(b.foundAt, 20) || "cutting";
    if (!["cutting", "sewing", "examining"].includes(stage)) throw bad("Found at must be cutting, sewing or examining.");
    const fabricM = num(b.fabricM) ?? 0, minutes = num(b.minutes) ?? 0;
    if (fabricM < 0 || minutes < 0) throw bad("Metres and minutes cannot be negative.");
    const rollId = text(b.rollId, 60);
    let cost = num(b.cost);
    if (b.cost !== undefined && b.cost !== null && b.cost !== "" && cost === null) throw bad("The cost must be a number.");
    if (cost !== null && cost < 0) throw bad("The cost cannot be negative.");
    const given = num(b.ratePerMinute);
    if (given !== null && given < 0) throw bad("The rate per minute cannot be negative.");
    if (cost === null) {
      const roll = rollId ? (await query("SELECT COALESCE((data->>'cost')::numeric, 0) AS cost FROM rolls WHERE roll_id = $1", [rollId]))[0] : null;
      const perM = roll ? Number(roll.cost) : 0;
      // The labour rate is the factory minute rate from Costing (the one place it is worked out); R1.20 only if that cannot be read.
      let rate = given;
      if (rate === null) { try { const f = await factoryRate(); rate = Number.isFinite(f.rate) && f.rate > 0 ? f.rate : 1.2; } catch { rate = 1.2; } }
      cost = r2(fabricM * perM + minutes * rate);
    }
    const ins = await query("INSERT INTO recuts (cut_sheet_id, order_id, size, qty, reason_id, found_at_stage, found_by, fabric_m, minutes, cost, roll_id, note, photo_path) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id", [sheetId, orderId, text(b.size, 12), qty, reasonId, stage, text(b.foundBy, 60) || actor(req), fabricM, minutes, cost, rollId, text(b.note, 300), text(b.photoPath, 300)]);
    await audit(req, "create", "recut", ins[0].id);
    res.status(201).json({ id: Number(ins[0].id), cost });
  } catch (e) { fail(res, e); }
});

router.delete("/recuts/:id", edit, async (req, res) => {
  try {
    const r = await query("DELETE FROM recuts WHERE id = $1 RETURNING id", [Number(req.params.id)]);
    if (!r.length) throw missing("Recut");
    await audit(req, "delete", "recut", r[0].id);
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// ---- bundles waiting for a line, and fabric utilisation ----

router.get("/wip", view, async (_req, res) => {
  try {
    const { getPool } = await import("../lib/pg");
    const { initBundles } = await import("../robot/bundles");
    await initBundles(getPool());
    const rows = await query("SELECT r.id AS run_id, r.cut_sheet, r.style, r.customer, r.colour, r.order_no, r.created_at, count(b.no)::int AS bundles, COALESCE(SUM(b.qty),0)::int AS units FROM bundle_runs r JOIN bundles b ON b.run_id = r.id WHERE b.on_line = '' GROUP BY r.id ORDER BY r.created_at");
    const now = Date.now();
    res.json({ rows: rows.map((r) => { const days = Math.max(0, Math.floor((now - new Date(r.created_at).getTime()) / 86400000)); return { runId: r.run_id, cutSheet: r.cut_sheet, style: r.style, customer: r.customer, colour: r.colour, orderNo: r.order_no, waitingBundles: r.bundles, waitingUnits: r.units, ageDays: days, band: days <= 2 ? "0-2 days" : days <= 5 ? "3-5 days" : "over 5 days" }; }), totalUnits: rows.reduce((a, r) => a + r.units, 0) });
  } catch (e) { fail(res, e); }
});

// Metres used per garment against the rating (BOM) for closed cut sheets, by style, with the rand value of any over-use at the roll cost.
router.get("/reports/utilisation", view, async (_req, res) => {
  try {
    const jobs = (await jobsDb.getAll()).filter((j) => j.status === "CLOSED" && j.actualMetresUsed > 0);
    const out: any[] = [];
    for (const j of jobs) {
      const cut = Number((await query("SELECT COALESCE(SUM(cut),0) AS c FROM cut_sheet_units WHERE cut_sheet_id = $1", [Number(j.id)]))[0].c) || Number(j.actualUnitsCut) || 0;
      const rolls = (j.lines || []).flatMap((l: any) => (l.issued || []).map((x: any) => x.rollId));
      const cost = rolls.length ? Number((await query("SELECT COALESCE(AVG(NULLIF((data->>'cost')::numeric,0)),0) AS c FROM rolls WHERE roll_id = ANY($1::text[])", [rolls]))[0].c) : 0;
      const planned = Number(j.plannedMetres) || 0, used = Number(j.actualMetresUsed);
      out.push({ id: Number(j.id), jobNo: j.jobNo, orderNo: j.orderNo, customer: j.customer, style: j.patternStyle, unitsCut: cut, plannedMetres: planned, usedMetres: used, perGarmentPlanned: cut && planned ? r3(planned / (j.unitsRequired || cut)) : null, perGarmentActual: cut ? r3(used / cut) : null, overUsePct: planned ? r2(((used - planned) / planned) * 100) : null, overUseValue: planned && cost ? r2((used - planned) * cost) : null, unaccounted: j.reconciliation ? j.reconciliation.unaccounted : null });
    }
    const totalValue = r2(out.reduce((a, x) => a + (x.overUseValue || 0), 0));
    res.json({ rows: out, totalOverUseValue: totalValue });
  } catch (e) { fail(res, e); }
});

export default router;
