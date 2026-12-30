import { lineSettled } from "@workspace/production-calc/antex";
import { settings, settingNum, type Q } from "./util";

/** How far short of the ordered metres a line may go out and still count as sent in full (Settings, est. 2%). */
export const closeShortPct = (st: Record<string, any>): number => settingNum(st, "closeShortPct", 2);

/**
 * Sets or clears closed_at on these orders. Closed = every live line is finished (sent to within the tolerance, or closed short).
 * Call it in the same transaction as anything that changes what was sent or ordered: a despatch, a cancelled note, a line added, changed or cancelled.
 */
export async function refreshClosed(q: Q, orderIds: (number | null | undefined)[]): Promise<void> {
  const ids = [...new Set(orderIds.filter(Boolean))] as number[];
  if (!ids.length) return;
  const tol = closeShortPct(await settings());
  const rows = await q(`SELECT l.order_id, l.qty::float AS qty, l.closed_short_at IS NOT NULL AS short,
      coalesce((SELECT sum(u.metres) FROM ax_units u WHERE u.line_id = l.id AND u.kind = 'unit' AND u.status = 'dispatched'), 0)::float AS sent
    FROM ax_order_lines l WHERE l.order_id = ANY($1::int[]) AND NOT l.cancelled`, [ids]);
  for (const id of ids) {
    const mine = rows.filter((r: any) => r.order_id === id);
    const done = mine.length > 0 && mine.every((r: any) => lineSettled(r.qty, r.sent, tol, r.short));
    await q("UPDATE ax_orders SET closed_at = CASE WHEN $2::boolean THEN coalesce(closed_at, now()) ELSE NULL END WHERE id = $1", [id, done]);
  }
}
