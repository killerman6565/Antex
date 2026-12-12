import { rollsDb, historyDb, discrepanciesDb, receivingsDb } from "./stores/index.js";
import { sql } from "./stores/client.js";

// Finding and removing what one receiving created, so an administrator can delete a receiving that was entered wrongly
// (or was test data) and start again. Rolls that have already been issued from are never deleted.

export type ReceivingRolls = { all: string[]; deletable: string[]; issued: string[] };

const r2 = (n: number) => Math.round(n * 100) / 100;

// Newer rolls carry the id of their receiving. Older ones are found through the receipt line in the history
// ("Receiving: <supplier> / <delivery note> | ...") on the same date, or through the delivery that was ticked off.
export async function rollsOfReceiving(rec: any, delivery?: any): Promise<ReceivingRolls> {
  const rolls = await rollsDb.getAll({});
  const ids = new Set<string>();
  for (const r of rolls) if (r.receivingId != null && String(r.receivingId) === String(rec.id)) ids.add(r.rollId);
  if (delivery) {
    for (const r of delivery.rolls || []) if (r.rollId) ids.add(String(r.rollId));
    for (const e of delivery.extras || []) if (e.rollId) ids.add(String(e.rollId));
  } else {
    const prefix = "Receiving: " + (rec.supplier || "") + " / " + (rec.dn || "—") + " |";
    const hist = await historyDb.getAll({ type: "RECEIPT" });
    const byId = new Map<string, any>(rolls.map((r: any) => [r.rollId, r]));
    for (const h of hist) {
      if (!String(h.notes || "").startsWith(prefix)) continue;
      const roll = byId.get(h.rollId);
      if (roll && roll.date === rec.date && roll.receivingId == null) ids.add(roll.rollId);
    }
  }
  const have = new Map<string, any>(rolls.map((r: any) => [r.rollId, r]));
  const all = Array.from(ids).filter((id) => have.has(id));
  const issued = all.filter((id) => r2(have.get(id).remain) !== r2(have.get(id).len));
  return { all, deletable: all.filter((id) => !issued.includes(id)), issued };
}

export async function deleteRollsAndTrail(rollIds: string[]): Promise<void> {
  const set = new Set(rollIds);
  for (const id of rollIds) await rollsDb.delete(id);
  await historyDb.deleteByRollIds(Array.from(set));
  await discrepanciesDb.deleteByRollIds(Array.from(set));
  // The stock ledger lines of those rolls go too, so the ledger does not keep stock for rolls that no longer exist.
  if (set.size) await sql("DELETE FROM stock_txns WHERE roll_id = ANY($1::text[])", [Array.from(set)]);
}

export async function deleteReceivingRecord(id: string | number): Promise<void> {
  await receivingsDb.delete(id);
}

export { receivingsDb, discrepanciesDb };
