import { docTable, nextId, txt, ts, sql } from "./client.js";

const COUNTER = "receiving";

const receivings = docTable({
  table: "receivings",
  columns: (r) => ({
    date_text: txt(r.date),
    supplier: txt(r.supplier),
    dn: txt(r.dn),
    po: txt(r.po),
    customer: txt(r.customer),
    mode: txt(r.mode),
    created_at: ts(r.createdAt),
  }),
});

export const receivingsDb = {
  async getAll(filters?: { search?: string }): Promise<any[]> {
    let rows = await receivings.list("", [], "id DESC");
    if (filters?.search) {
      const q = filters.search.toLowerCase();
      rows = rows.filter(
        (r) =>
          (r.supplier || "").toLowerCase().includes(q) ||
          (r.dn || "").toLowerCase().includes(q) ||
          (r.customer || "").toLowerCase().includes(q) ||
          (r.cmtOrderNo || "").toLowerCase().includes(q)
      );
    }
    return rows;
  },

  async getCmtOrders(): Promise<any[]> {
    return receivings.list("mode = 'CMT'", [], "id DESC");
  },

  async create(data: any): Promise<any> {
    const id = await nextId(COUNTER);
    const record = { ...data, id, createdAt: new Date().toISOString() };
    await receivings.insert(record);
    return record;
  },

  async update(id: string, updates: Partial<any>): Promise<any> {
    return receivings.modify(id, `Receiving not found: ${id}`, (existing) => ({ ...existing, ...updates }));
  },

  async addReturn(id: string, returnedMetres: number): Promise<any> {
    return receivings.modify(id, `Receiving not found: ${id}`, (existing) => ({
      ...existing,
      cmtReturnedMetres: (existing.cmtReturnedMetres || 0) + returnedMetres,
    }));
  },

  async dispatch(id: string, dispatchedBy: string, dispatchDate: string): Promise<any> {
    return receivings.modify(id, `Receiving not found: ${id}`, (existing) => ({
      ...existing,
      cmtDispatched: true,
      cmtDispatchDate: dispatchDate,
      cmtDispatchedBy: dispatchedBy,
    }));
  },

  async delete(id: string | number): Promise<void> {
    await receivings.remove(id);
  },
};
