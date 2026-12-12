import { docTable, nextId, txt, ts, sql } from "./client.js";

const COUNTER = "discrepancy";

const discrepancies = docTable({
  table: "discrepancies",
  columns: (r) => ({
    roll_id: txt(r.rollId),
    status: txt(r.status),
    date_text: txt(r.date),
    created_at: ts(r.createdAt),
    resolved_at: ts(r.resolvedAt),
  }),
});

export const discrepanciesDb = {
  async getAll(filters?: { status?: string }): Promise<any[]> {
    if (filters?.status) return discrepancies.list("status = $1", [filters.status], "id DESC");
    return discrepancies.list("", [], "id DESC");
  },

  async create(data: any): Promise<any> {
    const id = await nextId(COUNTER);
    const record = { ...data, id, createdAt: new Date().toISOString() };
    await discrepancies.insert(record);
    return record;
  },

  async resolve(id: string): Promise<any> {
    return discrepancies.modify(id, `Discrepancy not found: ${id}`, (existing) => ({
      ...existing,
      status: "RESOLVED",
      resolvedAt: new Date().toISOString(),
    }));
  },

  // Removes the differences logged against the given rolls (used when a wrongly entered receiving is deleted).
  async deleteByRollIds(rollIds: string[]): Promise<void> {
    if (!rollIds.length) return;
    await sql("DELETE FROM discrepancies WHERE roll_id = ANY($1::text[])", [rollIds]);
  },
};
