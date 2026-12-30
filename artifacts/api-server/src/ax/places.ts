// Stock places and the moves that make up the balance of a place kept by quantity (see migration 0055).
import { query } from "../lib/pg";
import { saToday } from "@workspace/production-calc/antex";
import { bad, perMetre, type Q } from "./util";

export type Place = { key: string; name: string; mode: "scan" | "quantity"; active: boolean };
export type Balance = { warehouse: string; productCode: string; productName: string; qty: number; unit: string; price: number | null; pieceLenCm: number | null };
export type MoveKind = "transfer_in" | "despatch" | "return" | "count" | "cancel";

export const allPlaces = (q: Q = query): Promise<Place[]> => q("SELECT key, name, mode, active FROM ax_warehouses ORDER BY sort, name") as Promise<Place[]>;

/** A place kept by quantity that can take or give stock today. */
export async function quantityPlace(key: string, q: Q = query): Promise<Place> {
  const p = (await q("SELECT key, name, mode, active FROM ax_warehouses WHERE key = $1", [key]))[0] as Place | undefined;
  if (!p || p.mode !== "quantity") throw bad("Choose a stock place that is kept by quantity.");
  if (!p.active) throw bad(p.name + " has been switched off under Settings, Stock places.");
  return p;
}

/** What each place holds, for each product and unit. Empty lines (nothing left) are left out; below nothing is kept, because it shows that something is missing. */
export async function balances(warehouse = "", q: Q = query): Promise<Balance[]> {
  const rows = await q(`SELECT m.warehouse, m.product_code AS "productCode", coalesce(max(p.name), '') AS "productName", round(sum(m.qty), 2)::float AS qty, m.unit, max(${perMetre("p")})::float AS price, max(CASE WHEN p.unit = 'each' THEN p.piece_len_cm END)::float AS "pieceLenCm"
    FROM ax_stock_moves m LEFT JOIN ax_products p ON p.code = m.product_code WHERE ($1 = '' OR m.warehouse = $1) GROUP BY m.warehouse, m.product_code, m.unit HAVING round(sum(m.qty), 2) <> 0 ORDER BY m.warehouse, m.product_code`, [warehouse]);
  return rows as Balance[];
}

export const addMove = async (q: Q, m: { warehouse: string; productCode: string; qty: number; unit: string; kind: MoveKind; dispatchId?: number | null; day?: string; reason?: string; who: string }): Promise<void> => {
  await q("INSERT INTO ax_stock_moves (warehouse, product_code, qty, unit, kind, dispatch_id, day, reason, who) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
    [m.warehouse, m.productCode, m.qty, m.unit, m.kind, m.dispatchId ?? null, m.day || saToday(), m.reason || "", m.who]);
};

/** Puts back everything a note moved. Returns the products whose balance ends up below nothing, so the person can be asked first. */
export async function reverseNote(q: Q, dispatchId: number, who: string, reason: string): Promise<{ productCode: string; qty: number; unit: string }[]> {
  const net = await q("SELECT warehouse, product_code, unit, sum(qty)::float AS qty FROM ax_stock_moves WHERE dispatch_id = $1 GROUP BY warehouse, product_code, unit HAVING sum(qty) <> 0", [dispatchId]);
  for (const n of net as any[]) await addMove(q, { warehouse: n.warehouse, productCode: n.product_code, qty: -n.qty, unit: n.unit, kind: "cancel", dispatchId, reason, who });
  const short: { productCode: string; qty: number; unit: string }[] = [];
  for (const n of net as any[]) {
    const left = Number((await q("SELECT round(sum(qty), 2)::float AS q FROM ax_stock_moves WHERE warehouse = $1 AND product_code = $2 AND unit = $3", [n.warehouse, n.product_code, n.unit]))[0].q || 0);
    if (left < 0) short.push({ productCode: n.product_code, qty: left, unit: n.unit });
  }
  return short;
}
