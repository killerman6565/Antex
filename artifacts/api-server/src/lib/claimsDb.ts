import { docTable, nextId, txt, ts } from "./stores/client.js";

// Supplier claims and monthly reports that were sent. One row per claim; its items are inside data.
const COUNTER = "claim";

const claims = docTable({
  table: "claims",
  columns: (r) => ({
    supplier: txt(r.supplier),
    kind: txt(r.kind),
    date_text: txt(r.date),
    created_at: ts(r.createdAt),
  }),
});

export const claimsDb = {
  async getAll(): Promise<any[]> {
    return claims.list("", [], "id ASC");
  },

  async create(data: any): Promise<any> {
    const id = await nextId(COUNTER);
    const record = { ...data, id, createdAt: data.createdAt || new Date().toISOString() };
    await claims.insert(record);
    return record;
  },
};
