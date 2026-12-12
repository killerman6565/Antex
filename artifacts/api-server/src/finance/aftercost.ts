import type { IRouter } from "express";
import { query } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { audit } from "../lib/audit";
import { calcProposal, minuteRate, bucketVariance, BUCKET_LABEL, type BucketKey, type BucketVariance } from "@workspace/production-calc";
import { text, num, fail, bad, missing, isDay } from "../purchasing/util";
import { getSettings } from "../appSettings";

type Q = (t: string, p?: unknown[]) => Promise<any[]>;
const r2 = (x: number) => Math.round(x * 100) / 100;
const n = (v: unknown) => { const x = parseFloat(String(v ?? "")); return isFinite(x) ? x : 0; };

export async function factoryMinuteRate(q: Q = query): Promise<number> {
  // The costing tables are made the first time the Costing module is used: before that there is no rate.
  const r = await q("SELECT data FROM costing_settings WHERE key = 'factory'").catch(() => [] as any[]);
  return r.length ? minuteRate(await (await import("../costing/index")).effectiveFactory(r[0].data)) : 0;
}

// Everything about a set of jobs, fetched with one query per kind of fact (never one per job). afterCost(id) goes through the same code with a list of one, so a job's figures
// are the same on its own page and in the variance list. The arithmetic below the fetching is the same as before.
type Facts = {
  rate: number; factory: any; settings: Record<string, any>;
  proposals: Map<string, any>; boms: Map<string, any>; bomLines: Map<string, any[]>; styles: Map<string, any>;
  shipped: Map<number, number>; lays: Map<number, { m: number; v: number; n: number }>; trims: Map<number, { rows: number; v: number }>;
  cmtBills: Map<number, { n: number; v: number }>; robotMins: Map<string, { present: number; off: number; earned: number; days: number }>; robotLost: Map<string, any[]>;
  other: Map<number, { n: number; v: number }>; sheets: Map<number, number>; recuts: Map<number, { v: number; n: number }>; revenue: Map<number, number>;
};
const grp = <T,>(rows: T[], key: (r: T) => string | number) => { const m = new Map<string | number, T[]>(); for (const r of rows) { const k = key(r); const a = m.get(k) || []; a.push(r); m.set(k, a); } return m; };

async function loadFacts(jobs: any[], q: Q): Promise<Facts> {
  const ids = jobs.map((j) => Number(j.id)), sids = ids.map(String);
  const proposalIds = Array.from(new Set(jobs.map((j) => j.proposal_id).filter(Boolean))) as string[];
  const styleIds = Array.from(new Set(jobs.map((j) => j.style_id).filter(Boolean))) as string[];
  const safe = <T,>(p: Promise<T[]>) => p.catch(() => [] as T[]);
  const [factoryRow, settings, props, boms, styles, shipped, lays, trims, cmt, mins, lost, other, sheets, recuts, shipOrders] = await Promise.all([
    safe(q("SELECT data FROM costing_settings WHERE key = 'factory'")), getSettings(),
    proposalIds.length ? q("SELECT id, data FROM costing_proposals WHERE id = ANY($1::text[])", [proposalIds]) : Promise.resolve([] as any[]),
    styleIds.length ? q("SELECT DISTINCT ON (style_id) id, style_id FROM style_boms WHERE style_id = ANY($1::text[]) ORDER BY style_id, (status = 'approved') DESC, version DESC, id DESC", [styleIds]) : Promise.resolve([] as any[]),
    styleIds.length ? q("SELECT id, smv, style_no FROM styles WHERE id = ANY($1::text[])", [styleIds]) : Promise.resolve([] as any[]),
    safe(q("SELECT so.order_id, COALESCE(SUM(cl.qty),0) AS n FROM carton_lines cl JOIN cartons c ON c.id = cl.carton_id JOIN shipments sh ON sh.id = c.shipment_id AND sh.status IN ('shipped','delivered') JOIN fg_picks p ON p.id = c.pick_id JOIN sales_orders so ON so.id = p.sales_order_id WHERE so.order_id = ANY($1::int[]) GROUP BY so.order_id", [ids])),
    q("SELECT cs.order_id, COALESCE(SUM(l.metres_used),0) AS m, COALESCE(SUM(l.metres_used * COALESCE(NULLIF(r.data->>'cost','')::numeric, 0)),0) AS v, count(*)::int AS lays FROM cut_lays l JOIN cut_sheets cs ON cs.id = l.cut_sheet_id LEFT JOIN rolls r ON r.roll_id = l.roll_id WHERE cs.order_id = ANY($1::int[]) GROUP BY cs.order_id", [ids]),
    q("SELECT t.order_id, COUNT(*)::int AS rows, COALESCE(SUM(-t.value),0) AS v FROM stock_txns t JOIN items i ON i.id = t.item_id WHERE t.order_id = ANY($1::int[]) AND i.kind = 'trim' AND t.kind IN ('ISSUE','RETURN') GROUP BY t.order_id", [ids]),
    q("SELECT o.order_id, COUNT(*)::int AS n, COALESCE(SUM(l.amount),0) AS v FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id JOIN cmt_operations o ON o.id = l.cmt_op_id WHERE o.order_id = ANY($1::int[]) AND o.status <> 'cancelled' AND i.kind = 'contractor' AND i.status <> 'void' GROUP BY o.order_id", [ids]),
    q("SELECT r.order_id, COALESCE(SUM(d.present_minutes),0) AS present, COALESCE(SUM(d.off_standard_minutes),0) AS off_std, COALESCE(SUM(d.earned_minutes),0) AS earned, count(*)::int AS days FROM robot_run r JOIN robot_dash_daily d ON d.day = r.day AND d.line_id = r.line_id WHERE r.order_id = ANY($1::text[]) GROUP BY r.order_id", [sids]),
    q("SELECT r.order_id, l.lost FROM robot_losses l JOIN robot_run r ON r.day = l.day AND r.line_id = l.line_id WHERE r.order_id = ANY($1::text[])", [sids]),
    q("SELECT pl.order_id, COUNT(*)::int AS n, COALESCE(SUM(il.amount),0) AS v FROM invoice_lines il JOIN invoices i ON i.id = il.invoice_id JOIN purchase_order_lines pl ON pl.id = il.po_line_id LEFT JOIN items it ON it.id = pl.item_id WHERE pl.order_id = ANY($1::int[]) AND i.kind = 'vendor' AND i.status <> 'void' AND COALESCE(it.kind,'') NOT IN ('fabric','trim') GROUP BY pl.order_id", [ids]),
    q("SELECT order_id, COUNT(*)::int AS n FROM cut_sheets WHERE order_id = ANY($1::int[]) GROUP BY order_id", [ids]),
    q("SELECT order_id, COALESCE(SUM(cost),0) AS v, COUNT(*)::int AS n FROM recuts WHERE order_id = ANY($1::int[]) GROUP BY order_id", [ids]),
    q("SELECT DISTINCT so.order_id, c.shipment_id FROM cartons c JOIN fg_picks p ON p.id = c.pick_id JOIN sales_orders so ON so.id = p.sales_order_id WHERE so.order_id = ANY($1::int[]) AND c.shipment_id IS NOT NULL", [ids]),
  ]);
  const bomIds = boms.map((b: any) => b.id);
  const lineRows = bomIds.length ? await q("SELECT bom_id, kind, consumption, wastage_pct, unit_cost FROM style_bom_lines WHERE bom_id = ANY($1::bigint[])", [bomIds]) : [];
  // revenue: customer invoices for the job's shipments (or tied to the job directly), less credit notes; an invoice counts once per job
  const shipIds = Array.from(new Set(shipOrders.map((r: any) => Number(r.shipment_id))));
  const invs = await q("SELECT id, order_id, shipment_id, kind, subtotal * fx_rate AS sub FROM invoices WHERE status NOT IN ('void','draft') AND kind IN ('customer','customer_credit') AND (order_id = ANY($1::int[]) OR shipment_id = ANY($2::bigint[]))", [ids, shipIds]);
  const shipsByOrder = grp(shipOrders, (r: any) => Number(r.order_id));
  const revenue = new Map<number, number>();
  for (const id of ids) {
    const mine = new Set((shipsByOrder.get(id) || []).map((r: any) => Number(r.shipment_id)));
    let v = 0;
    for (const i of invs) if (Number(i.order_id) === id || (i.shipment_id !== null && mine.has(Number(i.shipment_id)))) v += (i.kind === "customer" ? 1 : -1) * Number(i.sub);
    revenue.set(id, v);
  }
  const f = factoryRow[0] ? await (await import("../costing/index")).effectiveFactory(factoryRow[0].data) : {};
  const by = <T, K extends string | number, V>(rows: T[], k: (r: T) => K, v: (r: T) => V): Map<K, V> => new Map(rows.map((r) => [k(r), v(r)] as [K, V]));
  return {
    rate: factoryRow.length ? minuteRate(f) : 0, factory: f, settings,
    proposals: new Map(props.map((r: any) => [String(r.id), r.data])), boms: new Map(boms.map((b: any) => [String(b.style_id), b])), bomLines: grp(lineRows, (l: any) => String(l.bom_id)) as any, styles: new Map(styles.map((r: any) => [String(r.id), r])),
    shipped: by(shipped, (r: any) => Number(r.order_id), (r: any) => Number(r.n) || 0), lays: by(lays, (r: any) => Number(r.order_id), (r: any) => ({ m: Number(r.m), v: Number(r.v), n: Number(r.lays) })),
    trims: by(trims, (r: any) => Number(r.order_id), (r: any) => ({ rows: Number(r.rows), v: Number(r.v) })), cmtBills: by(cmt, (r: any) => Number(r.order_id), (r: any) => ({ n: Number(r.n), v: Number(r.v) })),
    robotMins: by(mins, (r: any) => String(r.order_id), (r: any) => ({ present: Number(r.present), off: Number(r.off_std), earned: Number(r.earned), days: Number(r.days) })), robotLost: grp(lost, (r: any) => String(r.order_id)) as any,
    other: by(other, (r: any) => Number(r.order_id), (r: any) => ({ n: Number(r.n), v: Number(r.v) })), sheets: by(sheets, (r: any) => Number(r.order_id), (r: any) => Number(r.n)),
    recuts: by(recuts, (r: any) => Number(r.order_id), (r: any) => ({ v: Number(r.v), n: Number(r.n) })), revenue,
  };
}

// What the job was costed at, per bucket and in total. From the costing proposal the job was priced from; else from the style's bill of materials (fabric and trim lines at
// their unit cost, consumption plus wastage) and the style's SMV at the minute rate. Quantities are for the units the costing is applied to (`units`).
function costedOf(job: any, units: number, F: Facts) {
  const rate = F.rate;
  if (job.proposal_id) {
    const p = F.proposals.get(String(job.proposal_id));
    if (p) {
      const c = calcProposal({ ...p, units: String(units) }, F.factory);
      const fabBase = (p.fabricRows || []).reduce((a: number, r: any) => a + n(r.costPerM) * n(r.rating), 0), metresPerUnit = (p.fabricRows || []).reduce((a: number, r: any) => a + n(r.rating), 0) * (1 + n(p.shrinkage) / 100);
      return { source: "proposal", sourceRef: p.style + " (" + p.status + ")", rate: c.rate, perUnit: { fabric: c.fabric, trims: c.trims, cmt: c.cmt, other: c.outwork + c.packaging + c.pattern + c.transport, rejects: c.reject, allowance: c.markup + c.merch + c.finance, price: c.finalCost }, smv: c.smv, fabricMetresPerUnit: metresPerUnit, fabricBase: fabBase, currency: "ZAR" };
    }
  }
  if (job.style_id) {
    const bom = F.boms.get(String(job.style_id));
    const style = F.styles.get(String(job.style_id));
    if (bom) {
      const ls = F.bomLines.get(String(bom.id)) || [];
      const sum = (kinds: string[]) => ls.filter((l) => kinds.includes(l.kind)).reduce((a, l) => a + n(l.consumption) * (1 + n(l.wastage_pct) / 100) * n(l.unit_cost), 0);
      const metres = ls.filter((l) => l.kind === "fabric").reduce((a, l) => a + n(l.consumption) * (1 + n(l.wastage_pct) / 100), 0);
      const smv = style ? n(style.smv) : 0;
      return { source: "bom", sourceRef: (style ? style.style_no : "") + " bill of materials", rate, perUnit: { fabric: sum(["fabric"]), trims: sum(["trim"]), cmt: smv * rate, other: sum(["packaging"]), rejects: 0, allowance: 0, price: null as number | null }, smv, fabricMetresPerUnit: metres, fabricBase: sum(["fabric"]), currency: "ZAR" };
    }
  }
  return { source: "none", sourceRef: "", rate, perUnit: { fabric: 0, trims: 0, cmt: 0, other: 0, rejects: 0, allowance: 0, price: null as number | null }, smv: 0, fabricMetresPerUnit: 0, fabricBase: 0, currency: "ZAR" };
}

function computeAfterCost(job: any, F: Facts) {
  const orderId = Number(job.id);
  const st = F.settings;
  const cut = Number(job.cut_quantity) || 0, ordered = Number(job.ordered_quantity) || 0;
  const shippedUnits = F.shipped.get(orderId) || 0;
  const cutUnits = cut > 0 ? cut : ordered;
  // The basis the figures are on: units cut (the default, and what "both" shows first) or units shipped when there is something shipped.
  const basisUsed: "cut" | "shipped" = st["aftercost.basis"] === "shipped" && shippedUnits > 0 ? "shipped" : "cut";
  const units = basisUsed === "shipped" ? shippedUnits : cutUnits;
  const costed = costedOf(job, units, F);
  const per = costed.perUnit;

  // fabric: metres laid on the job's cut sheets at what each roll cost
  const lay = F.lays.get(orderId) || { m: 0, v: 0, n: 0 };
  const fabricM = lay.m, fabricV = lay.v, haveFabric = lay.n > 0;
  // trims: issued to the job less returned, at the lot's cost
  const tr = F.trims.get(orderId) || { rows: 0, v: 0 };
  const haveTrims = tr.rows > 0, trimsV = tr.v;
  // CMT: the contractor's bills when the job was sent out, else our own minutes at the minute rate
  let cmtActual: number | null = null, cmtInfo: any = {};
  const bills = F.cmtBills.get(orderId);
  if (bills && bills.n > 0) { cmtActual = bills.v; cmtInfo = { contractor: true }; }
  if (cmtActual === null) {
    const m = F.robotMins.get(String(orderId));
    if (m && m.days > 0 && m.present > 0) {
      const byReason = new Map<string, number>(); let lostTotal = 0;
      for (const x of F.robotLost.get(String(orderId)) || []) for (const [k, v] of Object.entries(x.lost || {})) { byReason.set(k, (byReason.get(k) || 0) + Number(v)); lostTotal += Number(v); }
      const top = Array.from(byReason.entries()).sort((a, b) => b[1] - a[1])[0];
      const paid = st["aftercost.rateBasis"] === "onstandard" ? Math.max(0, m.present - m.off) : m.present;
      cmtActual = paid * costed.rate;
      cmtInfo = { stdMinutes: m.earned, actualMinutes: paid, lostMinutes: lostTotal, topLostReason: top ? top[0] : "" };
    }
  }
  // outwork, packaging and other: supplier bills for the job's purchase order lines that are not fabric or trims
  const oth = F.other.get(orderId) || { n: 0, v: 0 };
  // rejects and recuts: what the recuts cost, once there is a cut sheet to have had them
  const sheets = F.sheets.get(orderId) || 0;
  const rec = F.recuts.get(orderId) || { v: 0, n: 0 };

  const rows: BucketVariance[] = [
    bucketVariance("fabric", per.fabric * units, haveFabric ? fabricV : null, { costedQty: costed.fabricMetresPerUnit * units, actualQty: fabricM, costedPrice: costed.fabricMetresPerUnit > 0 ? per.fabric / costed.fabricMetresPerUnit : null, actualPrice: fabricM > 0 ? fabricV / fabricM : null }),
    bucketVariance("trims", per.trims * units, haveTrims ? trimsV : null),
    bucketVariance("cmt", per.cmt * units, cmtActual, { ...cmtInfo, stdMinutes: cmtInfo.stdMinutes ?? costed.smv * units, rate: costed.rate }),
    bucketVariance("other", per.other * units, oth.n > 0 ? oth.v : null),
    bucketVariance("rejects", per.rejects * units, sheets > 0 ? rec.v : null, { recutCost: rec.v }),
  ];
  const captured = rows.filter((r) => r.captured);
  const costedTotal = r2(rows.reduce((a, r) => a + r.costed, 0)), actualTotal = r2(captured.reduce((a, r) => a + (r.actual as number), 0));
  const costedCaptured = r2(captured.reduce((a, r) => a + r.costed, 0));
  const revenue = r2(F.revenue.get(orderId) || 0);
  const priceValue = per.price !== null ? r2(per.price * units) : null;
  // Both bases side by side: the costing per unit times the units cut, and times the units shipped, against the same actual cost. Units that were cut but never shipped
  // (seconds, rejects, still in stock) show up as the gap between them.
  const perUnitCosted = units > 0 ? costedCaptured / units : 0;
  const compare = {
    basis: String(st["aftercost.basis"] || "both"), basisUsed,
    cut: { units: cutUnits, costedCaptured: r2(perUnitCosted * cutUnits), actual: actualTotal, variance: r2(perUnitCosted * cutUnits - actualTotal), actualPerUnit: cutUnits > 0 ? r2(actualTotal / cutUnits * 100) / 100 : null },
    shipped: { units: shippedUnits, costedCaptured: r2(perUnitCosted * shippedUnits), actual: actualTotal, variance: r2(perUnitCosted * shippedUnits - actualTotal), actualPerUnit: shippedUnits > 0 ? r2(actualTotal / shippedUnits * 100) / 100 : null },
    costedPerUnit: r2(perUnitCosted * 100) / 100,
  };
  return {
    compare, basisUsed, unitsCut: cutUnits, unitsShipped: shippedUnits,
    orderId, orderNo: job.order_no, customer: job.customer_name || job.client, style: job.style_name, status: job.status, units, ordered, cut, costedSource: costed.source, costedFrom: costed.sourceRef, minuteRate: r2(costed.rate * 10000) / 10000, proposalId: job.proposal_id || "",
    buckets: rows, costedTotal, costedCaptured, actualTotal, variance: r2(costedCaptured - actualTotal), complete: captured.length === rows.length,
    allowance: r2(per.allowance * units), costedPrice: priceValue, revenue, margin: captured.length && revenue ? r2(revenue - actualTotal) : null, marginPct: captured.length && revenue ? Math.round(((revenue - actualTotal) / revenue) * 1000) / 10 : null,
    costedMarginPct: priceValue ? Math.round(((priceValue - costedTotal - 0) / priceValue) * 1000) / 10 : null,
  };
}

export type AfterCostResult = ReturnType<typeof computeAfterCost>;

/** After-costing for many jobs with a fixed number of queries. Jobs that do not exist are simply missing from the map. */
export async function afterCostMany(orderIds: number[], q: Q = query): Promise<Map<number, AfterCostResult>> {
  const out = new Map<number, AfterCostResult>();
  if (!orderIds.length) return out;
  const jobs = await q("SELECT o.*, c.name AS customer_name FROM orders o LEFT JOIN customers c ON c.id = o.customer_id WHERE o.id = ANY($1::int[])", [orderIds]);
  const F = await loadFacts(jobs, q);
  for (const job of jobs) out.set(Number(job.id), computeAfterCost(job, F));
  return out;
}

export async function afterCost(orderId: number, q: Q = query): Promise<AfterCostResult> {
  const r = (await afterCostMany([orderId], q)).get(orderId);
  if (!r) throw missing("Job");
  return r;
}

export function registerAfterCost(router: IRouter) {
  const view = requirePerm("finance.view");
  const edit = requirePerm("invoice.match");

  router.get("/aftercost/jobs/:id", view, async (req, res) => { try { res.json(await afterCost(Number(req.params.id))); } catch (e) { fail(res, e); } });

  // Say which costing proposal a job was priced from (a job pushed from Costing has this already).
  router.put("/aftercost/jobs/:id/proposal", edit, async (req, res) => {
    try {
      const id = Number(req.params.id), pid = text(req.body && req.body.proposalId, 60);
      if (!(await query("SELECT 1 FROM orders WHERE id = $1", [id])).length) throw missing("Job");
      if (pid && !(await query("SELECT 1 FROM costing_proposals WHERE id = $1", [pid])).length) throw bad("That costing proposal does not exist.");
      await query("UPDATE orders SET proposal_id = $2 WHERE id = $1", [id, pid || null]);
      await audit(req, "link", "job_costing", id, null, { proposalId: pid });
      res.json(await afterCost(id));
    } catch (e) { fail(res, e); }
  });

  // Every job with a costing, how far it is over or under in total and by bucket, and the variance grouped by cause.
  router.get("/aftercost/variance", view, async (req, res) => {
    try {
      const where: string[] = ["(o.proposal_id IS NOT NULL OR o.style_id IS NOT NULL)"]; const vals: unknown[] = [];
      if (isDay(req.query.from)) { vals.push(req.query.from); where.push("COALESCE(NULLIF(o.dispatched_date,''), NULLIF(o.delivery_date,''), '9999') >= $" + vals.length); }
      if (isDay(req.query.to)) { vals.push(req.query.to); where.push("COALESCE(NULLIF(o.dispatched_date,''), NULLIF(o.delivery_date,''), '0000') <= $" + vals.length); }
      if (text(req.query.customerId)) { vals.push(text(req.query.customerId, 60)); where.push("o.customer_id = $" + vals.length); }
      const jobs = await query("SELECT o.id FROM orders o WHERE " + where.join(" AND ") + " ORDER BY o.id LIMIT 300", vals);
      const out: any[] = []; const byCause = new Map<string, { cause: string; kind: string; amount: number; jobs: number }>();
      const byBucket: Record<string, { costed: number; actual: number; variance: number; jobs: number }> = {};
      const many = await afterCostMany(jobs.map((j) => Number(j.id)));
      for (const j of jobs) {
        const a = many.get(Number(j.id));
        if (!a) continue;
        if (!a.buckets.some((b) => b.captured && (b.actual || 0) > 0)) continue; // a job that has spent nothing yet has nothing to compare
        out.push({ orderId: a.orderId, orderNo: a.orderNo, customer: a.customer, style: a.style, status: a.status, source: a.costedSource, costed: a.costedCaptured, actual: a.actualTotal, variance: a.variance, complete: a.complete, revenue: a.revenue, margin: a.margin, marginPct: a.marginPct, buckets: Object.fromEntries(a.buckets.map((b) => [b.bucket, b.variance])) });
        for (const b of a.buckets) if (b.captured && b.variance !== null) {
          const g = byBucket[b.bucket] || { costed: 0, actual: 0, variance: 0, jobs: 0 }; g.costed = r2(g.costed + b.costed); g.actual = r2(g.actual + (b.actual as number)); g.variance = r2(g.variance + b.variance); g.jobs += 1; byBucket[b.bucket] = g;
          if (Math.abs(b.variance) >= 0.005) { const k = b.causeKind + "|" + b.bucket; const c = byCause.get(k) || { cause: BUCKET_LABEL[b.bucket as BucketKey] + ": " + b.causeKind, kind: b.causeKind, amount: 0, jobs: 0 }; c.amount = r2(c.amount + b.variance); c.jobs += 1; byCause.set(k, c); }
        }
      }
      res.json({ jobs: out, byBucket: Object.entries(byBucket).map(([bucket, g]) => ({ bucket, label: BUCKET_LABEL[bucket as BucketKey], ...g })), byCause: Array.from(byCause.values()).sort((a, b) => a.amount - b.amount), totals: { costed: r2(out.reduce((a, r) => a + r.costed, 0)), actual: r2(out.reduce((a, r) => a + r.actual, 0)), variance: r2(out.reduce((a, r) => a + r.variance, 0)) } });
    } catch (e) { fail(res, e); }
  });

  // Freeze what the job looked like after-costing at a point in time (the figures move as bills arrive).
  router.post("/aftercost/jobs/:id/snapshot", edit, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const data = await afterCost(id);
      if (!data.buckets.some((b) => b.captured && (b.actual || 0) > 0)) throw bad("There are no actual costs for this job yet, so there is nothing to freeze.");
      const r = await query("INSERT INTO job_costing_snapshots (order_id, taken_by, note, data) VALUES ($1,$2,$3,$4) RETURNING id, at", [id, text(req.body && req.body.by, 80) || "Demo user", text(req.body && req.body.note, 200), JSON.stringify(data)]);
      await audit(req, "snapshot", "job_costing", id);
      res.status(201).json({ id: Number(r[0].id), at: r[0].at });
    } catch (e) { fail(res, e); }
  });
  router.get("/aftercost/jobs/:id/snapshots", view, async (req, res) => {
    try { res.json((await query("SELECT id, at, taken_by, note, data FROM job_costing_snapshots WHERE order_id = $1 ORDER BY id DESC", [Number(req.params.id)])).map((s) => ({ id: Number(s.id), at: s.at, takenBy: s.taken_by, note: s.note, data: s.data }))); } catch (e) { fail(res, e); }
  });

  // What past jobs of a style actually used, for the next proposal: metres of fabric and minutes of sewing per unit, against what was costed.
  router.get("/aftercost/feedback", view, async (req, res) => {
    try {
      const styleName = text(req.query.style, 120), customer = text(req.query.customer, 120);
      if (!styleName) throw bad("Give the style name.");
      const jobs = await query("SELECT o.id FROM orders o WHERE lower(o.style_name) = lower($1) AND ($2 = '' OR lower(o.client) = lower($2)) ORDER BY o.id DESC LIMIT 12", [styleName, customer.toLowerCase()]);
      const rows: any[] = [];
      const jobIds = jobs.map((j) => Number(j.id));
      const many = await afterCostMany(jobIds);
      const layBy = new Map((await query("SELECT cs.order_id, COALESCE(SUM(l.metres_used),0) AS m FROM cut_lays l JOIN cut_sheets cs ON cs.id = l.cut_sheet_id WHERE cs.order_id = ANY($1::int[]) GROUP BY cs.order_id", [jobIds])).map((r) => [Number(r.order_id), Number(r.m)]));
      const minBy = new Map((await query("SELECT r.order_id, COALESCE(SUM(d.present_minutes),0) AS present FROM robot_run r JOIN robot_dash_daily d ON d.day = r.day AND d.line_id = r.line_id WHERE r.order_id = ANY($1::text[]) GROUP BY r.order_id", [jobIds.map(String)])).map((r) => [String(r.order_id), Number(r.present)]));
      for (const j of jobs) {
        const a = many.get(Number(j.id));
        if (!a) continue;
        const cutQty = a.cut || 0, fabricM = layBy.get(Number(j.id)) || 0, minutes = minBy.get(String(j.id)) || 0;
        if (!(cutQty > 0) || (fabricM === 0 && minutes === 0)) continue;
        rows.push({ orderId: a.orderId, orderNo: a.orderNo, units: cutQty, metresPerUnit: fabricM > 0 ? r2(fabricM / cutQty * 1000) / 1000 : null, minutesPerUnit: minutes > 0 ? r2(minutes / cutQty * 100) / 100 : null, costedFrom: a.costedFrom });
      }
      const avg = (k: string) => { const v = rows.map((r) => r[k]).filter((x) => x !== null); return v.length ? r2(v.reduce((a, b) => a + b, 0) / v.length * 1000) / 1000 : null; };
      res.json({ style: styleName, customer, jobs: rows, avgMetresPerUnit: avg("metresPerUnit"), avgMinutesPerUnit: avg("minutesPerUnit") });
    } catch (e) { fail(res, e); }
  });
}
