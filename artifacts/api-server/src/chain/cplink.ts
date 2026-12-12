import { Router, type IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { audit } from "../lib/audit";
import { snapshot, clearSnapshots } from "../lib/snapshot";
import { timelines } from "../om/thread";
import { schedules } from "../om/cpSync";
import { orderStepFlags, readinessState, getConfig } from "../om/controlPanel";
import { text, num, fail, bad, missing, saToday, isDay } from "../purchasing/util";

// The value chain board and the critical path are two views of one thing. A card on the board is in a stage because records (or a critical path date) say a step was done; a critical path
// step is done because a person dated it, or a record shows it happened, or a card was moved on the board. This file is the link:
//   STEP_EVENT        which critical path step is the same fact as which event in a job's timeline
//   STAGE_STEPS       the steps that are done by entering each stage of the board
//   syncCpFromRecords dates the critical path steps from the records, never over a date a person typed (the nightly run, and a button)
//   move-plan, move   moving a card forward asks for exactly what those steps need (a date, an approval, a late reason, a quantity, a readiness override) and writes the dates
//   cp-flags          what is overdue or slipping on every open job, for the order list and the cards
export const STEP_EVENT: Record<string, string> = { fabpo: "po_issued", fabrecv: "fabric_received", trimrecv: "trims_received", cutissue: "fabric_issued", s16: "cut_finished", s17a: "first_on_line", s17: "last_off_line", s19: "aql_passed", s18: "received_fg", s21: "shipped" };
export const STAGE_STEPS: Record<string, string[]> = { wait_fabric: ["fabpo"], wait_trims: ["fabrecv"], ready_to_cut: ["fabrecv", "trimrecv"], cutting: ["cutissue"], wait_line: ["s16"], sewing: ["s17a"], finishing: ["s17"], ready_to_ship: ["s19", "s18"], shipped: ["s21"] };
// What to pass on, and to whom, when a job enters a stage. Printed as the handover slip. Plain words, one line each.
export const CHECKLIST: Record<string, { to: string; items: string[] }> = {
  wait_fabric: { to: "Purchasing and the fabric store", items: ["Fabric order sent to the supplier", "Delivery date confirmed in writing", "Stores know a delivery is coming"] },
  wait_trims: { to: "Trims store", items: ["Fabric received and checked", "Trims list agreed with the style", "Anything short has been ordered"] },
  ready_to_cut: { to: "Cutting", items: ["Fabric and trims in stores and checked", "Cut sheet raised", "Pattern and marker ready"] },
  cutting: { to: "Cutting", items: ["Fabric issued by roll and signed for", "Cut sheet and marker with the cutter", "Shade and lot noted"] },
  wait_line: { to: "The sewing line", items: ["Cut work counted by size", "Bundles ticketed", "Trims with the bundles"] },
  sewing: { to: "Sewing", items: ["Bundle tickets on the line", "Sample, work instructions and measurements at the line", "First garment checked"] },
  finishing: { to: "Finishing and examining", items: ["All bundles off the line counted", "Rejects and rework counted and handed over"] },
  ready_to_ship: { to: "Packing and despatch", items: ["Final audit passed", "Packed to the order and size split", "Cartons labelled and counted"] },
  shipped: { to: "The customer", items: ["Delivery note signed", "Carrier and vehicle recorded", "Invoice raised"] },
};
const router: IRouter = Router();
const view = requirePerm("jobs.view");
const edit = requirePerm("jobs.move");

async function stagePositions(): Promise<{ key: string; label: string; position: number }[]> {
  return (await query("SELECT key, label, position FROM value_chain_stages ORDER BY position")).map((r: any) => ({ key: r.key, label: r.label, position: Number(r.position) }));
}

/** Add what the critical path says to a job's timeline events, where the records do not already say it. */
export function mergeActuals(ev: Map<string, string>, acts: Record<string, string> | undefined) {
  if (!acts) return;
  for (const [step, evk] of Object.entries(STEP_EVENT)) { const d = acts[step]; if (d && !ev.get(evk)) ev.set(evk, String(d).slice(0, 10)); }
  if (acts.cutissue && !ev.get("cut_started")) ev.set("cut_started", String(acts.cutissue).slice(0, 10));
}
export async function actualsOf(ids: number[]): Promise<Map<number, Record<string, string>>> {
  const out = new Map<number, Record<string, string>>(); if (!ids.length) return out;
  for (const r of await query("SELECT order_id, step_key, actual_date FROM critical_path_actuals_v2 WHERE order_id = ANY($1::text[])", [ids.map(String)])) { const id = Number(r.order_id); const m = out.get(id) || {}; m[r.step_key] = r.actual_date; out.set(id, m); }
  return out;
}

// ---------------------------------------------------------------- dates from records
/** Dates every open job's critical path steps from the records (never over a typed date). Returns how many dates were added. */
export async function syncCpFromRecords(): Promise<number> {
  const jobs = await query("SELECT id, dispatched_quantity FROM orders WHERE COALESCE(dispatched_date,'') = '' AND status NOT ILIKE '%cancel%' AND status NOT ILIKE '%dispatch%'");
  const ids = jobs.map((j: any) => Number(j.id)); if (!ids.length) return 0;
  const tl = await timelines(ids); const acts = await actualsOf(ids); const dq = new Map(jobs.map((j: any) => [Number(j.id), Number(j.dispatched_quantity) || 0]));
  let n = 0;
  await withTx(async (q) => {
    for (const id of ids) {
      const have = acts.get(id) || {}; const events = tl.get(id) || [];
      for (const [step, evk] of Object.entries(STEP_EVENT)) {
        if (have[step]) continue; const e = events.find((x) => x.key === evk); if (!e || !e.at) continue;
        if (step === "s21" && !(dq.get(id) || 0 > 0)) continue; // a dispatch date needs the dispatched quantity first, as on the Job steps page
        const flags = await orderStepFlags(String(id), step);
        if (flags.gate) { const rs = await readinessState(String(id)); if (rs.open.length) continue; } // a step behind the readiness check is never dated around it
        const day = new Date(new Date(e.at).getTime() + 2 * 3600e3).toISOString().slice(0, 10);
        await q("INSERT INTO critical_path_actuals_v2 (order_id, step_key, actual_date, source, by_user) VALUES ($1,$2,$3,'records','') ON CONFLICT (order_id, step_key) DO NOTHING", [String(id), step, day]); n++;
      }
    }
  });
  if (n) await clearSnapshots("chain");
  return n;
}
router.post("/sync-from-records", edit, async (req, res) => { try { const n = await syncCpFromRecords(); await audit(req, "update", "critical_path", "sync", null, { added: n }); res.json({ added: n }); } catch (e) { fail(res, e); } });

// ---------------------------------------------------------------- moving a card
async function jobAndPlan(orderId: number, toKey: string) {
  const o = (await query("SELECT id, order_no, client, style_name, ordered_quantity, delivery_date, dispatched_quantity FROM orders WHERE id = $1", [orderId]))[0]; if (!o) throw missing("Job");
  const stages = await stagePositions(); const to = stages.find((s) => s.key === toKey); if (!to) throw bad("That is not a stage of the board.");
  const { chainMap } = await import("./index"); const map: any = await chainMap();
  const fromCol = (map.stages || []).find((s: any) => (s.jobs || []).some((j: any) => Number(j.id) === orderId)); const from = fromCol ? stages.find((s) => s.key === fromCol.key) : null;
  if (!from) throw bad("This job is not on the board (it may already be delivered).");
  if (to.position <= from.position) throw bad("A card only moves forward. To take a step back, remove its date on the Job steps page.");
  const keys: string[] = []; for (const s of stages.filter((x) => x.position > from.position && x.position <= to.position)) for (const k of STAGE_STEPS[s.key] || []) if (!keys.includes(k)) keys.push(k);
  const sched = await schedules({ orderId: String(orderId) }); const acts = (await actualsOf([orderId])).get(orderId) || {};
  const base = await query("SELECT key, name, owner_role, manager_role, needs_outcome, needs_late_reason, needs_readiness, is_dispatch FROM cp_steps WHERE key = ANY($1::text[])", [keys]);
  const today = saToday(); const cfg = await getConfig(); const rs = await readinessState(String(orderId));
  const steps = keys.filter((k) => !acts[k]).map((k) => {
    const b: any = base.find((x: any) => x.key === k) || {}; const sc: any = sched.find((x: any) => x.stepKey === k) || {};
    const target = sc.targetDate || ""; const late = target && target < today;
    return { key: k, name: b.name || k, ownerRole: b.owner_role || "", managerRole: b.manager_role || "", targetDate: target, projectedDate: sc.projectedDate || "", late: !!late, daysLate: late ? Math.round((new Date(today).getTime() - new Date(target).getTime()) / 864e5) : 0,
      needsOutcome: !!b.needs_outcome, needsLateReason: !!b.needs_late_reason, needsQty: !!b.is_dispatch && !(Number(o.dispatched_quantity) > 0), isDispatch: !!b.is_dispatch, gated: !!b.needs_readiness && rs.open.length > 0, readinessOpen: b.needs_readiness ? rs.open : [], defaultDate: today };
  });
  return { order: { id: Number(o.id), orderNo: o.order_no, customer: o.client, style: o.style_name, units: Number(o.ordered_quantity) || 0, deliveryDate: o.delivery_date || "", dispatchedQuantity: Number(o.dispatched_quantity) || 0 }, from, to, steps, lateReasons: (cfg.settings.lateReasons || []) as string[], handover: CHECKLIST[toKey] || { to: to.label, items: [] } };
}
router.get("/move-plan", view, async (req, res) => { try { res.json(await jobAndPlan(Number(req.query.orderId), text(req.query.to, 30))); } catch (e) { fail(res, e); } });

router.post("/move", edit, async (req, res) => {
  try {
    const b = req.body || {}; const orderId = Number(b.orderId); const by = text(b.by, 80) || "Demo user"; const plan = await jobAndPlan(orderId, text(b.to, 30)); const today = saToday();
    const given = new Map<string, any>((Array.isArray(b.steps) ? b.steps : []).map((s: any) => [String(s.key), s]));
    const qty = num(b.dispatchedQty);
    for (const s of plan.steps) {
      const g = given.get(s.key); if (!g) throw bad("Give the date for " + s.name + ".");
      if (!isDay(g.date)) throw bad(s.name + ": the date must be a day.");
      if (String(g.date) > today) throw bad(s.name + ": the date cannot be in the future.");
      if (s.needsOutcome && !["pass", "fail", "resubmit", "cancel"].includes(String(g.outcome))) throw bad(s.name + ": say how it ended (passed, failed, resubmit or cancelled).");
      if (["fail", "resubmit", "cancel"].includes(String(g.outcome)) && !text(g.failReason, 300)) throw bad(s.name + ": say why.");
      if (s.late && s.needsLateReason && !text(g.lateReason, 100)) throw bad(s.name + " is late: choose the reason.");
      if (g.lateReason && !plan.lateReasons.includes(String(g.lateReason))) throw bad("Choose a late reason from the list.");
      if (s.needsQty && !(qty !== null && qty > 0)) throw bad("Enter the quantity dispatched.");
      if (s.gated) { const ov = text(b.overrideReason, 200); const has = (await query("SELECT 1 FROM cp_readiness_override WHERE order_id = $1", [String(orderId)])).length; if (!has && !ov) throw bad("The production readiness check is incomplete (" + s.readinessOpen.length + " open: " + s.readinessOpen.slice(0, 3).join(", ") + "). Complete it, or record a manager override with a reason."); }
    }
    await withTx(async (q) => {
      for (const s of plan.steps) {
        const g = given.get(s.key);
        if (s.gated && text(b.overrideReason, 200)) await q("INSERT INTO cp_readiness_override (order_id, by_user, reason) VALUES ($1,$2,$3) ON CONFLICT (order_id) DO NOTHING", [String(orderId), by, text(b.overrideReason, 200)]);
        if (s.needsQty && qty) await q("UPDATE orders SET dispatched_quantity = $2 WHERE id = $1", [orderId, Math.round(qty)]);
        await q("INSERT INTO critical_path_actuals_v2 (order_id, step_key, actual_date, source, by_user) VALUES ($1,$2,$3,'kanban',$4) ON CONFLICT (order_id, step_key) DO UPDATE SET actual_date = EXCLUDED.actual_date, source = 'kanban', by_user = EXCLUDED.by_user, updated_at = now()", [String(orderId), s.key, String(g.date), by]);
        if (g.outcome || g.lateReason) await q("INSERT INTO cp_step_details (order_id, step_key, skipped, outcome, fail_reason, late_reason, late_notes) VALUES ($1,$2,false,$3,$4,$5,$6) ON CONFLICT (order_id, step_key) DO UPDATE SET outcome = COALESCE(EXCLUDED.outcome, cp_step_details.outcome), fail_reason = COALESCE(EXCLUDED.fail_reason, cp_step_details.fail_reason), late_reason = COALESCE(EXCLUDED.late_reason, cp_step_details.late_reason), late_notes = COALESCE(EXCLUDED.late_notes, cp_step_details.late_notes)", [String(orderId), s.key, g.outcome || null, text(g.failReason, 300) || null, text(g.lateReason, 100) || null, text(g.lateNotes, 300) || null]);
      }
    });
    await audit(req, "update", "orders", String(orderId), { stage: plan.from.key }, { stage: plan.to.key, steps: plan.steps.map((s) => s.key) });
    await clearSnapshots("chain"); await clearSnapshots("cpflags");
    res.json({ ok: true, from: plan.from.label, to: plan.to.label, steps: plan.steps.length, handover: plan.handover, order: plan.order });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- warnings for the order list and the cards
async function computeFlags() {
  const sc = await schedules(); const today = saToday(); const by = new Map<string, any[]>();
  for (const r of sc) { const l = by.get(r.orderId) || []; l.push(r); by.set(r.orderId, l); }
  const out: Record<string, any> = {};
  for (const [id, rows] of by) {
    const open = rows.filter((r) => !r.actualDate); const overdue = open.filter((r) => r.targetDate && r.targetDate < today);
    const worst = overdue.sort((a, b) => b.daysOverdue - a.daysOverdue)[0]; const next = open[0]; const disp = rows.find((r) => r.isDispatch);
    const slip = disp && disp.projectedDate && disp.deliveryDate ? Math.round((new Date(disp.projectedDate).getTime() - new Date(disp.deliveryDate).getTime()) / 864e5) : 0;
    const colour = overdue.some((r) => r.critical && r.daysOverdue >= 3) || slip > 0 ? "red" : overdue.length ? "amber" : "green";
    out[id] = { overdue: overdue.length, worstStep: worst ? worst.stepName : "", worstDaysLate: worst ? worst.daysOverdue : 0, worstOwner: worst ? worst.ownerRole : "", nextStep: next ? next.stepName : "", nextDue: next ? next.targetDate : "", projectedDispatch: disp ? disp.projectedDate || "" : "", deliveryDate: disp ? disp.deliveryDate : "", slipDays: slip, colour };
  }
  return out;
}
router.get("/cp-flags", view, async (_req, res) => { try { res.json(await snapshot("cpflags", computeFlags)); } catch (e) { fail(res, e); } });

export default router;
