import { query } from "../lib/pg";
import { snapshot } from "../lib/snapshot";
import { saToday } from "../purchasing/util";
import { runReport, byKey } from "../reports/index";
import { healthCheck } from "./health";
import { jobsAtRiskData } from "../om/prediction";

// The Today page: what each role should look at first. Every tile is a count taken from a report (or a plain count of open work) and links to where it can be worked,
// with the filters already set. A role is a person's job, not a permission: in the demo everyone can look at any role's page.
export const TODAY_ROLES = ["planner", "merchandiser", "buyer", "stores", "trims", "cutting", "supervisor", "quality", "mechanic", "warehouse", "finance", "management"] as const;
export type TodayRole = (typeof TODAY_ROLES)[number];
type Tile = { key: string; label: string; value: number | null; unit?: string; href: string; tone: "ok" | "warn" | "bad" | "plain"; hint?: string };

// A report run is kept for 20 seconds: several tiles and several roles ask for the same one (ats, trim shortages, overdue tasks) within one visit.
const repMemo = new Map<string, { at: number; p: Promise<any> }>();
const rep = (key: string, filters: Record<string, string> = {}): ReturnType<typeof runReport> => {
  const k = key + "|" + JSON.stringify(filters);
  const hit = repMemo.get(k);
  if (hit && Date.now() - hit.at < 20_000) return hit.p;
  const p = runReport(byKey(key)!, { filters, all: true });
  repMemo.set(k, { at: Date.now(), p });
  p.catch(() => repMemo.delete(k));
  return p;
};
const n = async (sql: string, p: unknown[] = []) => Number((await query(sql, p))[0].n);
const tile = (key: string, label: string, value: number | null, href: string, o: { unit?: string; bad?: number; warn?: number; hint?: string } = {}): Tile => ({ key, label, value, unit: o.unit, href, hint: o.hint, tone: value === null ? "plain" : o.bad !== undefined && value >= o.bad ? "bad" : o.warn !== undefined && value >= o.warn ? "warn" : value === 0 ? "ok" : "plain" });

export async function today(role: string) {
  if (!ROLES_WITH_TILES.has(role)) return null;
  const t = await snapshot("today:" + role, () => todayFresh(role));
  // The calls tile is live (a call raised a minute ago must show now), so it is worked out for every request and not kept with the rest.
  const ready = await readyTile(role);
  return { ...t, tiles: [...t.tiles.filter((x: Tile) => x.key !== "calls" && x.key !== "ready"), await callsTile(role), ...(ready ? [ready] : [])] };
}
async function callsTile(role: string): Promise<Tile> {
  if (role === "management") { const r = await query("SELECT count(*)::int AS n FROM calls c JOIN call_types t ON t.key = c.type WHERE c.status <> 'done' AND ((c.status = 'raised' AND c.raised_at < now() - (t.ack_minutes || ' minutes')::interval) OR c.raised_at < now() - (t.resolve_minutes || ' minutes')::interval)").catch(() => [{ n: 0 }]); return tile("calls", "Calls nobody answered in time", Number(r[0].n), "/calls", { bad: 1 }); }
  const r = await query("SELECT count(*)::int AS n FROM calls WHERE status <> 'done' AND for_role = $1", [role]).catch(() => [{ n: 0 }]);
  return tile("calls", "Calls waiting for you", Number(r[0].n), "/calls?role=" + role, { warn: 1 });
}
// Work that the department before yours has finished and yours has not started (the handover queue): how the next owner is told.
async function readyTile(role: string): Promise<Tile | null> {
  if (role === "management" || role === "merchandiser" || role === "planner") return null;
  try { const { handoverQueue } = await import("../om/thread"); const q = await handoverQueue(role); return tile("ready", "Jobs ready for you", q.length, "/om/handovers?role=" + role, { warn: 1, hint: q[0] ? "Longest waiting: " + q[0].orderNo + ", " + q[0].waitingDays + " days" : undefined }); } catch { return null; }
}
const ROLES_WITH_TILES = new Set<string>(TODAY_ROLES);
async function todayFresh(role: string) {
  const day = saToday();
  // The tiles of a role are worked out at the same time (they do not depend on each other), so the page costs the slowest tile, not the sum of them.
  const p: (() => Promise<Tile>)[] = [];
  switch (role) {
    case "planner": {
      const od = await rep("overdue_tasks"); const risk = await jobsAtRiskData(3);
      p.push(async () => tile("overdue", "Overdue critical path tasks", od.total, "/reports/overdue_tasks", { bad: 10, warn: 1 }));
      p.push(async () => tile("risk", "Jobs late or at risk", risk.late + risk.atRisk, "/om/jobs-at-risk", { bad: 1, warn: 1, hint: risk.late + " late, " + risk.atRisk + " close" }));
      p.push(async () => tile("cuts", "Cut sheets waiting to be issued", await n("SELECT COUNT(*)::int AS n FROM cut_sheets WHERE status = 'DRAFT'"), "/cutting", { warn: 3 }));
      const tomorrow = new Date(Date.parse(day) + 86400000).toISOString().slice(0, 10);
      const lines = ((await query("SELECT data FROM robot_config LIMIT 1"))[0]?.data?.lines || []).length;
      const planned = await n("SELECT COUNT(*)::int AS n FROM robot_run WHERE day = $1", [tomorrow]);
      p.push(async () => tile("idle", "Lines with nothing planned tomorrow", Math.max(0, lines - planned), "/robot/plan", { warn: 1 }));
      break;
    }
    case "merchandiser": {
      p.push(async () => tile("awaiting", "Jobs awaiting a customer PO", await n("SELECT COUNT(*)::int AS n FROM orders WHERE order_no = 'Awaiting PO' AND COALESCE(dispatched_date,'') = ''"), "/om", { warn: 1 }));
      p.push(async () => tile("uncovered", "Sales orders with no job", await n("SELECT COUNT(*)::int AS n FROM sales_orders WHERE order_id IS NULL AND status NOT IN ('cancelled','closed')"), "/sales/orders", { warn: 1 }));
      p.push(async () => tile("ats", "Sales order lines short of stock", (await rep("ats")).rows.filter((r) => r.shortfall > 0).length, "/reports/ats", { warn: 1 }));
      p.push(async () => tile("mine", "My overdue steps", (await rep("overdue_tasks", { assignee: "Merchandiser" })).total, "/reports/overdue_tasks?assignee=Merchandiser", { warn: 1 }));
      break;
    }
    case "buyer": {
      p.push(async () => tile("late", "Purchase orders past their due date", await n("SELECT COUNT(*)::int AS n FROM purchase_orders WHERE status IN ('issued','part_received') AND due < CURRENT_DATE"), "/purchasing", { bad: 1 }));
      p.push(async () => tile("notapproved", "Purchase orders waiting for approval", await n("SELECT COUNT(*)::int AS n FROM purchase_orders WHERE status = 'not_approved'"), "/purchasing", { warn: 1 }));
      p.push(async () => tile("openpos", "Open purchase orders", (await rep("po_list")).rows.filter((r) => ["issued", "part_received"].includes(r.status)).length, "/reports/po_list?status=issued"));
      p.push(async () => tile("short", "Trims short for jobs due in 14 days", (await rep("trim_shortages", { days: "14" })).total, "/reports/trim_shortages?days=14", { warn: 1 }));
      break;
    }
    case "stores": {
      p.push(async () => tile("deliv", "Deliveries expected today", await n("SELECT COUNT(*)::int AS n FROM deliveries WHERE data->>'expectedDate' = $1 OR data->>'date' = $1", [day]), "/mms"));
      p.push(async () => tile("quar", "Rolls in quarantine", await n("SELECT COUNT(*)::int AS n FROM (SELECT roll_id FROM stock_txns WHERE warehouse_id = 'QUAR' AND roll_id <> '' GROUP BY roll_id HAVING SUM(qty) > 0) x"), "/mms", { warn: 1 }));
      p.push(async () => tile("reqs", "Requisitions waiting", (await rep("open_requisitions")).total, "/reports/open_requisitions", { warn: 1 }));
      p.push(async () => tile("recon", "Rolls where the ledger and the roll disagree", (await rep("ledger_recon")).total, "/reports/ledger_recon", { bad: 1 }));
      break;
    }
    case "trims": {
      p.push(async () => tile("short7", "Trims short this week", (await rep("trim_shortages", { days: "7" })).total, "/reports/trim_shortages?days=7", { bad: 1 }));
      p.push(async () => tile("short30", "Trims short in the next 30 days", (await rep("trim_shortages", { days: "30" })).total, "/reports/trim_shortages?days=30", { warn: 1 }));
      p.push(async () => tile("reqs", "Open requisitions", (await rep("open_requisitions")).total, "/reports/open_requisitions", { warn: 1 }));
      break;
    }
    case "cutting": {
      p.push(async () => tile("ready", "Cut sheets ready to issue", await n("SELECT COUNT(*)::int AS n FROM cut_sheets WHERE status = 'DRAFT'"), "/cutting"));
      p.push(async () => tile("issued", "Cut sheets being cut", await n("SELECT COUNT(*)::int AS n FROM cut_sheets WHERE status = 'ISSUED'"), "/cutting"));
      // Cutting works with fabric and cut work, not trims (trims have their own role), so the tiles are about the cutting room itself.
      p.push(async () => tile("waiting", "Bundles cut and waiting for a line", await n("SELECT COUNT(*)::int AS n FROM bundles b WHERE b.on_line = ''").catch(() => 0), "/cutting/wip", { warn: 40 }));
      p.push(async () => tile("recuts", "Recuts this month", await n("SELECT COUNT(*)::int AS n FROM recuts WHERE at >= date_trunc('month', now())"), "/reports/recut_cost_by_reason"));
      break;
    }
    case "supervisor": {
      const from = new Date(Date.now() + 2 * 3600e3 - 7 * 86400e3).toISOString().slice(0, 10);
      const lines = (await rep("efficiency_by_line", { from })).rows;
      const th = Number((await query("SELECT amber FROM health_thresholds WHERE area = 'production' AND metric = 'efficiency_on_standard_pct'"))[0]?.amber ?? 55);
      p.push(async () => tile("below", "Lines below the efficiency threshold (7 days)", lines.filter((l) => l.onStd !== null && l.onStd < th).length, "/reports/efficiency_by_line?from=" + from, { bad: 1, hint: "threshold " + th + "% on standard" }));
      p.push(async () => tile("openactions", "Open actions", await n("SELECT COUNT(*)::int AS n FROM actions WHERE kind = 'action' AND status = 'open'"), "/robot", { warn: 3 }));
      p.push(async () => tile("downtime", "Machines down now", await n("SELECT COUNT(*)::int AS n FROM breakdowns WHERE status = 'open'"), "/maintenance/breakdowns", { bad: 1 }));
      p.push(async () => tile("lost", "Operator minutes lost this week", Math.round((await rep("lost_time_tree", { from })).totals.minutes || 0), "/reports/lost_time_tree?from=" + from));
      break;
    }
    case "quality": {
      p.push(async () => tile("ncs", "Open non-conformances", await n("SELECT COUNT(*)::int AS n FROM quality_actions WHERE status = 'open'"), "/quality", { warn: 1 }));
      p.push(async () => tile("rej", "Bundle rejects logged today", await n("SELECT COUNT(*)::int AS n FROM bundle_rejects WHERE at::date = CURRENT_DATE"), "/quality"));
      p.push(async () => tile("aql", "Jobs held by a failed AQL audit", await n("SELECT COUNT(*)::int AS n FROM (SELECT DISTINCT ON (order_id) order_id, result FROM aql_audits WHERE order_id IS NOT NULL ORDER BY order_id, id DESC) x WHERE result = 'fail'"), "/quality", { bad: 1 }));
      p.push(async () => tile("dhu", "DHU by line", (await rep("dhu_by_line")).total, "/reports/dhu_by_line"));
      break;
    }
    case "mechanic": {
      p.push(async () => tile("open", "Open breakdowns", await n("SELECT COUNT(*)::int AS n FROM breakdowns WHERE status = 'open'"), "/maintenance/breakdowns", { bad: 1 }));
      p.push(async () => tile("repair", "Machines in repair", await n("SELECT COUNT(*)::int AS n FROM machines WHERE status = 'in_repair'"), "/maintenance", { warn: 1 }));
      p.push(async () => tile("worst", "Machines with breakdowns this month", (await rep("downtime_by_machine", { from: day.slice(0, 7) + "-01" })).total, "/reports/downtime_by_machine"));
      break;
    }
    case "warehouse": {
      p.push(async () => tile("picks", "Picks not finished", await n("SELECT COUNT(*)::int AS n FROM fg_picks WHERE status <> 'shipped'"), "/fg/picks", { warn: 1 }));
      p.push(async () => tile("cartons", "Closed cartons waiting for a truck", await n("SELECT COUNT(*)::int AS n FROM cartons WHERE closed AND shipment_id IS NULL"), "/fg/shipments", { warn: 1 }));
      p.push(async () => tile("planned", "Shipments booked, not yet shipped", await n("SELECT COUNT(*)::int AS n FROM shipments WHERE status = 'planned'"), "/fg/shipments"));
      p.push(async () => tile("ats", "Sales order lines short of stock", (await rep("ats")).rows.filter((r) => r.shortfall > 0).length, "/reports/ats", { warn: 1 }));
      break;
    }
    case "finance": {
      const ar = (await rep("ar_aged")).rows;
      p.push(async () => tile("toinv", "Shipments to invoice", await n("SELECT COUNT(*)::int AS n FROM shipments s WHERE s.status IN ('shipped','delivered') AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.shipment_id = s.id AND i.status <> 'void' AND i.kind = 'customer')"), "/finance/invoices", { warn: 1 }));
      p.push(async () => tile("late", "Customer invoices past due", ar.filter((r) => r.daysOverdue > 0).length, "/reports/ar_aged", { warn: 1 }));
      p.push(async () => tile("over60", "Receivables over 60 days late", Math.round(ar.filter((r) => r.daysOverdue > 60).reduce((a, r) => a + r.balance, 0)), "/finance/ar", { unit: "R", bad: 1 }));
      p.push(async () => tile("unmatched", "Bills waiting or held", (await rep("unmatched_bills")).total, "/finance/match", { warn: 1 }));
      break;
    }
    case "management": {
      const h = await healthCheck();
      p.push(async () => tile("red", "Areas in red", h.counts.red, "/mgmt", { bad: 1 }));
      p.push(async () => tile("amber", "Areas in amber", h.counts.amber, "/mgmt", { warn: 1 }));
      p.push(async () => tile("green", "Areas in green", h.counts.green, "/mgmt"));
      const risk = await jobsAtRiskData(3);
      p.push(async () => tile("late", "Jobs predicted late", risk.late, "/mgmt/risk", { bad: 1 }));
      break;
    }
    default: return null;
  }
  return { role, day, tiles: await Promise.all(p.map((f) => f())) };
}
