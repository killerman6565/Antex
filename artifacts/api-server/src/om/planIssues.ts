import type { IRouter } from "express";
import { query } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { requirementsForMany } from "../purchasing/requirements";
import { schedules } from "./cpSync";

// The problems with a job that the planning board shows as coloured markers on its bar and lists on its hover card, each with its own kind so each has its own colour:
//   fabric    fabric short against what the bill of materials needs (not in stock and not on order)
//   trims     trims short, with the first few named
//   approval  a sample, lab dip or approval step that is overdue or due within three days and not done
//   quality   the last final audit failed (a failed audit blocks shipping)
// Late against the delivery date, tight and "sewing before the fabric is due" are worked out on the board itself from the plan dates. Skills and machine gaps join these when the style's
// operation list exists (round R8). One query per kind of fact for all the jobs on the board.
export type Issue = { kind: "fabric" | "trims" | "approval" | "quality"; text: string; href: string };

export async function planIssues(orderIds: number[]): Promise<Map<number, Issue[]>> {
  const out = new Map<number, Issue[]>(); orderIds.forEach((id) => out.set(id, []));
  if (!orderIds.length) return out;
  const safe = <T,>(p: Promise<T[]>) => p.catch(() => [] as T[]);
  const [reqs, audits, steps] = await Promise.all([
    requirementsForMany(orderIds).catch(() => new Map<number, any>()),
    safe(query("SELECT DISTINCT ON (order_id) order_id, audit_no, result FROM aql_audits WHERE order_id = ANY($1::int[]) ORDER BY order_id, at DESC, id DESC", [orderIds])),
    schedules({ orderIds: orderIds.map(String) }).catch(() => [] as any[]),
  ]);
  for (const id of orderIds) {
    const list = out.get(id) as Issue[];
    const r = reqs.get(id);
    if (r) {
      const fab = r.lines.filter((l: any) => l.kind === "fabric" && l.short > 0);
      const tr = r.lines.filter((l: any) => l.kind !== "fabric" && l.short > 0);
      if (fab.length) list.push({ kind: "fabric", text: "Fabric short: " + fab.slice(0, 2).map((l: any) => Math.round(l.short) + " " + (l.uom || "m") + " of " + l.description).join(", "), href: "/purchasing/requirements" });
      if (tr.length) list.push({ kind: "trims", text: tr.length + " trim" + (tr.length === 1 ? "" : "s") + " short: " + tr.slice(0, 3).map((l: any) => l.description).join(", ") + (tr.length > 3 ? " and more" : ""), href: "/trims/shortages" });
    }
  }
  for (const a of audits) if (String(a.result).toLowerCase() === "fail") (out.get(Number(a.order_id)) as Issue[]).push({ kind: "quality", text: "Quality hold: audit " + a.audit_no + " failed, so this job cannot ship", href: "/quality/aql" });
  // A call raised from the floor ("short of trims", "materials not arrived") shows on the job's bar until it is closed.
  for (const c of await safe(query("SELECT order_id, type, note FROM calls WHERE status <> 'done' AND order_id = ANY($1::int[]) AND type IN ('short_trims','materials_late')", [orderIds]))) {
    (out.get(Number(c.order_id)) as Issue[] | undefined)?.push({ kind: c.type === "short_trims" ? "trims" : "fabric", text: (c.type === "short_trims" ? "Raised from the floor: short of trims. " : "Raised from the floor: materials not arrived. ") + String(c.note || ""), href: "/calls" });
  }
  const soon = new Date(Date.now() + 2 * 3600e3 + 3 * 86400e3).toISOString().slice(0, 10);
  for (const s of steps) {
    if (s.actualDate || !/approval|sample|lab ?dip|tech ?pack|submission/i.test(String(s.stepName))) continue;
    if (s.daysOverdue > 0 || (s.targetDate && s.targetDate <= soon)) (out.get(Number(s.orderId)) as Issue[] | undefined)?.push({ kind: "approval", text: s.stepName + (s.daysOverdue > 0 ? " is " + s.daysOverdue + " day" + (s.daysOverdue === 1 ? "" : "s") + " overdue" : " is due " + s.targetDate), href: "/om/jobs/" + s.orderId });
  }
  return out;
}

export function registerPlanIssueRoutes(app: IRouter) {
  app.get("/plan-issues", requirePerm("jobs.view"), async (req, res) => {
    try {
      const ids = String(req.query.orderIds || "").split(",").map((x) => Number(x)).filter((n) => Number.isFinite(n)).slice(0, 300);
      const m = await planIssues(ids);
      res.json(Object.fromEntries(Array.from(m.entries()).map(([k, v]) => [String(k), v])));
    } catch (e: any) { res.status(500).json({ message: e.message }); }
  });
}
