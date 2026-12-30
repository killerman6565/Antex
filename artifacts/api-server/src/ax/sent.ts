// What left on a delivery note. Goods sent are read from the note's lines (through the view ax_line_sent), never from
// the packs, so that a note typed by quantity from the agent's paper counts the same way as a scanned one.
import type { Q } from "./util";

/** Writes a scanned note's lines from the packs on it. Call it in the same transaction as anything that changes which packs are on the note. */
export async function writeDispatchLines(q: Q, dispatchId: number): Promise<void> {
  await q("DELETE FROM ax_dispatch_lines WHERE dispatch_id = $1", [dispatchId]);
  await q(`INSERT INTO ax_dispatch_lines (dispatch_id, order_id, line_id, product_code, product_name, qty, unit, packs)
    SELECT u.dispatch_id, u.order_id, u.line_id, u.product_code, max(u.product_name), coalesce(sum(u.metres), 0), 'm', count(*)
      FROM ax_units u WHERE u.dispatch_id = $1 AND u.kind = 'unit' GROUP BY u.dispatch_id, u.order_id, u.line_id, u.product_code`, [dispatchId]);
}
