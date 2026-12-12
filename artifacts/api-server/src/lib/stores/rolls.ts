import { docTable, nextId, num, txt, ts, tx, sql, isUniqueViolation, type Q } from "./client.js";
import { historyDb, type LedgerDoc } from "./history.js";

const COUNTER = "roll";

const rolls = docTable({
  table: "rolls",
  columns: (r) => ({
    roll_id: txt(r.rollId),
    type: txt(r.type),
    cat: txt(r.cat),
    colour: txt(r.colour),
    loc: txt(r.loc),
    supplier: txt(r.supplier),
    customer: txt(r.customer),
    po: txt(r.po),
    len: num(r.len),
    remain: num(r.remain),
    receiving_id: r.receivingId === undefined || r.receivingId === null ? null : String(r.receivingId),
    created_at: ts(r.createdAt),
    updated_at: ts(r.updatedAt),
  }),
});

// A roll is found by its roll id (the natural key printed on the label) or by its number. A roll id wins if both match.
const FIND = "(roll_id = $1 OR id::text = $1)";
const FIND_ORDER = "(roll_id = $1) DESC, id ASC";

export const rollsDb = {
  async getAll(filters?: {
    location?: string;
    category?: string;
    status?: string;
    search?: string;
    type?: string;
    colour?: string;
  }): Promise<any[]> {
    const where: string[] = [];
    const params: unknown[] = [];
    if (filters?.location) { params.push(filters.location); where.push("loc = $" + params.length); }
    if (filters?.category) { params.push(filters.category); where.push("cat = $" + params.length); }
    if (filters?.type) { params.push(filters.type); where.push("type = $" + params.length); }
    if (filters?.colour) { params.push(filters.colour); where.push("colour = $" + params.length); }
    // Search and status are done by the database as well, so a filtered list is never read whole.
    if (filters?.search) {
      params.push("%" + filters.search.replace(/[\\%_]/g, (c) => "\\" + c) + "%");
      const n = "$" + params.length;
      where.push("(COALESCE(roll_id, '') ILIKE " + n + " OR COALESCE(type, '') ILIKE " + n + " OR COALESCE(colour, '') ILIKE " + n + " OR COALESCE(supplier, '') ILIKE " + n + " OR COALESCE(customer, '') ILIKE " + n + ")");
    }
    if (filters?.status === "depleted") where.push("remain <= 0");
    else if (filters?.status === "low") where.push("(remain > 0 AND remain / COALESCE(NULLIF(len, 0), 1) < 0.2)");
    else if (filters?.status === "ok") where.push("(remain > 0 AND remain / COALESCE(NULLIF(len, 0), 1) >= 0.2)");
    return rolls.list(where.join(" AND "), params, "id ASC");
  },

  async getById(rollId: string): Promise<any | null> {
    return rolls.one(FIND, [String(rollId)], FIND_ORDER);
  },

  async findByRollIdPrefix(prefix: string): Promise<any[]> {
    return rolls.list("starts_with(roll_id, $1)", [String(prefix)], "id ASC");
  },

  async create(data: any): Promise<any> {
    const id = await nextId(COUNTER);
    const record = { ...data, id, createdAt: new Date().toISOString() };
    await rolls.insert(record);
    return record;
  },

  // Makes a roll with an id that is worked out fresh on every try. Two requests that work out the same id at the same moment
  // clash on the unique roll id; the loser tries again with a new id instead of failing. make() returns the record (with rollId).
  async createUnique(make: () => Promise<any> | any, tries = 3): Promise<any> {
    let last: unknown;
    for (let i = 0; i < tries; i++) {
      try { return await this.create(await make()); }
      catch (e) { if (!isUniqueViolation(e)) throw e; last = e; }
    }
    throw last;
  },

  // Changes the balance by delta (negative takes away) in ONE statement, with the "enough left" check inside it, so two people
  // issuing at the same moment cannot both succeed on the same metres. The copy of the balance in the record is kept in step.
  // Gives the roll back, or null when the roll is missing or does not have enough (the caller reads the roll first to tell which).
  async adjustRemain(id: number, delta: number, q?: Q): Promise<any | null> {
    if (!Number.isFinite(delta)) return null;
    const next = "round((remain + $2::float8)::numeric, 2)::float8";
    const stamp = `to_jsonb(to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))`;
    const text =
      "UPDATE rolls SET remain = " + next + ", updated_at = now(), " +
      "data = jsonb_set(jsonb_set(data, '{remain}', to_jsonb(" + next + ")), '{updatedAt}', " + stamp + ") " +
      "WHERE id = $1::bigint AND round((remain + $2::float8)::numeric, 2) >= 0 RETURNING data";
    const rows = q ? await q(text, [String(id), delta]) : await sql(text, [String(id), delta]);
    return rows.length ? rows[0].data : null;
  },

  // Changes the balance and writes the history line in the same transaction, so a balance never moves without its line.
  // history(roll) gets the roll after the change and returns the history record (or null for no line). The stock ledger is
  // posted after the commit (it reads the roll on its own connection and must not wait on this transaction). Returns
  // { roll, record }, or null when the roll does not have enough.
  async moveRemain(id: number, delta: number, history?: (roll: any) => any | null, doc?: LedgerDoc): Promise<{ roll: any; record: any | null } | null> {
    const hid = history ? await historyDb.reserveId() : 0;
    const out = await tx(async (q) => {
      const roll = await this.adjustRemain(id, delta, q);
      if (!roll) return null;
      const line = history ? history(roll) : null;
      const record = line ? await historyDb.insertIn(q, hid, line) : null;
      return { roll, record };
    });
    if (out && out.record) await historyDb.postLedger(out.record, doc);
    return out;
  },

  // Sets the balance to a counted figure while holding the roll, and writes the history line in the same transaction.
  // history(before, roll) returns the history record. Returns { before, roll, record }, or null when the roll is missing.
  async countRemain(id: number, actual: number, history: (before: number, roll: any) => any, doc?: LedgerDoc): Promise<{ before: number; roll: any; record: any } | null> {
    const hid = await historyDb.reserveId();
    const out = await tx(async (q) => {
      const existing = await rolls.byId(id, q, true);
      if (!existing) return null;
      const before = Number(existing.remain) || 0;
      const updated = { ...existing, remain: actual, updatedAt: new Date().toISOString() };
      await rolls.replace(updated, q);
      const record = await historyDb.insertIn(q, hid, history(before, updated));
      return { before, roll: updated, record };
    });
    if (out) await historyDb.postLedger(out.record, doc);
    return out;
  },

  // Cuts a remnant from a roll: the source balance goes down, the remnant roll is made and its history line is written, all in
  // one transaction. The source row stays locked from the first statement, so two remnants of one roll are numbered one after
  // the other and never get the same id. make(source, remnantId) returns the remnant record; history(remnant) its history line.
  // Returns null when the source does not have enough. The caller posts nothing: the ledger lines are posted here after the commit.
  async cutRemnant(srcId: number, len: number, make: (src: any, remId: string) => any, history: (remnant: any) => any, ledgerNote: string, by: string): Promise<{ source: any; remnant: any } | null> {
    const remnantNo = await nextId(COUNTER);
    const hid = await historyDb.reserveId();
    const out = await tx(async (q) => {
      const source = await this.adjustRemain(srcId, -len, q);
      if (!source) return null;
      const taken = await rolls.list("starts_with(roll_id, $1)", [String(source.rollId) + "-REM"], "id ASC", q);
      const remId = String(source.rollId) + "-REM" + (taken.length + 1);
      const remnant = { ...make(source, remId), id: remnantNo, createdAt: new Date().toISOString() };
      await rolls.insert(remnant, q);
      const record = await historyDb.insertIn(q, hid, history(remnant));
      return { source, remnant, record };
    });
    if (!out) return null;
    const ledger = await import("../../stock/ledger.js");
    await ledger.syncRollBalance(out.source.rollId, out.source.remain, "REMNANT_OUT", ledgerNote, by);
    await historyDb.postLedger(out.record);
    return { source: out.source, remnant: out.remnant };
  },

  async update(id: any, updates: Partial<any>): Promise<any> {
    return tx(async (q) => {
      const existing = await rolls.one(FIND, [String(id)], FIND_ORDER, q, true);
      if (!existing) throw new Error(`Roll not found: ${id}`);
      const updated = { ...existing, ...updates, updatedAt: new Date().toISOString() };
      await rolls.replace(updated, q);
      return updated;
    });
  },

  async delete(id: any): Promise<void> {
    await sql("DELETE FROM rolls WHERE id = (SELECT id FROM rolls WHERE " + FIND + " ORDER BY " + FIND_ORDER + " LIMIT 1)", [String(id)]);
  },
};
