import { loadTargets } from "./targets";
import { pickTarget } from "@workspace/production-calc/antex";
import { Router, type IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { nextDocNo } from "../lib/docNumbers";
import { text, num, fail, bad, missing, int, bool, actor, event, dayStr, mustText, saToday, r1, type Q } from "./util";
import { activeHold, type HoldKind } from "./holds";

// Quality and traceability. Trace a code back to order, job, machine, operator and yarn lot; hold and release; numeric in-process checks;
// incoming inspection and dye lot; non-conformance and corrective action; customer complaints. Mounted at /api/ax/quality.
// Holds are read by other areas through ax/holds.ts. A held raw material lot is also set to 'quarantine' so the existing issue refuses it.
const router: IRouter = Router();
const ROOT = ["yarn", "set-up", "machine", "operator", "method", "material"];
const view = requirePerm("ax.view");
const floor = requirePerm("ax.floor");
const stock = requirePerm("ax.stock");
const edit = requirePerm("ax.edit");
const plan = requirePerm("ax.plan");

type Target = { kind: HoldKind; id: number; label: string; orderId: number | null; jobId: number | null };

/** A scanned or typed code: unit or box label (AX), raw material lot label (RM) or lot number, job card (JC), order (SO or the order number). */
async function resolve(raw: unknown, q: Q = (s, p) => query(s, p as unknown[])): Promise<Target> {
  const c = text(raw, 60).toUpperCase(); if (!c) throw bad("Scan or type a code.");
  const u = (await q("SELECT id, label, order_id, job_id FROM ax_units WHERE upper(label) = $1", [c]))[0];
  if (u) return { kind: "unit", id: u.id, label: u.label, orderId: u.order_id, jobId: u.job_id };
  const l = (await q("SELECT id, label FROM ax_mat_lots WHERE upper(label) = $1 OR upper(lot) = $1 OR upper(dye_lot) = $1 ORDER BY (upper(label) = $1) DESC, id DESC LIMIT 1", [c]))[0];
  if (l) return { kind: "lot", id: l.id, label: l.label, orderId: null, jobId: null };
  const j = (await q("SELECT id, no, order_id FROM ax_jobs WHERE upper(no) = $1", [c]))[0];
  if (j) return { kind: "job", id: j.id, label: j.no, orderId: j.order_id, jobId: j.id };
  const o = (await q("SELECT id, no FROM ax_orders WHERE upper(no) = $1 OR upper(po) = $1 ORDER BY (upper(no) = $1) DESC, id DESC LIMIT 1", [c]))[0];
  if (o) return { kind: "order", id: o.id, label: o.no, orderId: o.id, jobId: null };
  throw missing("Nothing with the code " + c);
}

// ------------------------------------------------------------------ trace
router.get("/trace/:code", view, async (req, res) => {
  try {
    const t = await resolve(req.params.code);
    let lineIds: number[] = [], jobIds: number[] = [], unitIds: number[] = [], lotIds: number[] = [], orderIds: number[] = [];
    let subject: any = { kind: t.kind, label: t.label };
    if (t.kind === "unit") {
      const u = (await query("SELECT * FROM ax_units WHERE id = $1", [t.id]))[0]; subject = { kind: "unit", label: u.label, unitKind: u.kind, productCode: u.product_code, productName: u.product_name, metres: Number(u.metres), status: u.status, packedAt: u.packed_at, packer: u.packer, location: u.location };
      const kids = u.kind === "box" ? await query("SELECT id, line_id, job_id FROM ax_units WHERE parent_id = $1", [u.id]) : [];
      unitIds = [u.id, ...kids.map((k: any) => k.id)]; lineIds = [u.line_id, ...kids.map((k: any) => k.line_id)].filter(Boolean); orderIds = [u.order_id].filter(Boolean);
      if (u.job_id) jobIds.push(u.job_id);
    } else if (t.kind === "job") {
      const j = (await query("SELECT * FROM ax_jobs WHERE id = $1", [t.id]))[0]; jobIds = [j.id]; subject = { kind: "job", label: j.no, productCode: j.product_code, machine: j.machine, status: j.status }; if (j.line_id) lineIds = [j.line_id]; if (j.order_id) orderIds = [j.order_id];
      if (j.feeds_job) jobIds.push(j.feeds_job);
    } else if (t.kind === "order") {
      orderIds = [t.id]; subject = { kind: "order", label: t.label };
    } else {
      const l = (await query("SELECT l.*, m.name FROM ax_mat_lots l LEFT JOIN ax_materials m ON m.code = l.material_code WHERE l.id = $1", [t.id]))[0]; lotIds = [l.id];
      subject = { kind: "lot", label: l.label, materialCode: l.material_code, materialName: l.name, lot: l.lot, dyeLot: l.dye_lot, supplier: l.supplier, po: l.po, receivedAt: l.received_at, qtyIn: Number(l.qty_in), qty: Number(l.qty), status: l.status, inspection: l.inspection };
      jobIds = (await query("SELECT DISTINCT job_id FROM ax_mat_txns WHERE lot_id = $1 AND job_id IS NOT NULL", [l.id])).map((r: any) => r.job_id);
    }
    // grow the set of jobs: everything on the order or line, the prep jobs that feed them, and the main jobs a prep job feeds
    if (orderIds.length || lineIds.length) jobIds.push(...(await query("SELECT id FROM ax_jobs WHERE status <> 'cancelled' AND (order_id = ANY($1::int[]) AND ($3::boolean OR line_id = ANY($2::int[]) OR line_id IS NULL))", [orderIds, lineIds, t.kind === "order"])).map((r: any) => r.id));
    jobIds = [...new Set(jobIds)];
    if (jobIds.length) { const more = await query("SELECT id, line_id, order_id FROM ax_jobs WHERE feeds_job = ANY($1::int[]) OR id IN (SELECT feeds_job FROM ax_jobs WHERE id = ANY($1::int[]) AND feeds_job IS NOT NULL)", [jobIds]); jobIds = [...new Set([...jobIds, ...more.map((r: any) => r.id)])]; }
    const jobs = jobIds.length ? await query("SELECT id, no, kind, prep_type AS \"prepType\", product_code AS \"productCode\", customer, dept, machine, status, metres::float, produced_m::float AS \"producedM\", actual_start AS \"actualStart\", actual_end AS \"actualEnd\", order_id AS \"orderId\", line_id AS \"lineId\", setup_by AS \"setupBy\" FROM ax_jobs WHERE id = ANY($1::int[]) ORDER BY kind, id", [jobIds]) : [];
    for (const j of jobs) { if (j.orderId) orderIds.push(j.orderId); if (j.lineId) lineIds.push(j.lineId); }
    orderIds = [...new Set(orderIds)]; lineIds = [...new Set(lineIds)];
    const orders = orderIds.length ? await query("SELECT id, no, customer, po, due, status FROM ax_orders WHERE id = ANY($1::int[]) ORDER BY id", [orderIds]) : [];
    const runs = jobIds.length ? await query("SELECT r.id, j.no AS \"jobNo\", r.machine, r.operator, r.started_at AS \"startedAt\", r.ended_at AS \"endedAt\", r.metres::float FROM ax_runs r JOIN ax_jobs j ON j.id = r.job_id WHERE r.job_id = ANY($1::int[]) ORDER BY r.started_at", [jobIds]) : [];
    const yarn = jobIds.length ? await query("SELECT t.material_code AS code, m.name, l.id AS \"lotId\", l.label, l.lot, l.dye_lot AS \"dyeLot\", l.supplier, l.po, l.inspection, j.no AS \"jobNo\", -sum(t.qty)::float AS kg FROM ax_mat_txns t JOIN ax_mat_lots l ON l.id = t.lot_id LEFT JOIN ax_materials m ON m.code = t.material_code LEFT JOIN ax_jobs j ON j.id = t.job_id WHERE t.job_id = ANY($1::int[]) AND t.kind IN ('issue','return') GROUP BY t.material_code, m.name, l.id, l.label, l.lot, l.dye_lot, l.supplier, l.po, l.inspection, j.no HAVING -sum(t.qty) <> 0 ORDER BY j.no, t.material_code", [jobIds]) : [];
    for (const y of yarn) lotIds.push(y.lotId); lotIds = [...new Set(lotIds)];
    // units made from these lines (for a lot or job trace this is "where did it go")
    const units = t.kind === "unit" ? await query("SELECT id, label, kind, product_code AS \"productCode\", location, packed_at AS \"packedAt\", metres::float, status, order_no AS \"orderNo\", customer, dispatch_id AS \"dispatchId\", parent_id AS \"parentId\" FROM ax_units WHERE id = ANY($1::int[]) ORDER BY id", [unitIds])
      : lineIds.length ? await query("SELECT id, label, kind, product_code AS \"productCode\", location, packed_at AS \"packedAt\", metres::float, status, order_no AS \"orderNo\", customer, dispatch_id AS \"dispatchId\", parent_id AS \"parentId\" FROM ax_units WHERE line_id = ANY($1::int[]) AND status <> 'void' ORDER BY id LIMIT 300", [lineIds]) : [];
    unitIds = units.map((u: any) => u.id);
    const dispatchIds = [...new Set(units.map((u: any) => u.dispatchId).filter(Boolean))];
    const dispatches = dispatchIds.length ? await query("SELECT id, no, customer, courier, waybill, kind, created_at AS \"at\" FROM ax_dispatches WHERE id = ANY($1::int[]) ORDER BY id", [dispatchIds]) : [];
    // a box sent to a place kept by quantity is sold from a balance: which note took which box is not known, so list the notes that have taken the product since
    const away = dispatches.some((x: any) => x.kind === "transfer") ? await query(`SELECT DISTINCT a.id, a.no, a.customer, a.left_on::text AS day, l.product_code AS "productCode", l.qty::float AS qty, l.unit, w.name AS place
        FROM ax_dispatches a JOIN ax_dispatch_lines l ON l.dispatch_id = a.id JOIN ax_warehouses w ON w.key = a.warehouse
        JOIN ax_dispatches t ON t.kind = 'transfer' AND t.to_warehouse = a.warehouse AND t.id = ANY($1::int[]) AND a.left_on >= (t.created_at AT TIME ZONE 'Africa/Johannesburg')::date
        JOIN ax_dispatch_lines tl ON tl.dispatch_id = t.id AND tl.product_code = l.product_code
        WHERE a.kind = 'agent' AND a.cancelled_at IS NULL AND l.product_code = ANY($2::text[]) ORDER BY day, a.no`, [dispatchIds, [...new Set(units.map((u: any) => u.productCode))]]) : [];
    const rejects = jobIds.length ? await query("SELECT r.id, r.at, r.reason, r.kg::float, r.metres::float, r.rework, r.stage, r.machine, r.operator, j.no AS \"jobNo\" FROM ax_rejects r LEFT JOIN ax_jobs j ON j.id = r.job_id WHERE r.job_id = ANY($1::int[]) ORDER BY r.at", [jobIds]) : [];
    const readings = jobIds.length ? await query("SELECT r.id, s.name, s.unit, s.min_v::float AS \"min\", s.max_v::float AS \"max\", r.value::float, r.in_limit AS \"inLimit\", r.operator, r.at, j.no AS \"jobNo\" FROM ax_qc_readings r JOIN ax_qc_specs s ON s.id = r.spec_id LEFT JOIN ax_jobs j ON j.id = r.job_id WHERE r.job_id = ANY($1::int[]) ORDER BY r.at", [jobIds]) : [];
    const holds = await query("SELECT id, coalesce((SELECT label FROM ax_units x WHERE target_kind = 'unit' AND x.id = target_id), (SELECT label FROM ax_mat_lots x WHERE target_kind = 'lot' AND x.id = target_id), (SELECT no FROM ax_jobs x WHERE target_kind = 'job' AND x.id = target_id), (SELECT no FROM ax_orders x WHERE target_kind = 'order' AND x.id = target_id)) AS label, target_kind AS \"kind\", target_id AS \"targetId\", reason, status, held_by AS \"heldBy\", held_at AS \"heldAt\", released_by AS \"releasedBy\", released_at AS \"releasedAt\", release_note AS \"releaseNote\" FROM ax_holds WHERE (target_kind = 'unit' AND target_id = ANY($1::int[])) OR (target_kind = 'lot' AND target_id = ANY($2::int[])) OR (target_kind = 'job' AND target_id = ANY($3::int[])) OR (target_kind = 'order' AND target_id = ANY($4::int[])) ORDER BY id DESC", [unitIds, lotIds, jobIds, orderIds]);
    const ncrs = await query("SELECT id, no, target_label AS \"targetLabel\", description, severity, status FROM ax_ncrs WHERE (target_kind = 'unit' AND target_id = ANY($1::int[])) OR (target_kind = 'lot' AND target_id = ANY($2::int[])) OR (target_kind = 'job' AND target_id = ANY($3::int[])) OR (target_kind = 'order' AND target_id = ANY($4::int[])) ORDER BY id DESC", [unitIds, lotIds, jobIds, orderIds]);
    const customers = [...new Set([...orders.map((o: any) => o.customer), ...units.map((u: any) => u.customer)].filter(Boolean))];
    res.json({ code: t.label, resolvedAs: t.kind, subject, orders, jobs, runs, away, operators: [...new Set(runs.map((r: any) => r.operator).filter(Boolean))], machines: [...new Set([...jobs.map((j: any) => j.machine), ...runs.map((r: any) => r.machine)].filter(Boolean))], yarn, units, dispatches, customers, rejects, readings, holds, ncrs });
  } catch (e) { fail(res, e); }
});

// ------------------------------------------------------------------ holds
router.get("/holds", view, async (req, res) => {
  try {
    const all = text(req.query.status) === "all";
    const rows = await query(`SELECT h.id, h.target_kind AS kind, h.target_id AS "targetId", h.reason, h.status, h.held_by AS "heldBy", h.held_at AS "heldAt", h.released_by AS "releasedBy", h.released_at AS "releasedAt", h.release_note AS "releaseNote",
      coalesce(u.label, l.label, j.no, o.no) AS label, coalesce(u.product_code, l.material_code, j.product_code) AS item
      FROM ax_holds h LEFT JOIN ax_units u ON h.target_kind = 'unit' AND u.id = h.target_id LEFT JOIN ax_mat_lots l ON h.target_kind = 'lot' AND l.id = h.target_id
      LEFT JOIN ax_jobs j ON h.target_kind = 'job' AND j.id = h.target_id LEFT JOIN ax_orders o ON h.target_kind = 'order' AND o.id = h.target_id
      WHERE ($1::boolean OR h.status = 'held') ORDER BY h.id DESC LIMIT 300`, [all]);
    res.json(rows);
  } catch (e) { fail(res, e); }
});

/** Puts a hold on, once: a second hold on the same thing is refused. A held lot is also quarantined so issuing it stops. */
async function placeHold(t: Target, reason: string, who: string, q: Q) {
  if (t.kind === "lot") await q("SELECT 1 FROM ax_mat_lots WHERE id = $1 FOR UPDATE", [t.id]);
  if (await activeHold(t.kind, t.id, q)) throw Object.assign(new Error(t.label + " is already on hold."), { status: 409 });
  if (t.kind === "unit") { const u = (await q("SELECT status FROM ax_units WHERE id = $1", [t.id]))[0]; if (u && ["dispatched", "transferred"].includes(u.status)) throw bad(t.label + (u.status === "transferred" ? " has been sent to another stock place." : " has been dispatched already.") + " Record a complaint or a non-conformance instead."); }
  const h = (await q("INSERT INTO ax_holds (target_kind, target_id, reason, held_by) VALUES ($1,$2,$3,$4) RETURNING id", [t.kind, t.id, reason, who]))[0];
  if (t.kind === "lot") await q("UPDATE ax_mat_lots SET status = 'quarantine' WHERE id = $1 AND status <> 'quarantine'", [t.id]);
  await event("quality", who, t.label + " put on hold: " + reason, { orderId: t.orderId, jobId: t.jobId }, q);
  return h.id as number;
}
router.post("/holds", floor, async (req, res) => {
  try {
    const b = req.body || {}; const who = actor(req); const reason = mustText(b.reason, "Say why it is being held.", 300);
    const t = await resolve(b.code);
    // a held box holds every unit inside it, so a spool cannot be dispatched on its own
    const { id, inside } = await withTx(async (q: Q) => {
      const hid = await placeHold(t, reason, who, q); let n = 0;
      if (t.kind === "unit") for (const k of await q("SELECT id, label, order_id, job_id FROM ax_units WHERE parent_id = $1 AND status <> 'void'", [t.id])) {
        if (await activeHold("unit", k.id, q)) continue;
        const ch = (await q("INSERT INTO ax_holds (target_kind, target_id, reason, held_by, parent_hold_id) VALUES ('unit',$1,$2,$3,$4) RETURNING id", [k.id, reason, who, hid]))[0]; if (ch) n++;
      }
      return { id: hid, inside: n };
    });
    res.status(201).json({ id, kind: t.kind, label: t.label, inside });
  } catch (e) { fail(res, e); }
});
// Release (put back to use) or scrap. Needs a reason. A scrapped unit is voided; a scrapped lot stays quarantined with no stock use.
router.post("/holds/:id/release", plan, async (req, res) => {
  try {
    const b = req.body || {}; const who = actor(req); const note = mustText(b.note, "Say why it is being released or scrapped.", 300); const scrap = bool(b.scrap);
    const out = await withTx(async (q: Q) => {
      const h = (await q("SELECT * FROM ax_holds WHERE id = $1 FOR UPDATE", [int(req.params.id)]))[0]; if (!h) throw missing("Hold");
      if (h.status !== "held") throw Object.assign(new Error("That hold was already " + h.status + "."), { status: 409 });
      await q("UPDATE ax_holds SET status = $2, released_by = $3, released_at = now(), release_note = $4 WHERE id = $1 OR (parent_hold_id = $1 AND status = 'held')", [h.id, scrap ? "scrapped" : "released", who, note]);
      if (scrap) await q("UPDATE ax_units SET status = 'void', note = note || $2 WHERE status NOT IN ('dispatched','transferred') AND id IN (SELECT target_id FROM ax_holds WHERE parent_hold_id = $1 AND target_kind = 'unit')", [h.id, " [scrapped: " + note + "]"]);
      if (h.target_kind === "lot" && !scrap && !(await activeHold("lot", h.target_id, q))) await q("UPDATE ax_mat_lots SET status = CASE WHEN qty > 0.0005 THEN 'in_stock' ELSE 'empty' END WHERE id = $1 AND status = 'quarantine'", [h.target_id]);
      if (h.target_kind === "unit" && scrap) await q("UPDATE ax_units SET status = 'void', note = note || $2 WHERE id = $1 AND status NOT IN ('dispatched','transferred')", [h.target_id, " [scrapped: " + note + "]"]);
      const ids: any = h.target_kind === "order" ? { orderId: h.target_id } : h.target_kind === "job" ? { jobId: h.target_id } : {};
      await event("quality", who, "Hold " + (scrap ? "scrapped" : "released") + " (" + h.target_kind + " " + h.target_id + "): " + note, ids, q);
      return { id: h.id, status: scrap ? "scrapped" : "released" };
    });
    res.json(out);
  } catch (e) { fail(res, e); }
});
// Is it held? For a scan screen.
router.get("/holds/check/:code", view, async (req, res) => {
  try { const t = await resolve(req.params.code); const h = await activeHold(t.kind, t.id); res.json({ kind: t.kind, label: t.label, held: !!h, reason: h ? h.reason : "" }); } catch (e) { fail(res, e); }
});

// ------------------------------------------------------------------ numeric in-process checks
router.get("/specs", view, async (req, res) => {
  try {
    const dept = text(req.query.dept, 30), product = text(req.query.product, 60);
    res.json(await query(`SELECT id, name, unit, target::float AS target, min_v::float AS "min", max_v::float AS "max", freq_min AS "freqMin", est, dept, product_code AS "productCode", active FROM ax_qc_specs WHERE ($3::boolean OR active) AND ($1 = '' OR dept IN ('', $1)) AND ($2 = '' OR product_code IN ('', $2)) ORDER BY name, id`, [dept, product, text(req.query.all) === "1"]));
  } catch (e) { fail(res, e); }
});
const specBody = (b: any) => {
  const min = num(b.min), max = num(b.max);
  if (min === null && max === null) throw bad("Give a lowest value, a highest value, or both.");
  if (min !== null && max !== null && max < min) throw bad("The highest value is below the lowest.");
  const freq = b.freqMin === null || b.freqMin === undefined || b.freqMin === "" ? null : int(b.freqMin, -1); if (freq !== null && (freq < 5 || freq > 1440)) throw bad("How often must be 5 to 1440 minutes, or blank for once per run.");
  return { name: mustText(b.name, "Name the check (for example Width).", 60), unit: text(b.unit, 12), min, max, target: num(b.target), freq, est: bool(b.est), dept: text(b.dept, 30), product: text(b.productCode, 60) };
};
router.post("/specs", plan, async (req, res) => {
  try { const s = specBody(req.body || {}); const r = (await query("INSERT INTO ax_qc_specs (name, unit, min_v, max_v, dept, product_code, created_by, target, freq_min, est) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id", [s.name, s.unit, s.min, s.max, s.dept, s.product, actor(req), s.target, s.freq, s.est]))[0]; res.status(201).json({ id: r.id }); } catch (e) { fail(res, e); }
});
router.put("/specs/:id", plan, async (req, res) => {
  try {
    const b = req.body || {}; const s = specBody(b);
    const r = await query("UPDATE ax_qc_specs SET name = $2, unit = $3, min_v = $4, max_v = $5, dept = $6, product_code = $7, active = $8, target = $9, freq_min = $10, est = $11 WHERE id = $1 RETURNING id", [int(req.params.id), s.name, s.unit, s.min, s.max, s.dept, s.product, b.active === undefined ? true : bool(b.active), s.target, s.freq, s.est]);
    if (!r.length) throw missing("Check"); res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
// A reading. Outside the limits it is still saved (the measurement is a fact) and the answer says so; holdJob puts the job on hold.
router.post("/readings", floor, async (req, res) => {
  try {
    const b = req.body || {}; const who = text(b.operator, 80) || actor(req);
    const spec = (await query("SELECT * FROM ax_qc_specs WHERE id = $1 AND active", [int(b.specId)]))[0]; if (!spec) throw missing("Check");
    const v = num(b.value); if (v === null) throw bad("Enter the measured value as a number.");
    const j = b.jobId ? (await query("SELECT id, no, machine, order_id FROM ax_jobs WHERE id = $1", [int(b.jobId)]))[0] : null; if (b.jobId && !j) throw missing("Job");
    const lo = spec.min_v === null ? null : Number(spec.min_v), hi = spec.max_v === null ? null : Number(spec.max_v);
    const ok = (lo === null || v >= lo) && (hi === null || v <= hi);
    const why = text(b.reason, 200);
    if (!ok && !why && !bool(b.holdJob)) throw bad("That reading is outside the limits. Give a reason, or put the job on hold.");
    const out = await withTx(async (q: Q) => {
      const r = (await q("INSERT INTO ax_qc_readings (spec_id, job_id, machine, value, in_limit, operator, note, reason) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id", [spec.id, j ? j.id : null, j ? j.machine : text(b.machine, 40), v, ok, who, text(b.note, 200), why]))[0];
      let holdId: number | null = null;
      if (!ok) {
        const pj = j ? (await q("SELECT j.product_code, j.dept, o.no AS ono FROM ax_jobs j LEFT JOIN ax_orders o ON o.id = j.order_id WHERE j.id = $1", [j.id]))[0] : null;
        const nc = await raiseNcr({ code: j ? j.no : "", description: spec.name + " read " + v + " " + spec.unit + ", limits " + (lo ?? "") + " to " + (hi ?? "") + (why ? ". " + why : ""), source: "check", where: j ? j.machine : "", dept: pj ? pj.dept : spec.dept, productCode: pj ? pj.product_code : spec.product_code, orderNo: pj ? pj.ono : "" }, who, q);
        await q("UPDATE ax_qc_readings SET ncr_id = $2 WHERE id = $1", [r.id, nc.id]);
        await event("quality", who, spec.name + " " + v + " " + spec.unit + " is outside " + (lo ?? "") + " to " + (hi ?? ""), { orderId: j && j.order_id, jobId: j && j.id }, q);
        if (bool(b.holdJob) && j) holdId = await placeHold({ kind: "job", id: j.id, label: j.no, orderId: j.order_id, jobId: j.id }, spec.name + " " + v + " " + spec.unit + " outside limits", who, q);
      }
      const asked = text(b.checklist, 80); // answered from a timed check: that slot is done
      if (asked) await q("INSERT INTO ax_checklist_entries (def_code, job_id, machine, slot, operator, values) SELECT code, $2, $3, $4, $5, $6 FROM ax_checklist_defs WHERE code = $1 AND spec_name = $7", [asked, j ? j.id : null, j ? j.machine : text(b.machine, 40), text(b.slot, 5), who, JSON.stringify({ result: ok ? "ok" : "not ok", value: String(v) }), spec.name]);
      return { id: r.id, holdId };
    });
    res.status(201).json({ ...out, inLimit: ok, message: ok ? "Within limits." : spec.name + " " + v + " " + (spec.unit || "") + " is outside " + (lo === null ? "" : "the lowest " + lo) + (lo !== null && hi !== null ? " and " : "") + (hi === null ? "" : "the highest " + hi) + ". Check the machine and tell your supervisor." });
  } catch (e) { fail(res, e); }
});
router.get("/readings", view, async (req, res) => {
  try {
    const jobId = int(req.query.jobId, 0), specId = int(req.query.specId, 0), onlyBad = text(req.query.out) === "1";
    res.json(await query(`SELECT r.id, r.at, s.name, s.unit, s.min_v::float AS "min", s.max_v::float AS "max", r.value::float, r.in_limit AS "inLimit", r.operator, r.machine, j.no AS "jobNo" FROM ax_qc_readings r JOIN ax_qc_specs s ON s.id = r.spec_id LEFT JOIN ax_jobs j ON j.id = r.job_id
      WHERE ($1 = 0 OR r.job_id = $1) AND ($2 = 0 OR r.spec_id = $2) AND (NOT $3::boolean OR NOT r.in_limit) ORDER BY r.at DESC LIMIT 300`, [jobId, specId, onlyBad]));
  } catch (e) { fail(res, e); }
});

// ------------------------------------------------------------------ incoming inspection and dye lot
router.get("/lots", view, async (req, res) => {
  try {
    const waiting = text(req.query.show, 10) !== "all";
    res.json(await query(`SELECT l.id, l.label, l.lot, l.dye_lot AS "dyeLot", l.material_code AS code, m.name, l.qty_in::float AS "qtyIn", l.qty::float AS qty, l.supplier, l.po, l.status, l.inspection, l.received_at AS "receivedAt"
      FROM ax_mat_lots l LEFT JOIN ax_materials m ON m.code = l.material_code WHERE (NOT $1::boolean OR (l.inspection = '' AND l.received_at > now() - interval '60 days')) ORDER BY l.received_at DESC, l.id DESC LIMIT 200`, [waiting]));
  } catch (e) { fail(res, e); }
});
router.put("/lots/:id/dye-lot", stock, async (req, res) => {
  try { const r = await query("UPDATE ax_mat_lots SET dye_lot = $2 WHERE id = $1 RETURNING id", [int(req.params.id), text(req.body && req.body.dyeLot, 60)]); if (!r.length) throw missing("Lot"); res.json({ ok: true }); } catch (e) { fail(res, e); }
});
const CHECKS = ["countOk", "colourOk", "packagingOk", "weightOk", "dyeLotOk"];
router.post("/inspections", stock, async (req, res) => {
  try {
    const b = req.body || {}; const who = actor(req); const result = text(b.result, 12);
    if (!["pass", "fail", "concession"].includes(result)) throw bad("Choose pass, fail or accept with a concession.");
    const note = text(b.note, 300); if (result !== "pass" && !note) throw bad("Say what was wrong" + (result === "concession" ? " and why it is accepted." : "."));
    const checks: Record<string, boolean> = {}; for (const k of CHECKS) if (b.checks && b.checks[k] !== undefined) checks[k] = bool(b.checks[k]);
    if (b.dyeLot !== undefined && text(b.dyeLot, 60) === "" && bool(b.dyeLotRequired)) throw bad("Enter the dye lot from the supplier's label.");
    const out = await withTx(async (q: Q) => {
      const l = (await q("SELECT id, label, status FROM ax_mat_lots WHERE id = $1 FOR UPDATE", [int(b.lotId)]))[0]; if (!l) throw missing("Lot");
      await q("INSERT INTO ax_inspections (lot_id, result, checks, note, by) VALUES ($1,$2,$3,$4,$5)", [l.id, result, JSON.stringify(checks), note, who]);
      await q("UPDATE ax_mat_lots SET inspection = $2, dye_lot = CASE WHEN $3::text IS NULL THEN dye_lot ELSE $3 END WHERE id = $1", [l.id, result, b.dyeLot === undefined ? null : text(b.dyeLot, 60)]);
      let holdId: number | null = null;
      if (result === "fail" && !(await activeHold("lot", l.id, q))) holdId = await placeHold({ kind: "lot", id: l.id, label: l.label, orderId: null, jobId: null }, "Failed incoming inspection: " + note, who, q);
      await event("quality", who, "Lot " + l.label + " inspection: " + result + (note ? " (" + note + ")" : ""), {}, q);
      return { holdId };
    });
    res.status(201).json({ ok: true, result, ...out });
  } catch (e) { fail(res, e); }
});

// ------------------------------------------------------------------ non-conformance and corrective action
const NCR_COLS = `source, where_at AS "where", dept, product_code AS "productCode", order_no AS "orderNo", preventive, (status <> 'closed' AND due IS NOT NULL AND due < (now() AT TIME ZONE 'Africa/Johannesburg')::date) AS overdue, id, no, target_kind AS "targetKind", target_id AS "targetId", target_label AS "targetLabel", description, severity, status, root_cause AS "rootCause", action, owner, due, complaint_id AS "complaintId", raised_by AS "raisedBy", raised_at AS "raisedAt", closed_by AS "closedBy", closed_at AS "closedAt", close_note AS "closeNote"`;
router.get("/ncrs", view, async (req, res) => {
  try { const st = text(req.query.status, 10); res.json(await query("SELECT " + NCR_COLS + " FROM ax_ncrs WHERE ($1 = '' OR status = $1) AND ($1 <> '' OR $2::boolean OR status <> 'closed') ORDER BY id DESC LIMIT 300", [st, text(req.query.all) === "1"])); } catch (e) { fail(res, e); }
});
async function raiseNcr(b: any, who: string, q: Q, complaintId: number | null = null) {
  const sev = text(b.severity, 10) || "minor"; if (!["minor", "major", "critical"].includes(sev)) throw bad("Severity is minor, major or critical.");
  let kind = "", id: number | null = null, label = "";
  if (text(b.code)) { const t = await resolve(b.code, q); kind = t.kind; id = t.id; label = t.label; }
  const no = await nextDocNo("NC", q, 5);
  const root = text(b.rootCause, 20); if (root && !ROOT.includes(root)) throw bad("Root cause is one of: " + ROOT.join(", ") + ".");
  if (b.due && !dayStr(b.due)) throw bad("The due date is not a date.");
  const src = ["manual", "check", "reject", "hold", "complaint"].includes(text(b.source, 10)) ? text(b.source, 10) : "manual";
  const r = (await q("INSERT INTO ax_ncrs (no, target_kind, target_id, target_label, description, severity, owner, due, complaint_id, raised_by, source, where_at, dept, product_code, order_no, root_cause, action, preventive) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING id, no", [no, kind, id, label, mustText(b.description ?? b.what, "Describe what went wrong.", 500), sev, text(b.owner, 80), dayStr(b.due), complaintId, who, src, text(b.where, 100), text(b.dept, 30), text(b.productCode, 60), text(b.orderNo, 40), root, text(b.corrective ?? b.action, 500), text(b.preventive, 500)]))[0];
  await event("quality", who, "Non-conformance " + no + " raised" + (label ? " on " + label : "") + ": " + text(b.description, 120), {}, q);
  return r;
}
router.post("/ncrs", edit, async (req, res) => { try { res.status(201).json(await withTx((q: Q) => raiseNcr(req.body || {}, actor(req), q))); } catch (e) { fail(res, e); } });
router.put("/ncrs/:id", edit, async (req, res) => {
  try {
    const b = req.body || {}; const who = actor(req);
    await withTx(async (q: Q) => {
      const n = (await q("SELECT * FROM ax_ncrs WHERE id = $1 FOR UPDATE", [int(req.params.id)]))[0]; if (!n) throw missing("Non-conformance");
      if (n.status === "closed") throw Object.assign(new Error(n.no + " is closed."), { status: 409 });
      const rc = b.rootCause !== undefined ? text(b.rootCause, 500) : n.root_cause; if (rc && !ROOT.includes(rc) && b.rootCause !== undefined) throw bad("Root cause is one of: " + ROOT.join(", ") + ".");
      const rootCause = rc, action = b.action !== undefined ? text(b.action, 500) : n.action;
      const preventive = b.preventive !== undefined ? text(b.preventive, 500) : n.preventive;
      if (b.due && !dayStr(b.due)) throw bad("The due date is not a date.");
      const owner = b.owner !== undefined ? text(b.owner, 80) : n.owner, due = b.due !== undefined ? dayStr(b.due) : n.due;
      let status = n.status; const closing = text(b.status, 10) === "closed";
      if (closing) { if (!rootCause || !action) throw bad("Record the root cause and the corrective action before closing."); if (!text(b.closeNote, 300)) throw bad("Closing needs a verification note: how do you know the fix worked?"); status = "closed"; }
      else if (text(b.status, 10) === "action" || (action && n.status === "open")) status = "action"; else if (text(b.status, 10) === "open") status = "open";
      await q("UPDATE ax_ncrs SET root_cause = $2, action = $3, owner = $4, due = $5, status = $6, closed_by = $7, closed_at = CASE WHEN $8::boolean THEN now() ELSE closed_at END, close_note = $9, preventive = $10 WHERE id = $1", [n.id, rootCause, action, owner, due, status, closing ? who : n.closed_by, closing, closing ? text(b.closeNote, 300) : n.close_note, preventive]);
      await event("quality", who, n.no + (closing ? " closed" : " updated"), {}, q);
    });
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

// ------------------------------------------------------------------ customer complaints
router.get("/complaints", view, async (req, res) => {
  try { res.json(await query(`SELECT c.id, c.no, c.customer, c.order_no AS "orderNo", c.unit_label AS "unitLabel", c.description, c.status, c.resolution, c.outcome, c.received_at AS "receivedAt", c.raised_by AS "raisedBy", c.closed_at AS "closedAt", (SELECT no FROM ax_ncrs n WHERE n.complaint_id = c.id ORDER BY n.id LIMIT 1) AS "ncrNo" FROM ax_complaints c WHERE $1::boolean OR c.status <> 'closed' ORDER BY c.id DESC LIMIT 300`, [text(req.query.all) === "1"])); } catch (e) { fail(res, e); }
});
router.post("/complaints", edit, async (req, res) => {
  try {
    const b = req.body || {}; const who = actor(req);
    const r = await withTx(async (q: Q) => {
      let customer = text(b.customer, 120), orderNo = text(b.orderNo, 30), unit = text(b.unitLabel, 40).toUpperCase();
      if (unit) { const u = (await q("SELECT label, customer, order_no FROM ax_units WHERE upper(label) = $1", [unit]))[0]; if (!u) throw bad("There is no box or spool with the label " + unit + "."); unit = u.label; customer = customer || u.customer; orderNo = orderNo || u.order_no; }
      if (!customer) throw bad("Say which customer complained.");
      const no = await nextDocNo("CC", q, 5);
      const c = (await q("INSERT INTO ax_complaints (no, customer, order_no, unit_label, description, received_at, raised_by) VALUES ($1,$2,$3,$4,$5,COALESCE($6::date, (now() AT TIME ZONE 'Africa/Johannesburg')::date),$7) RETURNING id, no", [no, customer, orderNo, unit, mustText(b.description, "Describe the complaint.", 500), dayStr(b.receivedAt), who]))[0];
      await event("quality", who, "Complaint " + no + " from " + customer + ": " + text(b.description, 120), {}, q);
      return c;
    });
    res.status(201).json(r);
  } catch (e) { fail(res, e); }
});
router.put("/complaints/:id", edit, async (req, res) => {
  try {
    const b = req.body || {}; const who = actor(req); const st = text(b.status, 14);
    if (st && !["open", "investigating", "closed"].includes(st)) throw bad("Status is open, investigating or closed.");
    const oc = text(b.outcome, 20); if (oc && !["credit", "replace", "reject claim"].includes(oc)) throw bad("Outcome is credit, replace or reject claim.");
    if (st === "closed" && !text(b.resolution, 500) && !oc) throw bad("Say how the complaint was resolved (an outcome or a note) before closing it.");
    const r = await query("UPDATE ax_complaints SET outcome = CASE WHEN $5 <> '' THEN $5 ELSE outcome END, status = COALESCE(NULLIF($2,''), status), resolution = COALESCE($3, resolution), closed_by = CASE WHEN $2 = 'closed' THEN $4 ELSE closed_by END, closed_at = CASE WHEN $2 = 'closed' THEN now() ELSE closed_at END WHERE id = $1 RETURNING no", [int(req.params.id), st, b.resolution === undefined ? null : text(b.resolution, 500), who, oc]);
    if (!r.length) throw missing("Complaint"); await event("quality", who, "Complaint " + r[0].no + (st ? " is " + st : " updated"), {}); res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
// One click from a complaint to a non-conformance, linked, pointing at the complained-about unit when there is one.
router.post("/complaints/:id/ncr", edit, async (req, res) => {
  try {
    const out = await withTx(async (q: Q) => {
      const c = (await q("SELECT * FROM ax_complaints WHERE id = $1 FOR UPDATE", [int(req.params.id)]))[0]; if (!c) throw missing("Complaint");
      if ((await q("SELECT 1 FROM ax_ncrs WHERE complaint_id = $1", [c.id])).length) throw Object.assign(new Error("A non-conformance is already raised for " + c.no + "."), { status: 409 });
      return raiseNcr({ code: c.unit_label, description: c.no + " from " + c.customer + ": " + c.description, severity: req.body && req.body.severity, owner: req.body && req.body.owner }, actor(req), q, c.id);
    });
    res.status(201).json(out);
  } catch (e) { fail(res, e); }
});

router.get("/summary", view, async (_req, res) => {
  try {
    const r = (await query(`SELECT (SELECT count(*) FROM ax_holds WHERE status = 'held')::int AS holds, (SELECT count(*) FROM ax_ncrs WHERE status <> 'closed')::int AS ncrs, (SELECT count(*) FROM ax_complaints WHERE status <> 'closed')::int AS complaints,
      (SELECT count(*) FROM ax_mat_lots WHERE inspection = '' AND received_at > now() - interval '60 days')::int AS uninspected, (SELECT count(*) FROM ax_qc_readings WHERE NOT in_limit AND at > now() - interval '7 days')::int AS outOfLimit7`))[0];
    res.json(r);
  } catch (e) { fail(res, e); }
});

// Is this database id on hold? For other pages' banners (kind unit, lot, job or order).
router.get("/holds/state", view, async (req, res) => {
  try { const k = text(req.query.kind, 8) as HoldKind; if (!["unit", "lot", "job", "order"].includes(k)) throw bad("Kind is unit, lot, job or order."); const h = await activeHold(k, int(req.query.id)); res.json({ held: !!h, reason: h ? h.reason : "", since: h ? h.heldAt : null }); } catch (e) { fail(res, e); }
});

// Checks due on a machine: for each job running there, every check on the plan (the product's own wins over the department's for the same name) with no reading yet this run, or whose last reading is older than its frequency.
/** The limits that apply to a job: the product's own where it has them, else its department's. */
export async function specsFor(job: { productCode: string; dept: string }): Promise<any[]> {
  const specs = await query("SELECT id, name, unit, target::float AS target, min_v::float AS min, max_v::float AS max, freq_min AS \"freqMin\", est, product_code AS \"productCode\" FROM ax_qc_specs WHERE active AND (product_code = $1 OR (product_code = '' AND dept IN ('', $2)))", [job.productCode, job.dept]);
  const own = new Set(specs.filter((x: any) => x.productCode).map((x: any) => x.name));
  return specs.filter((x: any) => x.productCode || !own.has(x.name));
}
router.get("/checks/due", view, async (req, res) => {
  try {
    const machine = text(req.query.machine, 40); if (!machine) throw bad("Say which machine.");
    const jobs = await query("SELECT id, no, product_code AS \"productCode\", product_name AS \"productName\", dept FROM ax_jobs WHERE machine = $1 AND status = 'running' AND kind = 'main'", [machine]);
    const due: any[] = [];
    for (const j of jobs) {
      // a figure that a timed check asks for is asked at those times; here it shows only for the first reading of a run
      const timed = new Set((await query("SELECT spec_name FROM ax_checklist_defs WHERE trigger = 'timed' AND spec_name <> '' AND (dept = '' OR dept = $1)", [j.dept])).map((r: any) => r.spec_name));
      for (const sp of await specsFor(j)) {
        const last = (await query("SELECT value::float AS value, at FROM ax_qc_readings WHERE spec_id = $1 AND job_id = $2 ORDER BY at DESC LIMIT 1", [sp.id, j.id]))[0];
        const mins = last ? (Date.now() - new Date(last.at).getTime()) / 60000 : null;
        if (!last || (!timed.has(sp.name) && sp.freqMin !== null && mins !== null && mins >= sp.freqMin)) due.push({ ...sp, jobId: j.id, jobNo: j.no, productName: j.productName, lastValue: last ? last.value : null, lastAt: last ? last.at : null, firstOfRun: !last });
      }
    }
    res.json({ due });
  } catch (e) { fail(res, e); }
});

router.get("/trend", view, async (req, res) => {
  try {
    const name = text(req.query.name, 60), product = text(req.query.product, 60); if (!name) throw bad("Choose a check.");
    const days = Math.min(365, Math.max(1, int(req.query.days, 30)));
    const rows = await query("SELECT r.value::float AS value, s.min_v::float AS min, s.max_v::float AS max, s.unit, r.in_limit AS \"inLimit\", r.at, r.machine FROM ax_qc_readings r JOIN ax_qc_specs s ON s.id = r.spec_id LEFT JOIN ax_jobs j ON j.id = r.job_id WHERE s.name = $1 AND ($2 = '' OR coalesce(j.product_code, s.product_code) = $2) AND r.at > now() - ($3 || ' days')::interval ORDER BY r.at LIMIT 500", [name, product, String(days)]);
    res.json({ name, product, unit: rows[0] ? rows[0].unit : "", points: rows });
  } catch (e) { fail(res, e); }
});

router.get("/overview", view, async (req, res) => {
  try {
    const days = Math.min(365, Math.max(7, int(req.query.days, 30))), d = String(days);
    const [h, n, o, made, rej, cause, comp, chk, series] = await Promise.all([
      query("SELECT count(*)::int AS n, coalesce(max(round(extract(epoch FROM (now() - held_at)) / 3600)),0)::int AS oldest FROM ax_holds WHERE status = 'held'"),
      query("SELECT count(*)::int AS n FROM ax_ncrs WHERE status <> 'closed'"),
      query("SELECT count(*)::int AS n FROM ax_ncrs WHERE status <> 'closed' AND due < $1::date", [saToday()]),
      query("SELECT coalesce(sum(metres),0)::float AS m FROM ax_output WHERE kind = 'metres' AND at > now() - ($1 || ' days')::interval", [d]),
      query("SELECT coalesce(sum(metres),0)::float AS m, coalesce(sum(kg),0)::float AS kg FROM ax_rejects WHERE at > now() - ($1 || ' days')::interval", [d]),
      query("SELECT reason, round(sum(kg)::numeric, 1)::float AS kg, count(*)::int AS n FROM ax_rejects WHERE at > now() - ($1 || ' days')::interval GROUP BY reason ORDER BY sum(kg) DESC LIMIT 10", [d]),
      query("SELECT count(*)::int AS n FROM ax_complaints WHERE received_at >= date_trunc('month', $1::date)", [saToday()]),
      query("SELECT count(*) FILTER (WHERE NOT in_limit)::int AS bad, count(*)::int AS total FROM ax_qc_readings WHERE at > now() - interval '7 days'"),
      query("SELECT s.name, coalesce(j.product_code, s.product_code) AS \"productCode\", count(*)::int AS n, count(*) FILTER (WHERE NOT r.in_limit)::int AS bad FROM ax_qc_readings r JOIN ax_qc_specs s ON s.id = r.spec_id LEFT JOIN ax_jobs j ON j.id = r.job_id WHERE r.at > now() - interval '30 days' GROUP BY 1, 2 ORDER BY 4 DESC, 3 DESC LIMIT 15"),
    ]);
    // shortcut: first-pass quality = metres not rejected or reworked, out of metres made; a reject with no weight per metre counts as zero metres
    const fpq = made[0].m > 0 ? Math.max(0, Math.min(100, r1(100 * (1 - rej[0].m / made[0].m)))) : null;
    const t = pickTarget(await loadTargets(), "first_pass_pct", {}, saToday());
    res.json({ firstPassTarget: t, days, openHolds: h[0].n, oldestHoldHours: h[0].oldest, openNcrs: n[0].n, overdueActions: o[0].n, firstPassPct: fpq, madeM: r1(made[0].m), rejectedM: r1(rej[0].m), rejectedKg: r1(rej[0].kg), rejectsByCause: cause, complaintsThisMonth: comp[0].n, checksOutOfLimitWeek: chk[0].bad, checksThisWeek: chk[0].total, series });
  } catch (e) { fail(res, e); }
});

export default router;
