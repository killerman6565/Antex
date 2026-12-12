import { query } from "./pg";

/** The query function withTx hands to its callback. */
export type TxQuery = (text: string, params?: unknown[]) => Promise<any[]>;

/** The text of a document number: prefix, a dash, the number padded with zeros (INV-00042). */
export function formatDocNo(prefix: string, n: number, width = 5): string {
  return prefix + "-" + String(n).padStart(width, "0");
}

/**
 * The next document number for a prefix: PO-00001, SO-00001, CS-00001 ...
 * One upsert takes the number, so two people saving at the same moment never get the same one.
 * A prefix that is not in doc_numbers yet is created on first use.
 *
 * Pass `q`, the query function that withTx gives its callback, to take the number inside the
 * transaction that saves the document. The counter row is then locked until that transaction
 * commits, and a rollback gives the number back, so a failed save leaves no gap. Take it as late
 * as possible (after validation, just before the INSERT of the document) so the lock is short.
 * Without `q` the number is taken on its own connection and is used up even if the save fails.
 */
export async function nextDocNo(prefix: string, q?: TxQuery | number, width = 5): Promise<string> {
  // Older callers wrote nextDocNo("CT", 6): a number in the second place is the width.
  const run: TxQuery = typeof q === "function" ? q : (text, params) => query(text, params as unknown[]);
  const w = typeof q === "number" ? q : width;
  const rows = await run(
    "INSERT INTO doc_numbers (prefix, next) VALUES ($1, 2) ON CONFLICT (prefix) DO UPDATE SET next = doc_numbers.next + 1 RETURNING next - 1 AS n",
    [prefix],
  );
  return formatDocNo(prefix, Number(rows[0].n), w);
}
