import { query } from "../lib/pg";
import { saToday } from "../purchasing/util";
import { raiseCall, closeRuleCalls } from "./lib";

// Calls raised from data, not from people. Checked every half hour (and by the button in Settings), against the same numbers the screens show:
// a job predicted late, a critical path step well overdue, a failed AQL audit, stock below its minimum, a bill held, a machine with a third breakdown this month, and a line two hours under
// target with no reason given. A call raised by a rule is never raised twice while it is open, and closes itself when the condition clears.
export async function runCallRules(): Promise<Record<string, number>> {
  const made: Record<string, number> = {};
  const today = saToday();
  // Every row that still meets the rule is kept (so its open call stays open, acknowledgements and all); cap only limits how many NEW calls one run creates.
  const sweep = async (type: string, found: { key: string; note: string; orderId?: number | null; lineId?: string; machineId?: string; link?: string; forRole?: string }[], cap = 100) => {
    const keep = new Set<string>(); let n = 0;
    const openKeys = new Set<string>((await query("SELECT rule_key FROM calls WHERE type = $1 AND status <> 'done' AND rule_key <> ''", [type])).map((r: any) => String(r.rule_key)));
    for (const f of found) {
      const key = type + ":" + f.key; keep.add(key);
      if (openKeys.has(key) || n >= cap) continue;
      if (await raiseCall({ type, ruleKey: key, note: f.note, orderId: f.orderId ?? null, lineId: f.lineId, machineId: f.machineId, link: f.link, forRole: f.forRole, source: "rule", by: "System" })) n++;
    }
    const closed = await closeRuleCalls(keep, type);
    made[type] = n; if (closed) made[type + "_closed"] = closed;
  };

  // 1 jobs predicted late (from the stored daily facts)
  try {
    const rows = await query("SELECT f.order_id, f.days_late, f.cause, o.order_no, o.client FROM job_facts f JOIN orders o ON o.id = f.order_id WHERE f.open AND f.days_late > 0 ORDER BY f.days_late DESC");
    const role: Record<string, string> = { fabric: "buyer", trims: "trims", capacity: "planner", rate: "supervisor", quality: "quality" };
    await sweep("job_late", rows.map((r) => ({ key: String(r.order_id), orderId: Number(r.order_id), note: r.order_no + " (" + r.client + ") is predicted " + r.days_late + " days late. Cause: " + r.cause + ".", link: "/om/jobs/" + r.order_id, forRole: role[r.cause] || "planner" })), 200);
  } catch (e: any) { console.error("[calls] job_late rule:", e.message); }

  // 2 critical path steps overdue by more than five days
  try {
    const { schedules } = await import("../om/cpSync");
    const rows = (await schedules()).filter((r: any) => !r.actualDate && r.daysOverdue > 5).sort((a: any, b: any) => b.daysOverdue - a.daysOverdue);
    await sweep("step_overdue", rows.map((r: any) => ({ key: r.orderId + ":" + r.stepKey, orderId: Number(r.orderId), note: (r.orderNo || "Job " + r.orderId) + ": " + (r.stepName || r.stepKey) + " is " + r.daysOverdue + " days overdue.", link: "/om/jobs/" + r.orderId, forRole: r.ownerRole || "planner" })), 60);
  } catch (e: any) { console.error("[calls] step_overdue rule:", e.message); }

  // 3 failed AQL audits (the latest audit of a job failed: shipment is held)
  try {
    const rows = await query("SELECT DISTINCT ON (a.order_id) a.order_id, a.audit_no, a.result, o.order_no FROM aql_audits a JOIN orders o ON o.id = a.order_id ORDER BY a.order_id, a.at DESC");
    await sweep("aql_failed", rows.filter((r) => r.result === "fail").map((r) => ({ key: String(r.order_id), orderId: Number(r.order_id), note: r.order_no + ": audit " + r.audit_no + " failed. The shipment is held until a re-audit passes.", link: "/quality/aql" })));
  } catch (e: any) { console.error("[calls] aql_failed rule:", e.message); }

  // 4 stock below the minimum level
  try {
    const rows = await query("SELECT i.id, i.code, i.name, i.min_level, COALESCE(s.q, 0) AS on_hand FROM items i LEFT JOIN (SELECT item_id, SUM(qty) AS q FROM stock_txns GROUP BY item_id) s ON s.item_id = i.id WHERE i.active AND i.min_level > 0 AND COALESCE(s.q, 0) < i.min_level");
    await sweep("stock_low", rows.map((r) => ({ key: r.id, note: r.code + " " + r.name + ": " + Math.round(Number(r.on_hand)) + " on hand, minimum " + Math.round(Number(r.min_level)) + ".", link: "/purchasing/requirements" })), 100);
  } catch (e: any) { console.error("[calls] stock_low rule:", e.message); }

  // 5 supplier bills held
  try {
    const rows = await query("SELECT id, inv_no, reference, dispute_note FROM invoices WHERE direction = 'in' AND status = 'disputed'");
    await sweep("bill_disputed", rows.map((r) => ({ key: String(r.id), note: "Bill " + (r.reference || r.inv_no) + " is held. " + (r.dispute_note || ""), link: "/finance/match" })), 100);
  } catch (e: any) { console.error("[calls] bill_disputed rule:", e.message); }

  // 6 a machine with a third breakdown this month
  try {
    const rows = await query("SELECT b.machine_id, m.asset_no, m.type_name, m.line_id, count(*)::int AS n FROM breakdowns b JOIN machines m ON m.id = b.machine_id WHERE b.reported_at >= date_trunc('month', now()) GROUP BY 1,2,3,4 HAVING count(*) >= 3");
    await sweep("machine_repeat", rows.map((r) => ({ key: r.machine_id + ":" + today.slice(0, 7), machineId: r.machine_id, lineId: r.line_id, note: r.asset_no + " (" + r.type_name + ") has broken down " + r.n + " times this month. Look for the cause, not the symptom.", link: "/maintenance/machines" })));
  } catch (e: any) { console.error("[calls] machine_repeat rule:", e.message); }

  // 7 a line two hours in a row under 80% of target today with no reason given for those hours
  try {
    const { getConfig } = await import("../robot/index");
    const cfg = await getConfig();
    const { shiftFor } = await import("@workspace/production-calc");
    const slots: { id: string }[] = (() => { const r = shiftFor(cfg.shift, today); return r.working ? r.slots : []; })();
    const sc = await query("SELECT line_id, slot_id, value FROM robot_scores WHERE day = $1", [today]);
    const tg = await query("SELECT line_id, target FROM robot_targets WHERE day = $1", [today]);
    const rs = await query("SELECT line_id, slot_id FROM robot_hour_reasons WHERE day = $1", [today]);
    const target = new Map(tg.map((t: any) => [t.line_id, Number(t.target)])), val = new Map(sc.map((s: any) => [s.line_id + "|" + s.slot_id, Number(s.value)])), why = new Set(rs.map((r: any) => r.line_id + "|" + r.slot_id));
    const found: { key: string; note: string; lineId: string; link: string }[] = [];
    for (const [line, t] of target) {
      if (!(t > 0)) continue;
      for (let i = 1; i < slots.length; i++) {
        const a = slots[i - 1].id, b = slots[i].id;
        const va = val.get(line + "|" + a), vb = val.get(line + "|" + b);
        if (va === undefined || vb === undefined) continue;
        if (va < t * 0.8 && vb < t * 0.8 && !why.has(line + "|" + a) && !why.has(line + "|" + b)) { found.push({ key: line + ":" + today, lineId: line, note: "Two hours in a row under 80% of target and no reason entered.", link: "/robot/entry" }); break; }
      }
    }
    await sweep("line_under", found);
  } catch (e: any) { console.error("[calls] line_under rule:", e.message); }

  // 8 tomorrow's style change is not ready (red lights only: something that stops the line from starting)
  try {
    const { changeoverReadiness } = await import("../robot/flow");
    const { getConfig, pool } = await import("../robot/index");
    const co = await changeoverReadiness(pool, () => getConfig(), 2);
    await sweep("changeover_not_ready", co.changes.filter((c: any) => c.light === "red").map((c: any) => ({ key: c.lineId + ":" + c.startDay, lineId: c.lineId, orderId: Number(c.orderId) || null, note: c.lineName + " changes to " + c.orderNo + " on " + c.startDay + ": " + c.checks.filter((k: any) => !k.ok && k.level === "red").map((k: any) => k.text).join("; ") + ".", link: "/robot/changeover" })));
  } catch (e: any) { console.error("[calls] changeover rule:", e.message); }
  // 9 a line short of cut work (below its minimum)
  try {
    const { flowByLine } = await import("../robot/flow");
    const { pool, getConfig } = await import("../robot/index");
    const cfg = await getConfig(); const f = await flowByLine(pool);
    const pace = (await query("SELECT line_id, round(avg(total))::int AS daily FROM robot_dash_daily WHERE line_id <> '_factory' AND total > 0 AND day >= to_char(current_date - 10, 'YYYY-MM-DD') GROUP BY line_id")).map((p: any) => [p.line_id, Number(p.daily)] as [string, number]);
    const lim = new Map((await query("SELECT * FROM flow_limits")).map((x: any) => [x.line_id, Number(x.min_units)] as [string, number]));
    // only lines that track their cut work in bundles are checked: a line with no bundles at all has nothing to run low
    const low = pace.filter(([id, daily]) => !!f.lines[id] && f.lines[id].waiting < (lim.has(id) ? (lim.get(id) as number) : daily) && !!(cfg.lines || []).find((l: any) => l.id === id));
    await sweep("flow_low", low.map(([id]) => ({ key: id + ":" + today, lineId: id, note: "Less than a day of cut work is waiting for this line.", link: "/robot/flow" })));
  } catch (e: any) { console.error("[calls] flow_low rule:", e.message); }
  // 11 a line over its in-line defect limit in the last two hours (bundles off the line and their rejects)
  try {
    const { getSettings } = await import("../appSettings"); const set = await getSettings(); const red = Number(set["quality.inlineRedPct"] ?? 6);
    const rows = await query("SELECT r.line_id, COALESCE(sum(b.qty),0)::int AS units, COALESCE(sum(b.rejects),0)::int AS rejects FROM bundles b JOIN bundle_runs r ON r.id = b.run_id WHERE b.off_line >= $1 AND r.line_id <> '' GROUP BY 1 HAVING sum(b.qty) >= 20", [new Date(Date.now() - 2 * 3600e3).toISOString()]);
    await sweep("inline_red", rows.filter((r: any) => (r.rejects / r.units) * 100 >= red).map((r: any) => ({ key: r.line_id + ":" + today, lineId: r.line_id, note: Math.round((r.rejects / r.units) * 1000) / 10 + "% defects at the line check in the last two hours (" + r.rejects + " of " + r.units + ").", link: "/quality/inline" })));
  } catch (e: any) { console.error("[calls] inline rule:", e.message); }
  // 12 a job the customer can see is late or at risk inside the factory but has not been published as such: tell the customer
  try {
    const rows = await query("SELECT f.order_id, f.days_late, o.order_no FROM job_facts f JOIN orders o ON o.id = f.order_id JOIN portal_access a ON a.customer_id = o.customer_id AND a.enabled LEFT JOIN portal_publish p ON p.order_id = f.order_id WHERE f.open AND f.days_late > 0 AND COALESCE(p.status, 'on_track') = 'on_track'");
    await sweep("portal_update_due", rows.map((r: any) => ({ key: String(r.order_id), orderId: Number(r.order_id), note: r.order_no + " is predicted " + r.days_late + " days late but the customer still sees on track. Publish the new date and a reason.", link: "/om/jobs/" + r.order_id })), 100);
  } catch (e: any) { console.error("[calls] portal rule:", e.message); }
  // 10 an idea nobody has answered in 48 hours
  try {
    const rows = await query("SELECT id, title, submitted_by FROM improvements WHERE kind = 'idea' AND status = 'new' AND responded_at IS NULL AND created_at < now() - interval '48 hours'");
    await sweep("idea_unanswered", rows.map((r: any) => ({ key: String(r.id), note: "Idea from " + (r.submitted_by || "someone") + ": " + String(r.title).slice(0, 120), link: "/daily/ideas" })), 50);
  } catch (e: any) { console.error("[calls] idea rule:", e.message); }
  return made;
}

/** Runs the rules while holding the one advisory lock, so the timer and the manual button never run at the same time. Returns null when a run is already going. */
export async function runCallRulesLocked(): Promise<Record<string, number> | null> {
  const { getPool } = await import("../lib/pg");
  const c = await getPool().connect();
  try {
    const ok = (await c.query("SELECT pg_try_advisory_lock(hashtext('call-rules')) AS ok")).rows[0].ok;
    if (!ok) return null;
    try { return await runCallRules(); } finally { await c.query("SELECT pg_advisory_unlock(hashtext('call-rules'))").catch(() => undefined); }
  } finally { c.release(); }
}

let timer: NodeJS.Timeout | null = null;
/** Every half hour (and shortly after start), on one server at a time. */
export function startCallRules(): void {
  if (timer || !process.env.DATABASE_URL) return;
  const tick = async () => {
    try { await runCallRulesLocked(); } catch (e: any) { console.error("[calls] rules failed:", e.message); }
  };
  setTimeout(tick, 60_000).unref();
  timer = setInterval(tick, 30 * 60_000);
  timer.unref();
}
