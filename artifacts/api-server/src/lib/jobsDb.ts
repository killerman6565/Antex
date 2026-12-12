import { docTable, nextId, txt, ts } from "./stores/client.js";

// One row per cutting job (the cut_sheets table), not one big array, so two people saving different jobs at the same
// moment can never overwrite each other. The whole job (fabric lines, markers, issued rolls, reconciliation) is in data.
const COUNTER = "job";

const jobs = docTable({
  table: "cut_sheets",
  columns: (r) => ({
    cut_no: txt(r.jobNo),
    order_no: txt(r.orderNo),
    customer: txt(r.customer),
    status: txt(r.status),
    created_at: ts(r.createdAt),
    updated_at: ts(r.updatedAt),
  }),
});

export const jobsDb = {
  async getAll(): Promise<any[]> {
    return jobs.list("", [], "id DESC");
  },

  async getById(id: string | number): Promise<any | null> {
    return jobs.byId(id);
  },

  async create(data: any): Promise<any> {
    const id = await nextId(COUNTER);
    const record = { ...data, id, createdAt: new Date().toISOString() };
    await jobs.insert(record);
    return record;
  },

  async update(id: string | number, updates: any): Promise<any> {
    return jobs.modify(id, "Job not found: " + id, (existing) => ({ ...existing, ...updates, updatedAt: new Date().toISOString() }));
  },

  async delete(id: string | number): Promise<void> {
    await jobs.remove(id);
  },
};
