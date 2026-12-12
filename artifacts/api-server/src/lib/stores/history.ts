import { docTable, nextId, num, txt, ts, sql, type Q } from "./client.js";

const COUNTER = "history";

const history = docTable({
  table: "roll_history",
  columns: (r) => ({
    roll_id: txt(r.rollId),
    type: txt(r.type),
    date_text: txt(r.date),
    qty: num(r.qty),
    balance: num(r.balance),
    operator: txt(r.operator),
    created_at: ts(r.createdAt),
  }),
});

// Document fields the stock ledger row of a movement should carry (the return to vendor, adjustment, sale or transfer it belongs to).
export type LedgerDoc = { docType?: string; docId?: string; docLine?: string; reasonId?: string; counterpartyType?: string; counterpartyId?: string };

// Escapes the characters that mean something in a LIKE pattern, so a search for "50%" finds "50%" and not everything.
function likePattern(s: string): string {
  return "%" + s.replace(/[\\%_]/g, (c) => "\\" + c) + "%";
}

async function postLedger(record: any, doc?: LedgerDoc): Promise<void> {
  // The stock ledger follows every roll movement from this one place (see stock/ledger.ts). It never throws itself;
  // the catch is for a failure to load it at all.
  try { await (await import("../../stock/ledger.js")).syncFromHistory(record, doc); } catch (e: any) { console.error("[ledger]", e.message); }
}

export const historyDb = {
  // Most recent first. The filters and the limit are done by the database, so a busy history is never read whole.
  async getAll(filters?: { rollId?: string; type?: string; search?: string; limit?: number }): Promise<any[]> {
    const where: string[] = [];
    const params: unknown[] = [];
    if (filters?.rollId) { params.push(filters.rollId); where.push("roll_id = $" + params.length); }
    if (filters?.type) { params.push(filters.type); where.push("type = $" + params.length); }
    if (filters?.search) {
      params.push(likePattern(filters.search));
      const n = "$" + params.length;
      where.push("(roll_id ILIKE " + n + " OR COALESCE(data->>'notes', '') ILIKE " + n + " OR COALESCE(operator, '') ILIKE " + n + ")");
    }
    const limit = filters?.limit && filters.limit > 0 ? filters.limit : undefined;
    return history.list(where.join(" AND "), params, "id DESC", undefined, limit);
  },

  async getAllByType(type: string): Promise<any[]> {
    return history.list("type = $1", [type], "id ASC");
  },

  async create(data: any, doc?: LedgerDoc): Promise<any> {
    const id = await nextId(COUNTER);
    const record = { ...data, id, createdAt: new Date().toISOString() };
    await history.insert(record);
    await postLedger(record, doc);
    return record;
  },

  // For a caller that writes the history line inside its own transaction: take a number first (outside the transaction),
  // insert with the transaction query function, and call postLedger after the transaction has committed.
  reserveId(): Promise<number> { return nextId(COUNTER); },
  async insertIn(q: Q, id: number, data: any): Promise<any> {
    const record = { ...data, id, createdAt: new Date().toISOString() };
    await history.insert(record, q);
    return record;
  },
  postLedger,

  // Removes the movement lines of the given rolls (used when a wrongly entered receiving is deleted).
  async deleteByRollIds(rollIds: string[]): Promise<void> {
    if (!rollIds.length) return;
    await sql("DELETE FROM roll_history WHERE roll_id = ANY($1::text[])", [rollIds]);
  },

  // Takes back movement lines this request wrote (used when a document fails half way), with the ledger rows they posted.
  async removeRecords(records: any[]): Promise<void> {
    const ids = records.map((r) => r && r.id).filter((i) => i !== undefined && i !== null).map(Number);
    if (!ids.length) return;
    await sql("DELETE FROM stock_txns WHERE doc_type = 'roll_history' AND doc_id = ANY($1::text[])", [ids.map(String)]);
    await sql("DELETE FROM roll_history WHERE id = ANY($1::bigint[])", [ids]);
  },
};
