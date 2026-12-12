import { query } from "./pg";
import { logger } from "./logger";

// Some documents are claimed while they are being processed: a delivery is RECEIVING, a cut sheet ISSUING or CLOSING, a return to vendor sending, a stock adjustment approving.
// A request takes seconds. If the server stops in the middle, the document stays in that status and nothing moves it on. This finds them.
// At start-up a document in one of these statuses cannot belong to a request that is still running (this server has just started), so each one is reported in the log.
// Putting a stuck document back is a decision for a person, because part of its work may already have been done: see resetStuckDocument.
export type StuckDocument = { table: string; id: string; ref: string; status: string; resetTo: string };

const KINDS: { table: string; ref: string; status: string; resetTo: string }[] = [
  { table: "deliveries", ref: "ref", status: "RECEIVING", resetTo: "EXPECTED" },
  { table: "cut_sheets", ref: "cut_no", status: "ISSUING", resetTo: "DRAFT" },
  { table: "cut_sheets", ref: "cut_no", status: "CLOSING", resetTo: "ISSUED" },
  { table: "rtvs", ref: "rtv_no", status: "sending", resetTo: "draft" },
  { table: "stock_adjustments", ref: "adj_no", status: "approving", resetTo: "draft" },
];

export async function findStuckDocuments(): Promise<StuckDocument[]> {
  const out: StuckDocument[] = [];
  for (const k of KINDS) {
    try {
      const rows = await query("SELECT id, " + k.ref + " AS ref FROM " + k.table + " WHERE status = $1 ORDER BY id", [k.status]);
      for (const r of rows) out.push({ table: k.table, id: String(r.id), ref: String(r.ref || ""), status: k.status, resetTo: k.resetTo });
    } catch (e: any) {
      // A table or column that does not exist yet (an older database) is not a reason to fail the others.
      logger.warn({ table: k.table, message: e && e.message }, "Stuck documents: could not read a table");
    }
  }
  return out;
}

/** Writes one log line per stuck document. Called once at start-up. */
export async function reportStuckDocuments(): Promise<number> {
  const found = await findStuckDocuments();
  for (const d of found) logger.warn({ table: d.table, id: d.id, ref: d.ref, status: d.status }, "A document is stuck in a processing status: check what it did, then reset it (Management, stuck documents)");
  return found.length;
}

/**
 * Sets one stuck document back to the status it had before it was claimed. Only a document that is still in the processing status can be reset.
 * What the half-finished request already did (rolls made, metres taken off) is NOT undone here: the person resetting it must look first.
 */
export async function resetStuckDocument(table: string, id: string): Promise<StuckDocument | null> {
  const k = KINDS.find((x) => x.table === table);
  if (!k || !/^\d+$/.test(String(id))) return null;
  const hit = (await findStuckDocuments()).find((d) => d.table === table && d.id === String(id));
  if (!hit) return null;
  const jsonToo = table === "deliveries" || table === "cut_sheets";
  const sql = jsonToo
    ? "UPDATE " + table + " SET status = $3, data = jsonb_set(data, '{status}', to_jsonb($3::text)) WHERE id = $1 AND status = $2 RETURNING id"
    : "UPDATE " + table + " SET status = $3 WHERE id = $1 AND status = $2 RETURNING id";
  const done = await query(sql, [id, hit.status, hit.resetTo]);
  return done.length ? hit : null;
}
