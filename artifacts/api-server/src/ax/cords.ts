import { cordMetres, addDays } from "@workspace/production-calc/antex";
import { nextDocNo } from "../lib/docNumbers";
import { settings, settingNum, type Q } from "./util";

// A product made from another (laces cut from cord): ordering it raises a job for the cord as well. That job is a main job that feeds the lace job and belongs to
// the order but to no order line, so the order's own figures (made, packed, despatched) stay those of what the customer ordered.

/** The cord jobs of these order lines' jobs. $1 is an array of line ids. */
export const CORD_JOBS = "kind = 'main' AND feeds_job IN (SELECT id FROM ax_jobs WHERE line_id = ANY($1::int[]))";
const dayOf = (v: any): string | null => (v ? (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10) : null);
/** The cord is needed a packing lead and a day before the order is due. */
const cordDue = async (due: string | null) => (due ? addDays(due, -(settingNum(await settings(), "packLeadDays", 1) + 1)) : null);

/** Raises the cord job for a line's job when the product says it is made from something. Returns the job number, or null. */
export async function makeCordJob(q: Q, laceJob: { id: number }, line: any, order: any, who: string, metres?: number): Promise<string | null> {
  const p = (await q("SELECT made_from, made_from_per_m::float AS per FROM ax_products WHERE code = $1", [line.product_code]))[0];
  if (!p?.made_from) return null;
  const cord = (await q("SELECT code, name, dept FROM ax_products WHERE code = $1", [p.made_from]))[0];
  if (!cord) return null;
  const need = metres ?? cordMetres(Number(line.qty), p.per);
  if (!(need > 0.5)) return null;
  const no = await nextDocNo("JC", q, 4);
  const seq = Number((await q("SELECT coalesce(max(seq),0)+1 AS s FROM ax_jobs WHERE dept = $1", [cord.dept]))[0].s);
  await q("INSERT INTO ax_jobs (no, kind, order_id, product_code, product_name, customer, dept, metres, status, seq, due, feeds_job, created_by) VALUES ($1,'main',$2,$3,$4,$5,$6,$7,'queued',$8,$9,$10,$11)",
    [no, line.order_id, cord.code, cord.name, order.customer, cord.dept, need, seq, await cordDue(dayOf(line.due) || dayOf(order.due)), laceJob.id, who]);
  return no;
}

/** After the quantity of a line changed: cord jobs that have not started follow it, split parts sharing the change. Returns how many followed. */
export async function followCord(q: Q, lineId: number, productCode: string, newMetres: number): Promise<number> {
  const per = Number((await q("SELECT made_from_per_m::float AS per FROM ax_products WHERE code = $1", [productCode]))[0]?.per) || 1;
  const rows = await q("SELECT id, status, metres::float AS metres FROM ax_jobs WHERE " + CORD_JOBS + " AND status <> 'cancelled' ORDER BY id", [[lineId]]);
  if (!rows.length || rows.some((r: any) => ["running", "stopped", "done"].includes(r.status))) return 0;
  return spread(q, rows, cordMetres(newMetres, per));
}
/** Shares a new total between jobs that have not started, in proportion to what each had; the last takes the rounding. */
export async function spread(q: Q, rows: { id: number; metres: number }[], total: number): Promise<number> {
  const was = rows.reduce((s, r) => s + Number(r.metres), 0); let left = total;
  for (const [i, r] of rows.entries()) {
    const part = i === rows.length - 1 ? Math.round(left * 10) / 10 : Math.round((was > 0 ? (total * Number(r.metres)) / was : total / rows.length) * 10) / 10;
    left -= part;
    await q("UPDATE ax_jobs SET metres = $2, updated_at = now() WHERE id = $1", [r.id, part]);
  }
  return rows.length;
}

/** After a due date changed: the cord is due ahead of it again. */
export async function cordFollowsDue(q: Q, lineIds: number[]): Promise<void> {
  const lines = await q("SELECT l.id, coalesce(l.due, o.due) AS due FROM ax_order_lines l JOIN ax_orders o ON o.id = l.order_id WHERE l.id = ANY($1::int[])", [lineIds]);
  for (const l of lines) await q("UPDATE ax_jobs SET due = $2, updated_at = now() WHERE " + CORD_JOBS + " AND status NOT IN ('done','cancelled')", [[l.id], await cordDue(dayOf(l.due))]);
}

/** Cancels the cord jobs (and their winding) of lines nobody is making any more. What has started is left alone. */
export async function cancelCords(q: Q, lineIds: number[]): Promise<void> {
  const off = await q("UPDATE ax_jobs SET status = 'cancelled', updated_at = now() WHERE " + CORD_JOBS + " AND status NOT IN ('running','stopped','done') RETURNING id", [lineIds]);
  if (off.length) await q("UPDATE ax_jobs SET status = 'cancelled', updated_at = now() WHERE feeds_job = ANY($1::int[]) AND status NOT IN ('running','stopped','done')", [off.map((r: any) => r.id)]);
}
