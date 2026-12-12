import type { IRouter } from "express";
import { query } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { audit } from "../lib/audit";
import { text, num, fail, bad, missing, saToday } from "../purchasing/util";
import { getSettings } from "../appSettings";
import { raiseCall } from "../calls/lib";
import { raiseNc } from "../om/qms";

// Closing the quality loop (round R13), mounted inside the quality router so every path is under /api/quality:
//   receiving   the count against the delivery note, a quick inspection, allocation to a job, and the time from the gate to booked in and put away; a failed check opens a supplier non-conformance and a call to the buyer
//   suppliers   fabric inspection points per roll, a weighted quality score, visits and action log; the same for CMT contractors
//   loop        how long a non-conformance takes to detect and to correct, by where it came from
//   in-line     the defects found at the line check against a limit, a traffic light per line and a call when it is red
export function registerLoop(router: IRouter) {
  const view = requirePerm("quality.view");
  const edit = requirePerm("quality.edit");
  const inspect = requirePerm("quality.inspect");
  const actor = (req: any) => text(req.body && req.body.by, 80) || "Demo user";
  const r1 = (n: number) => Math.round(n * 10) / 10;
  const vendorOf = async (id: string, name: string): Promise<{ id: string; name: string }> => {
    if (id) { const v = (await query("SELECT id, name FROM vendors WHERE id = $1", [id]))[0]; if (v) return { id: v.id, name: v.name }; }
    if (name) { const { vendorIdFor } = await import("../ref/resolve"); const vid = await vendorIdFor(name); const v = (await query("SELECT id, name FROM vendors WHERE id = $1", [vid]))[0]; if (v) return { id: v.id, name: v.name }; }
    return { id: "", name };
  };

  // ---- receiving checks
  router.get("/receiving", view, async (req, res) => {
    try {
      const rows = await query("SELECT c.*, o.order_no FROM receiving_checks c LEFT JOIN orders o ON o.id = c.allocated_order_id WHERE ($1 = '' OR c.kind = $1) ORDER BY c.id DESC LIMIT 200", [text(req.query.kind, 10)]);
      res.json(rows.map((c) => ({ id: Number(c.id), kind: c.kind, ref: c.ref, vendorId: c.vendor_id, vendor: c.vendor_name, poRef: c.po_ref, dnRef: c.dn_ref, dnQty: c.dn_qty === null ? null : Number(c.dn_qty), countedQty: c.counted_qty === null ? null : Number(c.counted_qty), sampleSize: c.sample_size, defects: c.defects, result: c.result, defectNote: c.defect_note, orderId: c.allocated_order_id, orderNo: c.order_no || "", customer: c.allocated_customer, receivedBy: c.received_by, arrivedAt: c.arrived_at, bookedAt: c.booked_at, putAwayAt: c.put_away_at, minutesToBook: c.booked_at ? Math.round((new Date(c.booked_at).getTime() - new Date(c.arrived_at).getTime()) / 60000) : null, ncId: c.nc_id })));
    } catch (e) { fail(res, e); }
  });
  router.post("/receiving", inspect, async (req, res) => {
    try {
      const b = req.body || {}; const kind = text(b.kind, 10) === "fabric" ? "fabric" : "trim";
      const v = await vendorOf(text(b.vendorId, 60), text(b.supplier, 120)); if (!v.name) throw bad("Which supplier was it?");
      const dn = num(b.dnQty), counted = num(b.countedQty), sample = Math.max(0, Math.round(Number(b.sampleSize) || 0)), defects = Math.max(0, Math.round(Number(b.defects) || 0));
      if (defects > sample) throw bad("More defects than units in the sample.");
      const set = await getSettings(); const limit = Number(set["quality.receivingFailPct"] ?? 5);
      const result = sample > 0 ? ((defects / sample) * 100 > limit ? "fail" : "pass") : "";
      const orderId = b.orderId ? Number(b.orderId) : null; if (orderId && !(await query("SELECT 1 FROM orders WHERE id = $1", [orderId])).length) throw bad("That job does not exist.");
      const arrived = b.arrivedAt ? new Date(b.arrivedAt) : new Date(); if (isNaN(arrived.getTime())) throw bad("The arrival time is not a time.");
      const booked = b.bookedAt ? new Date(b.bookedAt) : new Date();
      const by = text(b.receivedBy, 80) || actor(req);
      const ins = await query("INSERT INTO receiving_checks (kind, ref, vendor_id, vendor_name, po_ref, dn_ref, dn_qty, counted_qty, sample_size, defects, result, defect_note, allocated_order_id, allocated_customer, received_by, arrived_at, booked_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id",
        [kind, text(b.ref, 60), v.id, v.name, text(b.poRef, 60), text(b.dnRef, 60), dn, counted, sample, defects, result, text(b.defectNote, 300), orderId, text(b.customer, 80), by, arrived.toISOString(), booked.toISOString()]);
      const id = Number(ins[0].id); let ncId: number | null = null;
      if (result === "fail") {
        ncId = await raiseNc({ sourceRef: "Receiving check " + id, source: "Receiving inspection", stage: "Inbound and pre-production", problem: "The " + kind + " delivery from " + v.name + (text(b.dnRef, 60) ? " (delivery note " + text(b.dnRef, 60) + ")" : "") + " failed its check: " + defects + " defects in a sample of " + sample + ". " + text(b.defectNote, 200), disposition: "Hold", by, value: defects + " of " + sample });
        if (ncId) await query("UPDATE receiving_checks SET nc_id = $2 WHERE id = $1", [id, ncId]);
        await raiseCall({ type: "receiving_failed", orderId, note: v.name + ": " + defects + " defects in " + sample + ". " + text(b.defectNote, 160), link: "/quality/receiving", by, chainRef: "receiving:" + id });
      }
      await audit(req, "create", "receiving_check", id, null, { result });
      res.status(201).json({ id, result, ncId, countMatches: dn !== null && counted !== null ? Math.abs(counted - dn) <= Math.max(0.01 * dn, 0.5) : null });
    } catch (e) { fail(res, e); }
  });
  router.put("/receiving/:id/put-away", edit, async (req, res) => {
    try { const r = await query("UPDATE receiving_checks SET put_away_at = COALESCE($2::timestamptz, now()) WHERE id = $1 RETURNING id", [Number(req.params.id), req.body && req.body.at ? new Date(req.body.at).toISOString() : null]); if (!r.length) throw missing("Receiving check"); res.json({ ok: true }); } catch (e) { fail(res, e); }
  });
  // How well receiving is done: accuracy of the count, inspection failures, and time to book in, by supplier and by receiver.
  router.get("/receiving/summary", view, async (req, res) => {
    try {
      const days = Math.min(365, Math.max(7, Number(req.query.days) || 90));
      const f = (by: string) => "SELECT " + by + " AS who, count(*)::int AS n, count(*) FILTER (WHERE dn_qty IS NOT NULL AND counted_qty IS NOT NULL)::int AS counted, count(*) FILTER (WHERE dn_qty IS NOT NULL AND counted_qty IS NOT NULL AND abs(counted_qty - dn_qty) <= greatest(0.01 * dn_qty, 0.5))::int AS exact, count(*) FILTER (WHERE result <> '')::int AS inspected, count(*) FILTER (WHERE result = 'fail')::int AS failed, round(avg(extract(epoch from (booked_at - arrived_at))/60) FILTER (WHERE booked_at IS NOT NULL))::int AS mins_to_book, round(avg(extract(epoch from (put_away_at - arrived_at))/60) FILTER (WHERE put_away_at IS NOT NULL))::int AS mins_to_put FROM receiving_checks WHERE arrived_at >= now() - ($1::int || ' days')::interval GROUP BY 1 ORDER BY n DESC";
      const shape = (r: any) => ({ who: r.who, deliveries: r.n, accuracyPct: r.counted ? Math.round((r.exact / r.counted) * 100) : null, inspected: r.inspected, failed: r.failed, failPct: r.inspected ? Math.round((r.failed / r.inspected) * 100) : null, minutesToBook: r.mins_to_book, minutesToPutAway: r.mins_to_put });
      res.json({ days, bySupplier: (await query(f("vendor_name"), [days])).map(shape), byReceiver: (await query(f("received_by"), [days])).map(shape) });
    } catch (e) { fail(res, e); }
  });

  // ---- fabric inspection points per roll (four-point system)
  router.post("/roll-inspections", inspect, async (req, res) => {
    try {
      const b = req.body || {}; const v = await vendorOf(text(b.vendorId, 60), text(b.supplier, 120));
      const points = Math.round(Number(b.points)), len = Number(b.lengthM), width = Number(b.widthCm);
      if (!(points >= 0)) throw bad("Enter the penalty points found on the roll."); if (!(len > 0) || !(width > 0)) throw bad("Enter the length in metres and the width in centimetres.");
      const sqYd = (len / 0.9144) * (width / 91.44); const per100 = sqYd > 0 ? Math.round(((points * 100) / sqYd) * 10) / 10 : 0;
      const r = await query("INSERT INTO roll_inspections (roll_id, vendor_id, vendor_name, points, length_m, width_cm, points_per_100, width_ok, shade_ok, certificate, note, by_user) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id", [text(b.rollId, 40), v.id, v.name, points, len, width, per100, b.widthOk !== false, b.shadeOk !== false, b.certificate === true, text(b.note, 300), actor(req)]);
      res.status(201).json({ id: Number(r[0].id), pointsPer100SqYd: per100, grade: per100 <= 20 ? "A" : per100 <= 28 ? "B" : "Reject" });
    } catch (e) { fail(res, e); }
  });
  router.get("/roll-inspections", view, async (req, res) => { try { res.json((await query("SELECT * FROM roll_inspections WHERE ($1 = '' OR vendor_id = $1) ORDER BY id DESC LIMIT 200", [text(req.query.vendorId, 60)])).map((r) => ({ id: Number(r.id), rollId: r.roll_id, vendor: r.vendor_name, points: r.points, lengthM: Number(r.length_m), widthCm: Number(r.width_cm), pointsPer100SqYd: Number(r.points_per_100), widthOk: r.width_ok, shadeOk: r.shade_ok, certificate: r.certificate, note: r.note, at: r.at }))); } catch (e) { fail(res, e); } });

  // ---- supplier and contractor visits
  router.post("/visits", edit, async (req, res) => {
    try {
      const b = req.body || {}; const v = await vendorOf(text(b.vendorId, 60), ""); if (!v.id) throw bad("Choose the supplier or contractor.");
      const score = b.score === undefined || b.score === "" ? null : Math.min(5, Math.max(1, Math.round(Number(b.score))));
      let impId: number | null = null; const action = text(b.action, 200);
      if (action) { const r = await query("INSERT INTO improvements (kind, title, detail, owner, due, status, source, submitted_by) VALUES ('action',$1,$2,$3,$4,'open','supplier_visit',$5) RETURNING id", [action, "Visit to " + v.name + ": " + text(b.notes, 300), text(b.owner, 80), /^\d{4}-\d{2}-\d{2}$/.test(text(b.due, 10)) ? text(b.due, 10) : "", actor(req)]); impId = Number(r[0].id); }
      const r = await query("INSERT INTO supplier_visits (vendor_id, kind, day, by_user, score, defects_found, notes, action_text, improvement_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id", [v.id, text(b.kind, 12) === "contractor" ? "contractor" : "supplier", saToday(), actor(req), score, Math.max(0, Math.round(Number(b.defectsFound) || 0)), text(b.notes, 500), action, impId]);
      res.status(201).json({ id: Number(r[0].id), improvementId: impId });
    } catch (e) { fail(res, e); }
  });
  router.get("/visits", view, async (req, res) => { try { res.json((await query("SELECT s.*, v.name FROM supplier_visits s JOIN vendors v ON v.id = s.vendor_id WHERE ($1 = '' OR s.vendor_id = $1) AND ($2 = '' OR s.kind = $2) ORDER BY s.id DESC LIMIT 200", [text(req.query.vendorId, 60), text(req.query.kind, 12)])).map((s) => ({ id: Number(s.id), vendorId: s.vendor_id, vendor: s.name, kind: s.kind, day: s.day, by: s.by_user, score: s.score, defectsFound: s.defects_found, notes: s.notes, action: s.action_text }))); } catch (e) { fail(res, e); } });

  // ---- the supplier quality scorecard: delivery and price are in Purchasing; quality is added here and read back there
  router.get("/suppliers", view, async (_req, res) => { try { res.json(await supplierQuality()); } catch (e) { fail(res, e); } });

  // ---- the loop: how long a problem takes to detect and to correct
  router.get("/loop", view, async (req, res) => {
    try {
      const days = Math.min(730, Math.max(30, Number(req.query.days) || 180));
      const bySource = await query("SELECT COALESCE(NULLIF(source,''),'Typed in') AS source, count(*)::int AS n, count(*) FILTER (WHERE status = 'closed')::int AS closed, round(avg(NULLIF(closed_on,'')::date - created_at::date) FILTER (WHERE status = 'closed' AND closed_on <> ''))::int AS days_to_correct, count(*) FILTER (WHERE status <> 'closed' AND created_at < now() - interval '30 days')::int AS old_open FROM quality_actions WHERE created_at >= now() - ($1::int || ' days')::interval GROUP BY 1 ORDER BY n DESC", [days]);
      const unverified = Number((await query("SELECT count(*)::int AS n FROM quality_actions WHERE status = 'closed' AND COALESCE(verified_by,'') = ''"))[0].n);
      res.json({ days, bySource: bySource.map((r) => ({ source: r.source, raised: r.n, closed: r.closed, daysToCorrect: r.days_to_correct, openOver30Days: r.old_open })), closedWithoutVerification: unverified });
    } catch (e) { fail(res, e); }
  });

  // ---- in-line traffic light: units off the line in each hour against the defects found at the line check
  router.get("/inline", view, async (req, res) => {
    try {
      const day = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date)) ? String(req.query.date) : saToday();
      const set = await getSettings(); const amber = Number(set["quality.inlineAmberPct"] ?? 3), red = Number(set["quality.inlineRedPct"] ?? 6);
      const rows = await query("SELECT r.line_id, to_char((NULLIF(b.off_line,'')::timestamptz AT TIME ZONE 'Africa/Johannesburg'), 'HH24') AS hr, COALESCE(sum(b.qty),0)::int AS units, COALESCE(sum(b.rejects),0)::int AS rejects FROM bundles b JOIN bundle_runs r ON r.id = b.run_id WHERE b.off_line <> '' AND (NULLIF(b.off_line,'')::timestamptz AT TIME ZONE 'Africa/Johannesburg')::date = $1::date AND r.line_id <> '' GROUP BY 1,2 ORDER BY 1,2", [day]);
      const names = (await query("SELECT data FROM ref_data WHERE key = 'lines'"))[0]; const nm: Record<string, string> = {};
      for (const l of names && Array.isArray(names.data) ? names.data : []) if (l && l.id) { nm[String(l.id)] = l.name; if (l.robotLineId) nm[String(l.robotLineId)] = l.name; }
      const by = new Map<string, { hr: string; units: number; rejects: number; pct: number | null; light: string }[]>();
      for (const r of rows) { const a = by.get(r.line_id) || []; const pct = r.units > 0 ? r1((r.rejects / r.units) * 100) : null; a.push({ hr: r.hr, units: r.units, rejects: r.rejects, pct, light: pct === null ? "none" : pct >= red ? "red" : pct >= amber ? "amber" : "green" }); by.set(r.line_id, a); }
      const lines = Array.from(by.entries()).map(([id, hours]) => { const last = hours.slice(-2); const worst = last.some((h) => h.light === "red") ? "red" : last.some((h) => h.light === "amber") ? "amber" : "green"; const u = hours.reduce((a, h) => a + h.units, 0), rj = hours.reduce((a, h) => a + h.rejects, 0); return { lineId: id, name: nm[id] || id, light: worst, units: u, rejects: rj, pct: u ? r1((rj / u) * 100) : null, hours }; });
      res.json({ day, amberPct: amber, redPct: red, lines });
    } catch (e) { fail(res, e); }
  });
}

export async function supplierQuality() {
  const vendors = await query("SELECT v.id, v.name, v.kind FROM vendors v WHERE EXISTS (SELECT 1 FROM receiving_checks c WHERE c.vendor_id = v.id) OR EXISTS (SELECT 1 FROM roll_inspections r WHERE r.vendor_id = v.id) OR EXISTS (SELECT 1 FROM supplier_visits s WHERE s.vendor_id = v.id) OR EXISTS (SELECT 1 FROM purchase_orders p WHERE p.vendor_id = v.id) ORDER BY v.name");
  const rc = new Map((await query("SELECT vendor_id, count(*)::int AS n, count(*) FILTER (WHERE result <> '')::int AS inspected, count(*) FILTER (WHERE result = 'fail')::int AS failed, count(*) FILTER (WHERE dn_qty IS NOT NULL AND counted_qty IS NOT NULL)::int AS counted, count(*) FILTER (WHERE dn_qty IS NOT NULL AND counted_qty IS NOT NULL AND abs(counted_qty - dn_qty) <= greatest(0.01 * dn_qty, 0.5))::int AS exact FROM receiving_checks GROUP BY 1")).map((r: any) => [r.vendor_id, r]));
  const ri = new Map((await query("SELECT vendor_id, count(*)::int AS rolls, round(avg(points_per_100),1) AS ppsy, count(*) FILTER (WHERE certificate)::int AS certs, count(*) FILTER (WHERE NOT width_ok OR NOT shade_ok)::int AS bad FROM roll_inspections GROUP BY 1")).map((r: any) => [r.vendor_id, r]));
  const vs = new Map((await query("SELECT vendor_id, count(*)::int AS visits, round(avg(score),1) AS score, max(day) AS last FROM supplier_visits GROUP BY 1")).map((r: any) => [r.vendor_id, r]));
  const cl = new Map((await query("SELECT counterparty_id, count(*)::int AS n FROM claims GROUP BY 1").catch(() => [])).map((r: any) => [r.counterparty_id, r]));
  return vendors.map((v: any) => {
    const a: any = rc.get(v.id) || {}, r: any = ri.get(v.id) || {}, s: any = vs.get(v.id) || {};
    const inspectPass = a.inspected ? Math.round(((a.inspected - a.failed) / a.inspected) * 100) : null;
    const accuracy = a.counted ? Math.round((a.exact / a.counted) * 100) : null;
    const fabric = r.rolls ? Math.max(0, Math.round(100 - Math.max(0, Number(r.ppsy) - 10) * 3)) : null;      // 10 points per 100 sq yd or under scores 100; each point over takes off 3
    const parts = [[inspectPass, 0.4], [accuracy, 0.3], [fabric, 0.3], [s.score ? Number(s.score) * 20 : null, 0.2]].filter((p) => p[0] !== null) as number[][];
    const weight = parts.reduce((x, p) => x + p[1], 0);
    return { vendorId: v.id, name: v.name, kind: v.kind, deliveriesChecked: a.n || 0, inspectionPassPct: inspectPass, countAccuracyPct: accuracy, rollsInspected: r.rolls || 0, pointsPer100SqYd: r.ppsy === undefined || r.ppsy === null ? null : Number(r.ppsy), certificatesPct: r.rolls ? Math.round((r.certs / r.rolls) * 100) : null,
      visits: s.visits || 0, visitScore: s.score === undefined || s.score === null ? null : Number(s.score), lastVisit: s.last || null, claims: (cl.get(v.id) as any)?.n || 0, qualityScore: weight > 0 ? Math.round(parts.reduce((x, p) => x + p[0] * p[1], 0) / weight) : null };
  });
}
