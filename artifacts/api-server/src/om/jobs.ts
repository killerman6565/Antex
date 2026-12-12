import type { IRouter } from "express";
import { query, withTx, getPool } from "../lib/pg";
import { saToday } from "../purchasing/util";
import { linkOrderToMasters } from "../ref/resolve";
import { requirePerm } from "../lib/authorization";
import { audit } from "../lib/audit";
import { registerThreadRoutes } from "./thread";
import { registerPlanIssueRoutes } from "./planIssues";

// The job (the orders table) with colours and sizes. Every job has at least one colourway and one row of units. A job made on the
// old screens has one colourway and one row with the size ALL that mirrors its single ordered, cut and dispatched quantities.
// A job with real sizes has a row per colour and size, and the old totals on the orders row are rewritten as the sums of them.

type Q = (text: string, params?: unknown[]) => Promise<any[]>;

const int = (v: unknown) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 0 ? n : 0; };
const money = (v: unknown): number | null => { if (v === null || v === undefined || v === "") return null; const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : null; };
const text = (v: unknown, n = 120) => String(v === undefined || v === null ? "" : v).trim().slice(0, n);

// Runs fn while holding one Postgres advisory lock (a session lock on its own pooled connection). A second caller with the same key waits its turn, so two clicks on
// the same import run one after the other instead of side by side.
export async function withAdvisoryLock<T>(key: number, fn: () => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  let destroy = false;
  try {
    await client.query("SELECT pg_advisory_lock(718310, $1)", [key]);
    try { return await fn(); }
    finally { try { await client.query("SELECT pg_advisory_unlock(718310, $1)", [key]); } catch { destroy = true; } }
  } finally { client.release(destroy); }
}

// Writes one row in the delivery date change log when an import moves a delivery date (the same columns the order screen writes). The customer is taken as the cause, as for a date a customer sends.
export async function logDateChange(orderId: number | string, oldDate: string, newDate: string, by: string, reason = "Date changed by import"): Promise<void> {
  if (!newDate || oldDate === newDate) return;
  try {
    await query("INSERT INTO order_date_changes (order_id, old_date, new_date, reason, notes, changed_by, internal) VALUES ($1,$2,$3,$4,$5,$6,FALSE)", [String(orderId), oldDate || "", newDate, reason, "", by]);
  } catch (e: any) { console.error("[om] could not log the date change:", e.message); }
}

// Rewrites the old single quantities on the job from the units. Does nothing for a job without units.
export async function recomputeOrderTotals(orderId: number, q: Q = query): Promise<void> {
  const sums = await q("SELECT count(*)::int AS n, COALESCE(sum(ordered),0)::int AS ordered, COALESCE(sum(cut),0)::int AS cut, COALESCE(sum(dispatched),0)::int AS dispatched FROM order_units WHERE order_id = $1", [orderId]);
  if (!sums[0] || sums[0].n === 0) return;
  const { ordered, cut, dispatched } = sums[0];
  await q("UPDATE orders SET ordered_quantity = $2::int, cut_quantity = $3::int, dispatched_quantity = $4::int, balance = $2::int - $4::int WHERE id = $1", [orderId, ordered, cut, dispatched]);
  // More than one colour: the old colour column lists them all so the old screens still say something true.
  const cws = await q("SELECT colour FROM order_colourways WHERE order_id = $1 ORDER BY position, id", [orderId]);
  if (cws.length > 1) await q("UPDATE orders SET colour = $2 WHERE id = $1", [orderId, cws.map((c) => c.colour).filter(Boolean).join(", ")]);
}

// Called after a job is created or saved on the old screens. Keeps the one ALL row in step with the job's own quantities; a
// job with a real size matrix keeps its matrix and its totals are recomputed from it (a quantity typed on an old screen for
// such a job is overwritten, the matrix is the truth). Then links the job to its customer, style and colourway.
export async function syncJobFromOrder(orderId: number): Promise<void> {
  try {
    const o = (await query("SELECT colour, ordered_quantity, cut_quantity, dispatched_quantity FROM orders WHERE id = $1", [orderId]))[0];
    if (!o) return;
    const cws = await query("SELECT id FROM order_colourways WHERE order_id = $1", [orderId]);
    const units = await query("SELECT order_colourway_id, size FROM order_units WHERE order_id = $1", [orderId]);
    const colour = text(o.colour);
    if (cws.length === 0) {
      const cw = await query("INSERT INTO order_colourways (order_id, colour, position) VALUES ($1, $2, 0) ON CONFLICT (order_id, colour) DO UPDATE SET colour = EXCLUDED.colour RETURNING id", [orderId, colour]);
      await query("INSERT INTO order_units (order_id, order_colourway_id, size, ordered, cut, dispatched) VALUES ($1, $2, 'ALL', $3, $4, $5) ON CONFLICT DO NOTHING", [orderId, cw[0].id, int(o.ordered_quantity), int(o.cut_quantity), int(o.dispatched_quantity)]);
    } else if (cws.length === 1 && units.length === 1 && units[0].size === "ALL") {
      await query("UPDATE order_colourways SET colour = $2 WHERE id = $1", [cws[0].id, colour]);
      await query("UPDATE order_units SET ordered = $3, cut = $4, dispatched = $5 WHERE order_colourway_id = $1 AND size = $2", [cws[0].id, "ALL", int(o.ordered_quantity), int(o.cut_quantity), int(o.dispatched_quantity)]);
    } else {
      await recomputeOrderTotals(orderId);
    }
    await linkOrderToMasters(orderId);
  } catch (err) {
    console.error("[om] could not sync the job's colours and sizes:", (err as Error).message);
  }
}

const UNIT_FIELDS = ["ordered", "cut", "online", "offline", "perfects", "rejects", "examined", "packed", "dispatched"] as const;
type UnitField = (typeof UNIT_FIELDS)[number];
type UnitRow = Record<UnitField, number> & { size: string; sellingPrice: number | null; costPrice: number | null };

async function readUnits(orderId: number, q: Q = query) {
  const cws = await q("SELECT id, colourway_id, colour, product_type, position FROM order_colourways WHERE order_id = $1 ORDER BY position, id", [orderId]);
  const units = await q("SELECT * FROM order_units WHERE order_id = $1 ORDER BY order_colourway_id, position, size", [orderId]);
  const totals: Record<string, number> = Object.fromEntries(UNIT_FIELDS.map((f) => [f, 0]));
  const colourways = cws.map((c) => ({
    id: Number(c.id), colourwayId: c.colourway_id || "", colour: c.colour, productType: c.product_type || "", position: c.position,
    units: units.filter((u) => Number(u.order_colourway_id) === Number(c.id)).map((u): UnitRow => {
      for (const f of UNIT_FIELDS) totals[f] += Number(u[f]) || 0;
      return { size: u.size, ...(Object.fromEntries(UNIT_FIELDS.map((f) => [f, Number(u[f]) || 0])) as Record<UnitField, number>), sellingPrice: u.selling_price === null ? null : Number(u.selling_price), costPrice: u.cost_price === null ? null : Number(u.cost_price) };
    }),
  }));
  return { colourways, totals, sized: !(colourways.length === 1 && colourways[0].units.length === 1 && colourways[0].units[0].size === "ALL") };
}

const daysBetween = (a: string, b: string) => Math.round((new Date(a + "T00:00:00Z").getTime() - new Date(b + "T00:00:00Z").getTime()) / 86400000);
const todayStr = () => saToday();

// Everything one job card needs: used by the planning board hover, the job lists, the Today page and Management. The prediction
// carries the real prediction (om/prediction.ts) and the state follows from it.
export async function jobSummary(orderId: number) {
  const rows = await query("SELECT o.*, c.name AS customer_name, c.code AS customer_code, s.style_no, s.name AS style_name_master, s.image_path AS style_image FROM orders o LEFT JOIN customers c ON c.id = o.customer_id LEFT JOIN styles s ON s.id = o.style_id WHERE o.id = $1", [orderId]);
  if (!rows.length) return null;
  const o = rows[0];
  const u = await readUnits(orderId);
  const id = String(orderId);

  const done = await query("SELECT step_key FROM critical_path_actuals_v2 WHERE order_id = $1 AND COALESCE(actual_date, '') <> ''", [id]).catch(() => []);
  const doneKeys = new Set(done.map((r) => r.step_key));
  const steps = await query("SELECT key, name, critical, position FROM cp_steps WHERE active ORDER BY position").catch(() => []);
  const critical = steps.filter((s) => s.critical);
  const lastDone = [...critical].reverse().find((s) => doneKeys.has(s.key));
  const next = critical.find((s) => !doneKeys.has(s.key) && (!lastDone || s.position > lastDone.position));
  const late = await query("SELECT late_reason FROM cp_step_details WHERE order_id = $1 AND COALESCE(late_reason, '') <> '' ORDER BY step_key DESC LIMIT 1", [id]).catch(() => []);
  const lastLateReason = late[0] ? late[0].late_reason : "";

  const delivery = text(o.delivery_date);
  const dispatchedDate = text(o.dispatched_date);
  const isDelivered = !!dispatchedDate || /dispatch|deliver/i.test(String(o.status || ""));
  const today = todayStr();
  // The real prediction (planning board, phase 4b) decides late, at risk and on track; the date passed and the last late reason still count.
  let pred: any = null;
  try { pred = await (await import("./prediction")).predictJob(orderId); } catch { pred = null; }
  let aql: any = null;
  try { aql = await (await import("../quality/index")).aqlStatus(orderId); } catch { aql = null; }
  let state: "delivered" | "late" | "at_risk" | "on_track" | "no_date" = "on_track";
  let daysLate = 0;
  let cause = "none";
  if (isDelivered) {
    state = "delivered";
    if (dispatchedDate && delivery) daysLate = Math.max(0, daysBetween(dispatchedDate, delivery));
  } else if (!delivery || o.no_delivery_date) {
    state = "no_date";
  } else if (delivery < today) {
    state = "late"; daysLate = daysBetween(today, delivery); cause = lastLateReason || "date passed";
  } else if (pred && pred.predicted && pred.daysLate > 0) {
    state = "late"; daysLate = pred.daysLate; cause = pred.cause !== "none" ? pred.cause : lastLateReason || "capacity";
  } else if (pred && pred.predicted && pred.daysLate >= -3) {
    state = "at_risk"; cause = lastLateReason || "close to the delivery date";
  } else if (lastLateReason) {
    state = "at_risk"; cause = lastLateReason;
  }

  const t = u.totals;
  return {
    id, orderNo: o.order_no, status: o.status, jobStatus: o.job_status || "Draft",
    customer: { id: o.customer_id || "", name: o.customer_name || o.client, code: o.customer_code || "" },
    style: { id: o.style_id || "", styleNo: o.style_no || o.style_name, name: o.style_name_master || o.style_name, image: o.style_image || "" },
    customerPo: o.customer_po || "", garmentType: o.garment_type, lines: o.production_lines ? String(o.production_lines).split("|").filter(Boolean) : [],
    deliveryDate: delivery, dispatchedDate: dispatchedDate || null,
    colourways: u.colourways.map((c) => ({ colour: c.colour, units: Object.fromEntries(c.units.map((x) => [x.size, x.ordered])) })),
    sized: u.sized,
    units: { ordered: t.ordered, cut: t.cut, online: t.online, offline: t.offline, examined: t.examined, packed: t.packed, dispatched: t.dispatched, rejects: t.rejects },
    progress: ["cut", "online", "offline", "examined", "packed", "dispatched"].map((k) => ({ stage: k, done: t[k], total: t.ordered })),
    onTrack: state === "on_track" || state === "delivered" && daysLate === 0,
    state, daysLate, cause,
    prediction: pred
      ? { method: pred.method, confidence: pred.confidence, predicted: pred.predicted, cause: pred.cause, daysLate: pred.daysLate, startsOn: pred.startsOn, note: pred.note }
      : { method: "none", confidence: "low", predicted: state === "delivered" ? dispatchedDate : delivery || null, cause: "none", daysLate: 0, startsOn: null, note: "No prediction available." },
    aql,
    currentStep: next ? { key: next.key, name: next.name } : null,
    lastCompletedStep: lastDone ? { key: lastDone.key, name: lastDone.name } : null,
    lastLateReason,
    fabric: pred && pred.inputs ? pred.inputs.fabric : null, trims: pred && pred.inputs ? pred.inputs.trims : null,
  };
}

export function registerJobRoutes(app: IRouter) {
  registerThreadRoutes(app);
  registerPlanIssueRoutes(app);
  const orderId = (v: unknown) => { const n = parseInt(String(v), 10); return Number.isFinite(n) ? n : NaN; };

  // Any order number in the system links through here: the number is turned into the job and the page opens on it.
  app.get("/jobs/by-no/:no", requirePerm("jobs.view"), async (req, res) => {
    try {
      const r = await query("SELECT id FROM orders WHERE lower(order_no) = lower($1) ORDER BY id DESC LIMIT 1", [String(req.params.no || "").trim()]);
      if (!r.length) { res.status(404).json({ message: "No job has the number " + String(req.params.no) + "." }); return; }
      res.json({ id: Number(r[0].id) });
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  app.get("/jobs/:id/summary", requirePerm("jobs.view"), async (req, res) => {
    try {
      const id = orderId(req.params.id);
      const s = Number.isNaN(id) ? null : await jobSummary(id);
      if (!s) { res.status(404).json({ message: "Job not found" }); return; }
      res.json(s);
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  // Every document that belongs to one job, from every department, so the job page can show the whole thread in one place and link to each document.
  app.get("/jobs/:id/thread", requirePerm("jobs.view"), async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id)) { res.status(400).json({ message: "A job number is needed." }); return; }
      const safe = <T,>(p: Promise<T[]>) => p.catch(() => [] as T[]);
      const [sos, pos, reqs, sheets, runs, audits, cmt, recuts, rcpt, invs, ships, ncs] = await Promise.all([
        safe(query("SELECT id, so_no AS no, status FROM sales_orders WHERE order_id = $1 ORDER BY id", [id])),
        safe(query("SELECT DISTINCT p.id, p.po_no AS no, p.status FROM purchase_orders p LEFT JOIN purchase_order_lines l ON l.po_id = p.id WHERE p.order_id = $1 OR l.order_id = $1 ORDER BY p.id", [id])),
        safe(query("SELECT id, req_no AS no, status FROM requisitions WHERE order_id = $1 ORDER BY id", [id])),
        safe(query("SELECT id, cut_no AS no, status FROM cut_sheets WHERE order_id = $1 ORDER BY id", [id])),
        safe(query("SELECT r.id, r.order_no AS no FROM bundle_runs r WHERE r.order_no = (SELECT order_no FROM orders WHERE id = $1) ORDER BY r.id", [id])),
        safe(query("SELECT id, audit_no AS no, result FROM aql_audits WHERE order_id = $1 ORDER BY id", [id])),
        safe(query("SELECT id, op_no AS no, status FROM cmt_operations WHERE order_id = $1 ORDER BY id", [id])),
        safe(query("SELECT COUNT(*)::int AS n, COALESCE(SUM(cost),0) AS cost FROM recuts WHERE order_id = $1", [id])),
        safe(query("SELECT id, grn_no AS no FROM fg_receipts WHERE order_id = $1 ORDER BY id", [id])),
        safe(query("SELECT id, inv_no AS no, kind, status FROM invoices WHERE order_id = $1 OR shipment_id IN (SELECT c.shipment_id FROM cartons c JOIN fg_picks p ON p.id = c.pick_id JOIN sales_orders so ON so.id = p.sales_order_id WHERE so.order_id = $1) ORDER BY id", [id])),
        safe(query("SELECT DISTINCT s.id, s.ship_no AS no, s.status FROM shipments s JOIN cartons c ON c.shipment_id = s.id JOIN fg_picks p ON p.id = c.pick_id JOIN sales_orders so ON so.id = p.sales_order_id WHERE so.order_id = $1 ORDER BY s.id", [id])),
        safe(query("SELECT id, status FROM quality_actions WHERE order_id = $1 ORDER BY id", [String(id)])),
      ]);
      const doc = (kind: string, label: string, href: (r: any) => string, rows: any[]) => ({ kind, label, items: rows.map((r) => ({ id: String(r.id), no: r.no || "#" + r.id, status: r.status || r.result || "", href: href(r) })) });
      res.json({ orderId: id, groups: [
        doc("sales", "Sales orders", (r) => "/sales/orders/" + r.id, sos), doc("purchase", "Purchase orders", (r) => "/purchasing/pos/" + r.id, pos), doc("requisition", "Trim requisitions", (r) => "/trims/requisitions/" + r.id, reqs),
        doc("cut", "Cut sheets", (r) => "/cutting/sheets/" + r.id, sheets), doc("bundle", "Bundle runs", (r) => "/robot/bundles/" + r.id, runs), doc("aql", "AQL audits", () => "/quality/aql", audits),
        doc("cmt", "Contractor operations", (r) => "/finance/cmt/" + r.id, cmt), doc("receipt", "Finished goods receipts", () => "/fg/receipts", rcpt), doc("shipment", "Shipments", (r) => "/fg/shipments/" + r.id, ships),
        doc("invoice", "Invoices", (r) => "/finance/invoices/" + r.id, invs), doc("nc", "Quality actions", (r) => "/om/quality/actions/" + r.id, ncs),
      ].filter((g) => g.items.length), recuts: { count: recuts[0] ? recuts[0].n : 0, cost: recuts[0] ? Number(recuts[0].cost) : 0 }, aftercost: "/finance/aftercost/" + id });
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  app.get("/jobs/:id/units", requirePerm("jobs.view"), async (req, res) => {
    try {
      const id = orderId(req.params.id);
      if (Number.isNaN(id) || !(await query("SELECT 1 FROM orders WHERE id = $1", [id])).length) { res.status(404).json({ message: "Job not found" }); return; }
      res.json(await readUnits(id));
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });

  // Replaces the colours and sizes of a job. Counts the screens do not send (online, offline, examined ...) are kept for a colour
  // and size that was already there.
  app.put("/jobs/:id/units", requirePerm("jobs.edit"), async (req, res) => {
    const id = orderId(req.params.id);
    const body = req.body || {};
    const input: any[] = Array.isArray(body.colourways) ? body.colourways : [];
    if (Number.isNaN(id)) { res.status(404).json({ message: "Job not found" }); return; }
    if (!input.length) { res.status(400).json({ message: "A job needs at least one colour." }); return; }
    const seenColours = new Set<string>();
    for (const c of input) {
      const colour = text(c && c.colour);
      if (seenColours.has(colour.toLowerCase())) { res.status(400).json({ message: "The colour " + (colour || "(blank)") + " is listed twice." }); return; }
      seenColours.add(colour.toLowerCase());
      const list: any[] = Array.isArray(c && c.units) ? c.units : [];
      if (!list.length) { res.status(400).json({ message: "Colour " + (colour || "(blank)") + " needs at least one size." }); return; }
      const sizes = new Set<string>();
      for (const x of list) {
        const size = text(x && x.size, 20);
        if (!size) { res.status(400).json({ message: "Every row needs a size (use ALL when there is no size split)." }); return; }
        if (sizes.has(size.toLowerCase())) { res.status(400).json({ message: "The size " + size + " is listed twice for " + (colour || "(blank)") + "." }); return; }
        sizes.add(size.toLowerCase());
        for (const f of UNIT_FIELDS) {
          const v = x[f];
          if (v === undefined || v === null || v === "") continue;
          const n = Number(v);
          if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0) { res.status(400).json({ message: "The " + f + " for " + (colour || "(blank)") + " " + size + " must be a whole number, 0 or more." }); return; }
        }
        for (const f of ["sellingPrice", "costPrice"]) {
          const v = x[f];
          if (v === undefined || v === null || v === "") continue;
          const n = Number(v);
          if (!Number.isFinite(n) || n < 0) { res.status(400).json({ message: "The " + (f === "sellingPrice" ? "selling price" : "cost price") + " for " + (colour || "(blank)") + " " + size + " must be a number, 0 or more." }); return; }
        }
      }
    }
    try {
      const before = await withTx(async (q) => {
        const o = await q("SELECT id FROM orders WHERE id = $1 FOR UPDATE", [id]);
        if (!o.length) return null;
        const oldRows = await q("SELECT c.colour, u.* FROM order_units u JOIN order_colourways c ON c.id = u.order_colourway_id WHERE u.order_id = $1", [id]);
        const kept = new Map(oldRows.map((r) => [String(r.colour).toLowerCase() + "|" + String(r.size).toLowerCase(), r]));
        const oldCw = new Map((await q("SELECT colour, colourway_id, product_type FROM order_colourways WHERE order_id = $1", [id])).map((r) => [String(r.colour).toLowerCase(), r]));
        await q("DELETE FROM order_colourways WHERE order_id = $1", [id]); // units go with them
        let pos = 0;
        for (const c of input) {
          const colour = text(c.colour);
          const prev = oldCw.get(colour.toLowerCase());
          const cw = await q("INSERT INTO order_colourways (order_id, colourway_id, colour, product_type, position) VALUES ($1, $2, $3, $4, $5) RETURNING id", [id, prev ? prev.colourway_id : "", colour, text(c.productType) || (prev ? prev.product_type : ""), pos++]);
          let unitPos = 0;
          for (const x of c.units) {
            const size = text(x.size, 20);
            const old = kept.get(colour.toLowerCase() + "|" + size.toLowerCase());
            const val = (f: string) => (x[f] !== undefined && x[f] !== null && x[f] !== "" ? int(x[f]) : old ? int(old[f]) : 0); // the values were checked above, so int() never has to guess here
            await q(
              "INSERT INTO order_units (order_id, order_colourway_id, size, ordered, cut, online, offline, perfects, rejects, examined, packed, dispatched, selling_price, cost_price, position) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)",
              [id, cw[0].id, size, ...UNIT_FIELDS.map(val), x.sellingPrice !== undefined ? money(x.sellingPrice) : old ? old.selling_price : null, x.costPrice !== undefined ? money(x.costPrice) : old ? old.cost_price : null, unitPos++],
            );
          }
        }
        await recomputeOrderTotals(id, q);
        return { rows: oldRows.length };
      });
      if (!before) { res.status(404).json({ message: "Job not found" }); return; }
      await linkOrderToMasters(id);
      await audit(req, "update", "order_units", String(id), null, { colourways: input.length }).catch(() => {});
      res.json(await readUnits(id));
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });
}
