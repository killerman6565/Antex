import { docTable, nextId, txt, ts } from "./client.js";

const COUNTER = "transfer";

const transfers = docTable({
  table: "transfers",
  columns: (r) => ({
    roll_id: txt(r.rollId),
    date_text: txt(r.date),
    // The record may call the places from/to or fromLoc/toLoc; the column takes whichever is there.
    from_loc: txt(r.from ?? r.fromLoc),
    to_loc: txt(r.to ?? r.toLoc),
    created_at: ts(r.createdAt),
  }),
});

export const transfersDb = {
  async getAll(): Promise<any[]> {
    return transfers.list("", [], "id DESC");
  },

  async create(data: any): Promise<any> {
    const id = await nextId(COUNTER);
    const record = { ...data, id, createdAt: new Date().toISOString() };
    await transfers.insert(record);
    return record;
  },
};
