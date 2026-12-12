import { registerLoop } from "./loop";
import { Router, type IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { audit } from "../lib/audit";
import { nextDocNo } from "../lib/docNumbers";
import { newAqlPlan, aqlResult } from "@workspace/production-calc";
import { text, num, fail, bad, missing, saToday } from "../purchasing/util";
import { defectTypeList } from "../lib/reasons";

// Quality beyond the inspection forms: defects found on bundles by reason, measurements against a style's spec, AQL audits that block shipment, and the
// insight reports (Pareto, DHU, reject % by style and customer, cost of poor quality). The inspection forms, the non-conformance register and the scorecard are
// the quality system under /api/om/quality. Mounted at /api/quality.
const router: IRouter = Router();
const view = requirePerm("quality.view");
const edit = requirePerm("quality.edit");
const inspect = requirePerm("quality.inspect");
const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;
const actor = (req: any) => text(req.body && req.body.by, 80) || "Demo user";

const DEFAULT_DEFECTS = ["Fabric fault", "Shade variation", "Cutting or pattern error", "Measurement out of tolerance", "Stitching defect", "Seam puckering", "Embroidery defect", "Print defect", "Pressing or finishing defect", "Care label or wash care error", "Packing or labelling error", "Other"];

// The defect names: the quality system's reason codes (Settings, Quality) when there are any, else a starting list.
async function defectNames(): Promise<string[]> {
  try {
    const rows = await query("SELECT data->>'reason' AS r FROM qms_records WHERE kind = 'reasons' ORDER BY id");
    const names = rows.map((x) => String(x.r || "")).filter(Boolean);
    if (names.length) return withSewing(names);
  } catch { /* the quality tables are made when the quality system first starts */ }
  return withSewing(DEFAULT_DEFECTS);
}
// The defects found in sewing (Settings, Reason lists) are always accepted, so the line tablet can log them.
async function withSewing(names: string[]): Promise<string[]> {
  const sewing = (await defectTypeList().catch(() => null)) || [];
  return Array.from(new Set([...names, ...sewing]));
}
router.get("/defect-names", view, async (_req, res) => { try { res.json({ names: await defectNames() }); } catch (e) { fail(res, e); } });

const periodOf = (req: any) => ({ from: text(req.query.from, 10) || "0001-01-01", to: text(req.query.to, 10) || "9999-12-31" });

// ---------------- defects on bundles ----------------
const rejOut = (r: any) => ({ id: Number(r.id), runId: r.run_id, bundleNo: r.bundle_no, orderId: r.order_id, orderNo: r.order_no || "", customer: r.customer || "", style: r.style || "", cutSheet: r.cut_sheet, size: r.size, qty: r.qty, kind: r.kind || "reject", reason: r.reason, severity: r.severity, stage: r.stage, disposition: r.disposition, operator: r.operator, lineId: r.line_id, station: r.station, foundBy: r.found_by, note: r.note, reworkMinutes: Number(r.rework_minutes), at: r.at });
const REJ_SQL = "SELECT b.*, o.order_no, o.client AS customer, o.style_name AS style FROM bundle_rejects b LEFT JOIN orders o ON o.id = b.order_id";

router.get("/bundle-rejects", view, async (req, res) => {
  try {
    const { from, to } = periodOf(req);
    const where = ["b.at::date >= $1::date", "b.at::date <= $2::date"]; const vals: unknown[] = [from, to];
    if (text(req.query.runId)) { vals.push(Number(req.query.runId)); where.push("b.run_id = $" + vals.length); }
    if (text(req.query.orderId)) { vals.push(Number(req.query.orderId)); where.push("b.order_id = $" + vals.length); }
    if (text(req.query.lineId)) { vals.push(text(req.query.lineId, 40)); where.push("b.line_id = $" + vals.length); }
    res.json((await query(REJ_SQL + " WHERE " + where.join(" AND ") + " ORDER BY b.id DESC LIMIT 500", vals)).map(rejOut));
  } catch (e) { fail(res, e); }
});

// A defect found on a bundle. The reasons logged cannot add up to more than the bundle's quantity (or, once it has been scanned off the line, its rejects).
router.post("/bundle-rejects", inspect, async (req, res) => {
  try {
    const b = req.body || {};
    const runId = num(b.runId), no = num(b.bundleNo);
    if (runId === null || no === null) throw bad("Choose the bundle run and the bundle number.");
    const bundle = (await query("SELECT b.*, r.order_no, r.cut_sheet, r.line_id FROM bundles b JOIN bundle_runs r ON r.id = b.run_id WHERE b.run_id = $1 AND b.no = $2", [runId, no]))[0];
    if (!bundle) throw missing("Bundle " + String(no).padStart(3, "0") + " in run " + runId);
    const qty = Number(b.qty);
    if (!Number.isInteger(qty) || qty < 1) throw bad("Enter how many garments have this defect (a whole number, 1 or more).");
    const reason = text(b.reason, 120);
    if (!reason) throw bad("Choose the defect.");
    const names = await defectNames();
    if (!names.includes(reason)) throw bad("\"" + reason + "\" is not on the defect list (Settings, Quality).");
    if (/^other/i.test(reason) && !text(b.note, 300)) throw bad("\"Other\" needs a note saying what the defect is.");
    const severity = text(b.severity, 10) || "Minor";
    if (!["Minor", "Major", "Critical"].includes(severity)) throw bad("Severity must be Minor, Major or Critical.");
    const stage = text(b.stage, 12) || "examining";
    if (!["line", "examining", "final"].includes(stage)) throw bad("Stage must be line, examining or final.");
    const disposition = text(b.disposition, 10) || "pending";
    if (!["pending", "repaired", "scrapped"].includes(disposition)) throw bad("Disposition must be pending, repaired or scrapped.");
    const kind = text(b.kind, 10) === "rework" ? "rework" : "reject";
    const order = bundle.order_no ? (await query("SELECT id FROM orders WHERE order_no = $1 ORDER BY id DESC LIMIT 1", [bundle.order_no]))[0] : null;
    const rework = num(b.reworkMinutes) ?? 0;
    if (rework < 0) throw bad("Rework minutes cannot be negative.");
    // The bundle row is locked while the cap is checked and the defect saved, so two quick taps cannot both pass the check.
    const ins = await withTx(async (tq) => {
      await tq("SELECT 1 FROM bundles WHERE run_id = $1 AND no = $2 FOR UPDATE", [runId, no]);
      const logged = Number((await tq("SELECT COALESCE(SUM(qty),0) AS q FROM bundle_rejects WHERE run_id = $1 AND bundle_no = $2 AND kind = $3", [runId, no, kind]))[0].q);
      const cap = bundle.off_line ? Number(kind === "rework" ? bundle.reworks || 0 : bundle.rejects) : Number(bundle.qty);
      if (logged + qty > cap) throw bad("Bundle " + String(no).padStart(3, "0") + " has " + cap + (bundle.off_line ? (kind === "rework" ? " garment(s) needing rework recorded off the line" : " reject(s) recorded off the line") : " garments") + " and " + logged + " are already logged with a reason.");
      return await tq("INSERT INTO bundle_rejects (run_id, bundle_no, order_id, cut_sheet, size, qty, reason, severity, stage, disposition, operator, line_id, station, found_by, note, rework_minutes, kind) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id", [runId, no, order ? order.id : null, bundle.cut_sheet, bundle.size, qty, reason, severity, stage, disposition, text(b.operator, 80), bundle.line_id || text(b.lineId, 40), text(b.station, 40), actor(req), text(b.note, 300), rework, kind]);
    });
    await audit(req, "create", "bundle_reject", ins[0].id);
    res.status(201).json({ id: Number(ins[0].id) });
  } catch (e) { fail(res, e); }
});

router.put("/bundle-rejects/:id/disposition", inspect, async (req, res) => {
  try {
    const d = text(req.body && req.body.disposition, 10);
    if (!["pending", "repaired", "scrapped"].includes(d)) throw bad("Disposition must be pending, repaired or scrapped.");
    const rework = num(req.body && req.body.reworkMinutes);
    const r = await query("UPDATE bundle_rejects SET disposition = $2, rework_minutes = COALESCE($3, rework_minutes) WHERE id = $1 RETURNING id", [Number(req.params.id), d, rework]);
    if (!r.length) throw missing("Defect");
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
router.delete("/bundle-rejects/:id", edit, async (req, res) => {
  try { const r = await query("DELETE FROM bundle_rejects WHERE id = $1 RETURNING id", [Number(req.params.id)]); if (!r.length) throw missing("Defect"); res.json({ ok: true }); } catch (e) { fail(res, e); }
});

// ---------------- insight reports ----------------

// Defects by reason, biggest first, with the running share (the Pareto).
router.get("/reports/pareto", view, async (req, res) => {
  try {
    const { from, to } = periodOf(req);
    const rows = await query("SELECT reason, SUM(qty)::int AS qty, count(*)::int AS entries FROM bundle_rejects WHERE at::date >= $1::date AND at::date <= $2::date GROUP BY reason ORDER BY SUM(qty) DESC, reason", [from, to]);
    const total = rows.reduce((a, r) => a + r.qty, 0);
    let run = 0;
    res.json({ total, rows: rows.map((r) => { run += r.qty; return { reason: r.reason, qty: r.qty, entries: r.entries, pct: total ? r1((r.qty / total) * 100) : 0, cumulativePct: total ? r1((run / total) * 100) : 0 }; }) });
  } catch (e) { fail(res, e); }
});

// Customer returns by reason: what came back, how many units, and what share. Reasons come from the one reason list (Settings, Reason lists).
router.get("/reports/returns", view, async (req, res) => {
  try {
    const { from, to } = periodOf(req);
    const rows = await query("SELECT COALESCE(NULLIF(rc.name,''), NULLIF(r.reason_id,''), 'No reason given') AS reason, count(DISTINCT r.id)::int AS returns, COALESCE(sum(l.qty),0)::int AS qty FROM fg_returns r LEFT JOIN fg_return_lines l ON l.return_id = r.id LEFT JOIN reason_codes rc ON rc.id = r.reason_id WHERE r.at::date >= $1::date AND r.at::date <= $2::date GROUP BY 1 ORDER BY 3 DESC, 1", [from, to]);
    const total = rows.reduce((a: number, r: any) => a + r.qty, 0);
    res.json({ total, returns: rows.reduce((a: number, r: any) => a + r.returns, 0), rows: rows.map((r: any) => ({ reason: r.reason, returns: r.returns, qty: r.qty, pct: total ? r1((r.qty / total) * 100) : 0 })) });
  } catch (e) { fail(res, e); }
});
// DHU: defects per hundred units examined. Units examined are the bundles scanned off the line in the period; defects are those logged with a reason.
router.get("/reports/dhu", view, async (req, res) => {
  try {
    const { from, to } = periodOf(req);
    const examined = await query("SELECT r.line_id, b.examiner, SUM(b.qty)::int AS units FROM bundles b JOIN bundle_runs r ON r.id = b.run_id WHERE b.off_line <> '' AND (NULLIF(b.off_line,'')::timestamptz AT TIME ZONE 'Africa/Johannesburg')::date >= $1::date AND (NULLIF(b.off_line,'')::timestamptz AT TIME ZONE 'Africa/Johannesburg')::date <= $2::date GROUP BY r.line_id, b.examiner", [from, to]);
    const defects = await query("SELECT line_id, operator, SUM(qty)::int AS qty FROM bundle_rejects WHERE at::date >= $1::date AND at::date <= $2::date GROUP BY line_id, operator", [from, to]);
    const lineNames: Record<string, string> = {};
    try { const cfg = (await query("SELECT data FROM robot_config WHERE key = 'main'"))[0]; for (const l of (cfg && cfg.data && cfg.data.lines) || []) lineNames[l.id] = l.name; } catch { /* no robot settings yet */ }
    try { const ref = (await query("SELECT data FROM ref_data WHERE key = 'lines'"))[0]; for (const l of (ref && Array.isArray(ref.data) ? ref.data : [])) if (l && l.id) lineNames[l.id] = l.omLineName || l.name || lineNames[l.id]; } catch { /* no shared lines yet */ }
    const lines = new Map<string, { units: number; defects: number }>();
    for (const e of examined) { const k = e.line_id || ""; const x = lines.get(k) || { units: 0, defects: 0 }; x.units += e.units; lines.set(k, x); }
    for (const d of defects) { const k = d.line_id || ""; const x = lines.get(k) || { units: 0, defects: 0 }; x.defects += d.qty; lines.set(k, x); }
    const byLine = Array.from(lines.entries()).map(([id, v]) => ({ lineId: id, line: lineNames[id] || (id ? id : "No line"), units: v.units, defects: v.defects, dhu: v.units ? r1((v.defects / v.units) * 100) : null })).sort((a, b) => (b.dhu ?? -1) - (a.dhu ?? -1));
    const ex = new Map<string, number>();
    for (const e of examined) ex.set(e.examiner || "Not recorded", (ex.get(e.examiner || "Not recorded") || 0) + e.units);
    const byExaminer = Array.from(ex.entries()).map(([name, units]) => ({ name, units })).sort((a, b) => b.units - a.units);
    const byOperator = defects.reduce((m: Record<string, number>, d) => { const k = d.operator || "Not recorded"; m[k] = (m[k] || 0) + d.qty; return m; }, {});
    const totalUnits = byLine.reduce((a, l) => a + l.units, 0), totalDefects = byLine.reduce((a, l) => a + l.defects, 0);
    res.json({ units: totalUnits, defects: totalDefects, dhu: totalUnits ? r1((totalDefects / totalUnits) * 100) : null, byLine, defectsByOperator: Object.entries(byOperator).map(([name, qty]) => ({ name, qty: Number(qty) })).sort((a, b) => b.qty - a.qty), unitsByExaminer: byExaminer });
  } catch (e) { fail(res, e); }
});

// Reject % by style, customer and reason: defects logged over units examined for the same job.
router.get("/reports/reject-rate", view, async (req, res) => {
  try {
    const { from, to } = periodOf(req);
    const ex = await query("SELECT o.id AS order_id, o.style_name, o.client, SUM(b.qty)::int AS units FROM bundles b JOIN bundle_runs r ON r.id = b.run_id JOIN orders o ON o.order_no = r.order_no WHERE b.off_line <> '' AND (NULLIF(b.off_line,'')::timestamptz AT TIME ZONE 'Africa/Johannesburg')::date >= $1::date AND (NULLIF(b.off_line,'')::timestamptz AT TIME ZONE 'Africa/Johannesburg')::date <= $2::date GROUP BY o.id, o.style_name, o.client", [from, to]);
    const df = await query("SELECT o.id AS order_id, o.style_name, o.client, SUM(b.qty)::int AS qty FROM bundle_rejects b JOIN orders o ON o.id = b.order_id WHERE b.at::date >= $1::date AND b.at::date <= $2::date GROUP BY o.id, o.style_name, o.client", [from, to]);
    const group = (key: "style_name" | "client") => {
      const m = new Map<string, { units: number; defects: number }>();
      for (const e of ex) { const k = e[key] || "Unknown"; const x = m.get(k) || { units: 0, defects: 0 }; x.units += e.units; m.set(k, x); }
      for (const d of df) { const k = d[key] || "Unknown"; const x = m.get(k) || { units: 0, defects: 0 }; x.defects += d.qty; m.set(k, x); }
      return Array.from(m.entries()).map(([name, v]) => ({ name, units: v.units, defects: v.defects, ratePct: v.units ? r1((v.defects / v.units) * 100) : null })).sort((a, b) => (b.ratePct ?? -1) - (a.ratePct ?? -1));
    };
    res.json({ byStyle: group("style_name"), byCustomer: group("client") });
  } catch (e) { fail(res, e); }
});

// Cost of poor quality, extended: scrapped garments at the job's selling price (or the unit value given), rework minutes at the minute rate given, recuts from
// cutting, and the customer's rejects. The minute rate comes from Costing (the web page sends it); with none the rework is counted in minutes only.
router.get("/reports/copq", view, async (req, res) => {
  try {
    const { from, to } = periodOf(req);
    const unitValue = num(req.query.unitValue) ?? 0, rate = num(req.query.minuteRate) ?? 0;
    const rows = await query("SELECT b.disposition, b.qty, b.rework_minutes, (SELECT AVG(u.selling_price) FROM order_units u WHERE u.order_id = b.order_id AND u.selling_price IS NOT NULL) AS price FROM bundle_rejects b WHERE b.at::date >= $1::date AND b.at::date <= $2::date", [from, to]);
    let scrapQty = 0, scrapValue = 0, reworkMinutes = 0, repaired = 0, pending = 0, unpriced = 0;
    for (const r of rows) {
      if (r.disposition === "scrapped") { scrapQty += r.qty; const v = r.price !== null ? Number(r.price) : unitValue; if (!v) unpriced += r.qty; scrapValue += r.qty * v; }
      else if (r.disposition === "repaired") { repaired += r.qty; reworkMinutes += Number(r.rework_minutes) * r.qty; } else pending += r.qty;
    }
    const recut = (await query("SELECT COALESCE(SUM(cost),0) AS c, COALESCE(SUM(qty),0)::int AS q FROM recuts WHERE at::date >= $1::date AND at::date <= $2::date", [from, to]))[0];
    let dcQty = 0, dcValue = 0;
    try { const dc = await query("SELECT COALESCE(SUM(qty),0)::int AS q FROM dc_rejects WHERE day >= $1 AND day <= $2", [from, to]); dcQty = dc[0].q; dcValue = dcQty * unitValue; } catch { /* the quality tables are made on first use */ }
    const reworkValue = reworkMinutes * rate;
    res.json({
      period: { from, to }, minuteRate: rate || null, unitValue: unitValue || null,
      lines: [
        { cause: "Scrapped garments", qty: scrapQty, value: r2(scrapValue), note: unpriced ? unpriced + " garment(s) had no price, so count as nothing" : "" },
        { cause: "Rework (repaired garments)", qty: repaired, minutes: r1(reworkMinutes), value: r2(reworkValue), note: rate ? "" : "No minute rate given, so only minutes are counted" },
        { cause: "Recuts", qty: recut.q, value: r2(Number(recut.c)), note: "From Cutting" },
        { cause: "Customer (DC) rejects", qty: dcQty, value: r2(dcValue), note: unitValue ? "" : "Valued only when a unit value is given" },
      ],
      awaitingDecision: pending, total: r2(scrapValue + reworkValue + Number(recut.c) + dcValue),
    });
  } catch (e) { fail(res, e); }
});

// ---------------- measurements ----------------

// The points to measure for a style and size, with the target and the allowed range.
router.get("/measurements/spec", view, async (req, res) => {
  try {
    const orderId = num(req.query.orderId);
    let styleId = text(req.query.styleId, 60);
    let order: any = null;
    if (orderId !== null) { order = (await query("SELECT id, order_no, client, style_name, style_id FROM orders WHERE id = $1", [orderId]))[0]; if (!order) throw missing("Job"); styleId = styleId || order.style_id || ""; }
    if (!styleId) throw bad("Choose a job whose style has a specification.");
    const size = text(req.query.size, 12);
    const pts = await query("SELECT p.id, p.code, p.name, p.tolerance_minus, p.tolerance_plus, p.position, (SELECT v.value FROM style_spec_values v WHERE v.spec_point_id = p.id AND v.size = $2) AS target FROM style_spec_points p WHERE p.style_id = $1 ORDER BY p.position, p.id", [styleId, size]);
    const sizes = (await query("SELECT DISTINCT v.size FROM style_spec_values v JOIN style_spec_points p ON p.id = v.spec_point_id WHERE p.style_id = $1 ORDER BY v.size", [styleId])).map((x) => x.size);
    res.json({ styleId, size, order: order ? { id: order.id, orderNo: order.order_no, customer: order.client, style: order.style_name } : null, sizes, points: pts.map((p) => ({ id: Number(p.id), code: p.code, name: p.name, target: p.target === null ? null : Number(p.target), tolMinus: Math.abs(Number(p.tolerance_minus)), tolPlus: Math.abs(Number(p.tolerance_plus)) })) });
  } catch (e) { fail(res, e); }
});

// One garment measured: readings [{ specPointId, value }]. Each point is checked against target - tolerance and target + tolerance.
router.post("/measurements", inspect, async (req, res) => {
  try {
    const b = req.body || {};
    const orderId = num(b.orderId), size = text(b.size, 12);
    if (orderId === null) throw bad("Choose the job.");
    if (!size) throw bad("Choose the size measured.");
    const order = (await query("SELECT id, style_id FROM orders WHERE id = $1", [orderId]))[0];
    if (!order || !order.style_id) throw bad("That job's style has no specification to measure against.");
    const readings: any[] = Array.isArray(b.readings) ? b.readings.filter((x: any) => x && x.value !== "" && x.value !== null && x.value !== undefined) : [];
    if (!readings.length) throw bad("Enter at least one measurement.");
    const ref = "S" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    let out = 0;
    const saved: any[] = [];
    const inserts: unknown[][] = [];
    // Every reading is checked first and saved together afterwards, so one bad reading cannot leave half a sample saved.
    for (const rd of readings) {
      const p = (await query("SELECT p.id, p.name, p.tolerance_minus, p.tolerance_plus, (SELECT v.value FROM style_spec_values v WHERE v.spec_point_id = p.id AND v.size = $3) AS target FROM style_spec_points p WHERE p.id = $1 AND p.style_id = $2", [Number(rd.specPointId), order.style_id, size]))[0];
      if (!p) throw bad("Point " + rd.specPointId + " is not on this style's specification.");
      if (p.target === null) throw bad(p.name + " has no target for size " + size + ".");
      const value = Number(rd.value);
      if (!Number.isFinite(value) || value < 0) throw bad(p.name + ": enter the measurement as a number.");
      const target = Number(p.target), minus = Math.abs(Number(p.tolerance_minus)), plus = Math.abs(Number(p.tolerance_plus));
      const ok = value >= target - minus - 0.0001 && value <= target + plus + 0.0001;
      if (!ok) out++;
      inserts.push([ref, orderId, num(b.cutSheetId), order.style_id, size, p.id, p.name, target, minus, plus, value, ok, actor(req)]);
      saved.push({ point: p.name, target, value, inTolerance: ok });
    }
    await withTx(async (tq) => { for (const params of inserts) await tq("INSERT INTO quality_measurements (sample_ref, order_id, cut_sheet_id, style_id, size, spec_point_id, spec_name, target, tol_minus, tol_plus, value, in_tolerance, by_user) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)", params); });
    await audit(req, "create", "measurement", ref, null, { orderId, size, points: readings.length, out });
    res.status(201).json({ sampleRef: ref, points: saved.length, outOfTolerance: out, readings: saved });
  } catch (e) { fail(res, e); }
});

router.get("/measurements", view, async (req, res) => {
  try {
    const orderId = num(req.query.orderId);
    const where = orderId === null ? "" : " WHERE order_id = " + Number(orderId);
    const rows = await query("SELECT m.*, o.order_no FROM quality_measurements m LEFT JOIN orders o ON o.id = m.order_id" + where.replace("order_id", "m.order_id") + " ORDER BY m.id DESC LIMIT 1000");
    const samples = new Map<string, any>();
    for (const r of rows) { const s = samples.get(r.sample_ref) || { sampleRef: r.sample_ref, orderId: r.order_id, orderNo: r.order_no, size: r.size, by: r.by_user, at: r.at, points: 0, out: 0 }; s.points++; if (!r.in_tolerance) s.out++; samples.set(r.sample_ref, s); }
    const byPoint = new Map<string, { measured: number; out: number }>();
    for (const r of rows) { const x = byPoint.get(r.spec_name) || { measured: 0, out: 0 }; x.measured++; if (!r.in_tolerance) x.out++; byPoint.set(r.spec_name, x); }
    const total = rows.length, out = rows.filter((r) => !r.in_tolerance).length;
    res.json({ points: total, outOfTolerance: out, outPct: total ? r1((out / total) * 100) : null, samples: Array.from(samples.values()), byPoint: Array.from(byPoint.entries()).map(([name, v]) => ({ name, measured: v.measured, out: v.out, outPct: r1((v.out / v.measured) * 100) })).sort((a, b) => b.outPct - a.outPct),
      readings: rows.slice(0, 300).map((r) => ({ sampleRef: r.sample_ref, point: r.spec_name, size: r.size, target: Number(r.target), tolMinus: Number(r.tol_minus), tolPlus: Number(r.tol_plus), value: Number(r.value), inTolerance: r.in_tolerance })) });
  } catch (e) { fail(res, e); }
});

// ---------------- AQL audits ----------------
const audOut = (a: any) => ({ id: Number(a.id), auditNo: a.audit_no, orderId: a.order_id, orderNo: a.order_no || "", customer: a.customer || "", style: a.style || "", ppoId: a.ppo_id === null ? null : Number(a.ppo_id), lotSize: a.lot_size, aqlMajor: Number(a.aql_major), aqlMinor: Number(a.aql_minor), sampleSize: a.sample_size, acMajor: a.ac_major, acMinor: a.ac_minor, critical: a.critical, major: a.major, minor: a.minor, result: a.result, inspector: a.inspector, notes: a.notes, at: a.at });
const AUD_SQL = "SELECT a.*, o.order_no, o.client AS customer, o.style_name AS style FROM aql_audits a LEFT JOIN orders o ON o.id = a.order_id";

router.get("/aql/plan", view, (req, res) => {
  const lot = Number(req.query.lot);
  if (!Number.isInteger(lot) || lot < 1) { res.status(400).json({ error: "Enter the lot size." }); return; }
  res.json(newAqlPlan(lot, Number(req.query.major) || 2.5, Number(req.query.minor) || 4));
});
router.get("/aql", view, async (req, res) => {
  try {
    const orderId = num(req.query.orderId);
    res.json((await query(AUD_SQL + (orderId === null ? "" : " WHERE a.order_id = " + Number(orderId)) + " ORDER BY a.id DESC LIMIT 300")).map(audOut));
  } catch (e) { fail(res, e); }
});

// A job (or a PPO) is blocked from shipping while its latest AQL audit failed. A later pass clears it. No audit means nothing blocks it.
export async function aqlStatus(orderId: number | null, ppoId: number | null = null) {
  const a = (await query("SELECT id, audit_no, result, at FROM aql_audits WHERE ($1::int IS NULL OR order_id = $1) AND ($2::bigint IS NULL OR ppo_id = $2) AND ($1::int IS NOT NULL OR $2::bigint IS NOT NULL) ORDER BY id DESC LIMIT 1", [orderId, ppoId]))[0];
  return { audited: !!a, latest: a ? { auditNo: a.audit_no, result: a.result, at: a.at } : null, blocksShipment: !!a && a.result === "fail" };
}
router.get("/aql/status", view, async (req, res) => {
  try { const o = num(req.query.orderId), p = num(req.query.ppoId); if (o === null && p === null) throw bad("Give a job or a production PO."); res.json(await aqlStatus(o, p)); } catch (e) { fail(res, e); }
});

router.post("/aql", inspect, async (req, res) => {
  try {
    const b = req.body || {};
    const orderId = num(b.orderId), ppoId = num(b.ppoId);
    if (orderId === null && ppoId === null) throw bad("Choose the job (or production PO) being audited.");
    if (orderId !== null && !(await query("SELECT 1 FROM orders WHERE id = $1", [orderId])).length) throw bad("That job does not exist.");
    const lot = Number(b.lotSize);
    if (!Number.isInteger(lot) || lot < 1) throw bad("Enter the lot size (a whole number, 1 or more).");
    const aqlMajor = b.aqlMajor === undefined ? 2.5 : Number(b.aqlMajor), aqlMinor = b.aqlMinor === undefined ? 4 : Number(b.aqlMinor);
    if (![2.5, 4].includes(aqlMajor) || ![2.5, 4].includes(aqlMinor)) throw bad("The AQL levels built in are 2.5 and 4.0.");
    const found = { critical: Number(b.critical ?? 0), major: Number(b.major ?? 0), minor: Number(b.minor ?? 0) };
    for (const [k, v] of Object.entries(found)) if (!Number.isInteger(v) || v < 0) throw bad("The " + k + " defects found must be a whole number, 0 or more.");
    const plan = newAqlPlan(lot, aqlMajor, aqlMinor);
    if (found.critical + found.major + found.minor > plan.sample * 10) throw bad("That many defects cannot be from a sample of " + plan.sample + ".");
    const result = aqlResult(plan, found);
    const no = await nextDocNo("QA");
    const ins = await query("INSERT INTO aql_audits (audit_no, order_id, ppo_id, lot_size, aql_major, aql_minor, sample_size, ac_major, ac_minor, critical, major, minor, result, inspector, notes, photos) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id", [no, orderId, ppoId, lot, aqlMajor, aqlMinor, plan.sample, plan.acMajor, plan.acMinor, found.critical, found.major, found.minor, result, text(b.inspector, 80) || actor(req), text(b.notes, 500), JSON.stringify(Array.isArray(b.photos) ? b.photos.slice(0, 10) : [])]);
    await audit(req, "create", "aql_audit", ins[0].id, null, { result });
    const a = (await query(AUD_SQL + " WHERE a.id = $1", [ins[0].id]))[0];
    // A failed audit opens a non-conformance by itself: it cannot be forgotten, and it cannot be closed without a corrective action that someone else has checked.
    if (result === "fail") { try { const { raiseNc } = await import("../om/qms"); const o = orderId !== null ? (await query("SELECT order_no, client FROM orders WHERE id = $1", [orderId]))[0] : null; await raiseNc({ sourceRef: "AQL audit " + no, source: "AQL audit", stage: "Final inspection", problem: "The final audit " + no + " failed" + (o ? " on " + o.order_no : "") + ": " + found.critical + " critical, " + found.major + " major and " + found.minor + " minor defects in a sample of " + plan.sample + ". Shipment is held until a re-audit passes.", disposition: "Hold", orderNo: o ? o.order_no : "", client: o ? o.client : "", by: actor(req) }); } catch { /* the audit stands */ } }
    res.status(201).json({ ...audOut(a), blocksShipment: result === "fail" });
  } catch (e) { fail(res, e); }
});

registerLoop(router);
export default router;
