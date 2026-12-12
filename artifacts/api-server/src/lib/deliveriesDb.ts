import { docTable, nextId, txt, ts } from "./stores/client.js";

// One row per expected delivery (ED-0001), so people working on different deliveries at the same time never overwrite
// each other. The roll lines and extra rolls are inside data.
const COUNTER = "delivery";

const deliveries = docTable({
  table: "deliveries",
  columns: (r) => ({
    ref: txt(r.ref),
    supplier: txt(r.supplier),
    dn: txt(r.dn),
    po: txt(r.po),
    customer: txt(r.customer),
    status: txt(r.status),
    expected_date: txt(r.expectedDate),
    created_at: ts(r.createdAt),
    updated_at: ts(r.updatedAt),
  }),
});

export const deliveriesDb = {
  async getAll(): Promise<any[]> {
    return deliveries.list("", [], "id DESC");
  },

  async getById(id: string | number): Promise<any | null> {
    return deliveries.byId(id);
  },

  async create(data: any): Promise<any> {
    const id = await nextId(COUNTER);
    const record = { ...data, id, ref: "ED-" + String(id).padStart(4, "0"), createdAt: new Date().toISOString() };
    await deliveries.insert(record);
    return record;
  },

  async update(id: string | number, updates: any): Promise<any> {
    return deliveries.modify(id, "Delivery not found: " + id, (existing) => ({ ...existing, ...updates, updatedAt: new Date().toISOString() }));
  },

  async remove(id: string | number): Promise<void> {
    await deliveries.remove(id);
  },
};
