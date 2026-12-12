import { Router, type IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { requirePerm, requireAdmin } from "../lib/authorization";
import { snapshot, clearSnapshots } from "../lib/snapshot";
import { audit } from "../lib/audit";
import { timelines } from "../om/thread";
import cplink, { mergeActuals, actualsOf } from "./cplink";
import { text, num, fail, bad, missing, saToday } from "../purchasing/util";

// The value chain map (mounted at /api/chain): every job that is not yet delivered, placed in the stage it is really in, with how long it has been there against the time that stage is allowed.
// The stage comes from the records (a purchase order issued, fabric received, a cut sheet started, bundles on a line, finished goods booked in, a shipment), never from a status someone typed, so the map and the records cannot disagree.
// The one thing a person confirms is delivery: a shipped job is marked delivered here (it marks the shipment delivered).
const router: IRouter = Router();
const view = requirePerm("jobs.view");
const edit = requirePerm("fg.ship");
const day = (v: any) => (v ? new Date(v).toISOString().slice(0, 10) : "");
const daysBetween = (a: string, b: string) => Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 864e5));

type Stage = { key: string; label: string; position: number; amber: number; red: number };
async function stages(): Promise<Stage[]> { return (await query("SELECT key, label, position, amber_days, red_days FROM value_chain_stages ORDER BY position")).map((r: any) => ({ key: r.key, label: r.label, position: r.position, amber: r.amber_days, red: r.red_days })); }

async function progressOf(ids: number[]) {
  const out = { mat: new Map<number, [number, number]>(), sewn: new Map<number, [number, number]>(), pack: new Map<number, [number, number]>() };
  if (!ids.length) return out;
  for (const r of await query("SELECT pl.order_id AS oid, COALESCE(SUM(pl.qty_received),0)::float AS d, COALESCE(SUM(pl.qty_ordered),0)::float AS t FROM purchase_order_lines pl JOIN purchase_orders p ON p.id = pl.po_id WHERE pl.order_id = ANY($1::int[]) AND p.status <> 'cancelled' GROUP BY 1", [ids]).catch(() => [])) out.mat.set(Number(r.oid), [Number(r.d), Number(r.t)]);
  for (const r of await query("SELECT o.id AS oid, COALESCE(SUM(CASE WHEN b.off_line <> '' THEN b.qty ELSE 0 END),0)::float AS d, COALESCE(SUM(b.qty),0)::float AS t FROM bundle_runs r JOIN bundles b ON b.run_id = r.id JOIN orders o ON o.order_no = r.order_no WHERE o.id = ANY($1::int[]) GROUP BY 1", [ids]).catch(() => [])) out.sewn.set(Number(r.oid), [Number(r.d), Number(r.t)]);
  for (const r of await query("SELECT so.order_id AS oid, COALESCE(SUM(pl.qty_pick),0)::float AS t, COALESCE((SELECT SUM(cl.qty) FROM carton_lines cl JOIN cartons c ON c.id = cl.carton_id JOIN fg_picks p2 ON p2.id = c.pick_id WHERE p2.sales_order_id IN (SELECT id FROM sales_orders WHERE order_id = so.order_id)),0)::float AS d FROM fg_pick_lines pl JOIN fg_picks p ON p.id = pl.pick_id JOIN sales_orders so ON so.id = p.sales_order_id WHERE so.order_id = ANY($1::int[]) GROUP BY so.order_id", [ids]).catch(() => [])) out.pack.set(Number(r.oid), [Number(r.d), Number(r.t)]);
  return out;
}
function progressFor(stage: string, p: Awaited<ReturnType<typeof progressOf>>, id: number, ordered: number, cut: number, shipped: number): { label: string; done: number; total: number } | null {
  const pick = (label: string, d: number, t: number) => (t > 0 ? { label, done: Math.min(Math.round(d), Math.round(t)), total: Math.round(t) } : null);
  if (["wait_fabric", "wait_trims", "ready_to_cut"].includes(stage)) { const m = p.mat.get(id); return m ? pick("Materials received", m[0], m[1]) : null; }
  if (["cutting", "wait_line"].includes(stage)) return pick("Cut", cut, ordered);
  if (["sewing", "finishing"].includes(stage)) { const s2 = p.sewn.get(id); return s2 ? pick("Sewn", s2[0], s2[1]) : null; }
  if (stage === "ready_to_ship") { const k = p.pack.get(id); return k ? pick("Packed", k[0], k[1]) : null; }
  if (stage === "shipped") return pick("Shipped", shipped, ordered);
  return null;
}

async function compute() {
  const today = saToday(); const st = await stages();
  const jobs = await query("SELECT o.id, o.order_no, o.client, o.style_name, o.colour, o.ordered_quantity, o.cut_quantity, o.dispatched_quantity, o.delivery_date, o.dispatched_date, o.actual_date, o.status, o.material_delivery_date, o.production_start_date, o.production_end_date, o.priority, f.days_late, f.stage_since FROM orders o LEFT JOIN job_facts f ON f.order_id = o.id WHERE o.status !~* 'cancel' AND (COALESCE(o.dispatched_date,'') = '' OR o.dispatched_date >= to_char(current_date - 90, 'YYYY-MM-DD')) ORDER BY o.id");
  const ids = jobs.map((j: any) => Number(j.id));
  const tl = await timelines(ids); const cpActs = await actualsOf(ids);
  // shipments of each job that are shipped and not yet delivered
  const ships = ids.length ? await query("SELECT DISTINCT so.order_id AS oid, s.id, s.ship_no, s.status, s.shipped_at FROM shipments s JOIN sales_orders so ON s.sales_order_ids ? so.id::text WHERE so.order_id = ANY($1::int[]) AND s.status IN ('shipped','delivered')", [ids]).catch(() => []) : [];
  const shipBy = new Map<number, any[]>(); for (const s of ships) shipBy.set(Number(s.oid), [...(shipBy.get(Number(s.oid)) || []), s]);
  const trimsUsed = ids.length ? new Set((await query("SELECT DISTINCT order_id FROM requisitions WHERE order_id = ANY($1::int[])", [ids]).catch(() => [])).map((r: any) => Number(r.order_id))) : new Set<number>();
  // Progress shown on a card is only ever what the records say: nothing is estimated. Materials received, garments cut, garments sewn (bundles off a line), garments packed, garments shipped.
  const prog = await progressOf(ids);
  const cols = new Map<string, any[]>(st.map((s) => [s.key, []])); const delivered: any[] = [];
  const stageOf = new Map(st.map((s) => [s.key, s]));
  for (const j of jobs) {
    const id = Number(j.id); const ev = new Map<string, string>((tl.get(id) || []).map((e) => [e.key, e.at ? day(e.at) : ""])); mergeActuals(ev, cpActs.get(id));
    const has = (k: string) => !!ev.get(k);
    const sh = shipBy.get(id) || []; const openShip = sh.filter((s) => s.status === "shipped"); const doneShip = sh.filter((s) => s.status === "delivered");
    let key: string, since = "";
    if (COALESCE(j.actual_date) || (sh.length && !openShip.length && doneShip.length)) { delivered.push({ id, orderNo: j.order_no, customer: j.client, style: j.style_name, units: j.ordered_quantity, deliveredOn: COALESCE(j.actual_date) ? String(j.actual_date).slice(0, 10) : day(doneShip[0].shipped_at) }); continue; }
    if (openShip.length || has("shipped")) { key = "shipped"; since = day(openShip[0] ? openShip[0].shipped_at : ev.get("shipped")); }
    else if (COALESCE(j.dispatched_date) && !has("received_fg")) { key = "shipped"; since = String(j.dispatched_date).slice(0, 10); }
    else if (has("received_fg")) { key = "ready_to_ship"; since = ev.get("received_fg")!; }
    else if (has("last_off_line")) { key = "finishing"; since = ev.get("last_off_line")!; }
    else if (has("first_on_line")) { key = "sewing"; since = ev.get("first_on_line")!; }
    else if (has("cut_finished")) { key = "wait_line"; since = ev.get("cut_finished")!; }
    else if (has("cut_started")) { key = "cutting"; since = ev.get("cut_started")!; }
    else if (has("fabric_received") && (!trimsUsed.has(id) || has("trims_received"))) { key = "ready_to_cut"; since = [ev.get("fabric_received"), ev.get("trims_received")].filter(Boolean).sort().pop() || ""; }
    else if (has("fabric_received")) { key = "wait_trims"; since = ev.get("fabric_received")!; }
    else if (has("po_issued")) { key = "wait_fabric"; since = ev.get("po_issued")!; }
    else if (![...ev.values()].some(Boolean)) { key = fromStatus(String(j.status || "")); since = j.stage_since ? day(j.stage_since) : fallbackSince(key, j, today); }
    else { key = "not_ordered"; since = ""; }
    const s = stageOf.get(key)!; const age = since ? daysBetween(since, today) : null;
    // Not ordered has no date to count from, so it is judged against the delivery date instead: a job due soon that has not been ordered is the one to worry about.
    let colour: "green" | "amber" | "red" = "green";
    if (age !== null) colour = age >= s.red ? "red" : age >= s.amber ? "amber" : "green";
    else if (j.delivery_date) { const dd = String(j.delivery_date).slice(0, 10); const left = daysBetween(today, dd); const early = s.position <= 6; colour = dd < today ? "red" : early && left <= 14 ? "red" : early && left <= 28 ? "amber" : "green"; }
    const pr = progressFor(key, prog, id, Number(j.ordered_quantity) || 0, Number(j.cut_quantity) || 0, Number(j.dispatched_quantity) || 0);
    cols.get(key)!.push({ progress: pr, id, orderNo: j.order_no, customer: j.client, style: j.style_name, colour: j.colour, units: Number(j.ordered_quantity) || 0, deliveryDate: j.delivery_date || "", since, ageDays: age, colourState: colour, daysLate: j.days_late === null || j.days_late === undefined ? null : Number(j.days_late),
      canConfirm: key === "shipped", shipNo: key === "shipped" && openShip[0] ? openShip[0].ship_no : "" });
  }
  const rank = { red: 0, amber: 1, green: 2 } as Record<string, number>;
  const out = st.map((s) => {
    const list = (cols.get(s.key) || []).sort((a, b) => rank[a.colourState] - rank[b.colourState] || (b.ageDays ?? -1) - (a.ageDays ?? -1));
    return { key: s.key, label: s.label, amberDays: s.amber, redDays: s.red, count: list.length, units: list.reduce((a, j) => a + j.units, 0), red: list.filter((j) => j.colourState === "red").length, amber: list.filter((j) => j.colourState === "amber").length, oldestDays: list.reduce((m, j) => Math.max(m, j.ageDays ?? 0), 0), jobs: list.slice(0, 60), more: Math.max(0, list.length - 60) };
  });
  delivered.sort((a, b) => String(b.deliveredOn).localeCompare(String(a.deliveredOn)));
  return { asOf: new Date().toISOString(), today, stages: out, delivered: delivered.slice(0, 30), deliveredCount: delivered.length, totals: { jobs: out.reduce((a, s) => a + s.count, 0), red: out.reduce((a, s) => a + s.red, 0), amber: out.reduce((a, s) => a + s.amber, 0), units: out.reduce((a, s) => a + s.units, 0) } };
}
// A job with no records behind it yet (nothing ordered, received, cut or sewn in the system) is placed by the status someone typed on it. Once records exist they decide.
function fromStatus(st: string): string {
  const x = st.toLowerCase();
  if (/part delivered|dispatch/.test(x)) return "shipped"; if (/ready to go/.test(x)) return "ready_to_ship"; if (/pack|finish/.test(x)) return "finishing";
  if (/on-?line|sew|outwork/.test(x)) return "sewing"; if (/^cut$|cut done|cutting done/.test(x) || /paused/.test(x)) return "wait_line"; if (/cutting|cut /.test(x)) return "cutting";
  if (/material received|prepping|issued for cutting|ready to cut/.test(x)) return "ready_to_cut"; if (/await|waiting|on order|ordered/.test(x)) return "wait_fabric"; return "not_ordered";
}
// For a job placed by its status, the date it reached that stage is taken from the job's own dates when it has them (materials in, production start and end, dispatch), never from a date in the future.
function fallbackSince(key: string, j: any, today: string): string {
  const pick = (...v: any[]) => { for (const x of v) { const d = x ? String(x).slice(0, 10) : ""; if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d <= today) return d; } return ""; };
  if (key === "ready_to_cut" || key === "cutting" || key === "wait_line") return pick(j.material_delivery_date);
  if (key === "sewing") return pick(j.production_start_date, j.material_delivery_date);
  if (key === "finishing" || key === "ready_to_ship") return pick(j.production_end_date, j.production_start_date);
  if (key === "shipped") return pick(j.dispatched_date);
  return "";
}
function COALESCE(v: any) { return v !== null && v !== undefined && String(v).trim() !== ""; }

export const chainMap = () => snapshot("chain", compute);

router.get("/map", view, async (_req, res) => { try { res.json(await chainMap()); } catch (e) { fail(res, e); } });
router.get("/stages", view, async (_req, res) => { try { res.json(await stages()); } catch (e) { fail(res, e); } });
router.put("/stages", requireAdmin, async (req, res) => {
  try {
    const list = Array.isArray(req.body && req.body.stages) ? req.body.stages : null; if (!list) throw bad("Send the stages.");
    for (const s of list) {
      const a = num(s.amberDays), r = num(s.redDays); if (a === null || r === null || a < 0 || r < a) throw bad("For each stage the red days must be the same as or more than the amber days.");
      const u = await query("UPDATE value_chain_stages SET amber_days = $2, red_days = $3 WHERE key = $1 RETURNING 1", [text(s.key, 30), Math.round(a), Math.round(r)]); if (!u.length) throw missing("Stage " + s.key);
    }
    await audit(req, "update", "value_chain_stages", "all"); res.json({ ok: true });
  } catch (e) { fail(res, e); }
});
// A person confirms delivery: the shipment is marked delivered, and the job leaves the map.
router.post("/delivered", edit, async (req, res) => {
  try {
    const oid = Number(req.body && req.body.orderId); const by = text(req.body && req.body.by, 80) || "Demo user"; if (!oid) throw bad("Which job arrived?");
    const o = (await query("SELECT id, status, dispatched_date, actual_date FROM orders WHERE id = $1", [oid]))[0]; if (!o) throw missing("Job");
    // Both changes are made together or not at all. A job can only be confirmed when it is in the shipped stage: it has a shipment on its way, or it is marked dispatched.
    const sh = await withTx(async (q) => {
      const rows = await q("UPDATE shipments SET status = 'delivered', pod_ref = COALESCE(NULLIF(pod_ref,''), $2) WHERE status = 'shipped' AND sales_order_ids ?| ARRAY(SELECT id::text FROM sales_orders WHERE order_id = $1) RETURNING id", [oid, "Confirmed on the value chain map by " + by]);
      const dispatched = COALESCE(o.dispatched_date) || fromStatus(String(o.status || "")) === "shipped";
      if (!rows.length && !dispatched && !COALESCE(o.actual_date)) throw bad("This job is not in the shipped stage yet: it has no shipment on its way and is not marked dispatched.");
      await q("UPDATE orders SET actual_date = COALESCE(NULLIF(actual_date,''), $2) WHERE id = $1", [oid, saToday()]);
      return rows;
    });
    await audit(req, "update", "orders", String(oid), null, { delivered: true, shipments: sh.length }); await clearSnapshots("chain"); res.json({ ok: true, shipmentsMarked: sh.length });
  } catch (e) { fail(res, e); }
});
router.use("/", cplink);
export default router;
