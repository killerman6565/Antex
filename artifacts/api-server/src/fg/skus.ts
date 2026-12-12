import { query } from "../lib/pg";
import { newId } from "../ref/store";
import { nextDocNo } from "../lib/docNumbers";
import { bad, text } from "../purchasing/util";

type Q = (text: string, params?: unknown[]) => Promise<any[]>;
const code = (s: string) => s.replace(/[^A-Za-z0-9]/g, "").toUpperCase();

// A SKU is one style, colourway and size. Found by those three, made when it is not there: the code reads STYLE-COLOUR-SIZE and the barcode comes from the
// SKU numbering (SKU0000001), so a size appearing on an order for the first time needs nobody to set it up.
export async function skuFor(styleId: string, colourwayId: string, size: string, price?: number | null, q: Q = query): Promise<string> {
  const sz = text(size, 12);
  if (!styleId || !sz) throw bad("A SKU needs a style and a size.");
  const found = await q("SELECT id, selling_price FROM skus WHERE style_id = $1 AND colourway_id = $2 AND lower(size) = lower($3)", [styleId, colourwayId || "", sz]);
  if (found.length) {
    if (price !== undefined && price !== null && found[0].selling_price === null) await q("UPDATE skus SET selling_price = $2 WHERE id = $1", [found[0].id, price]);
    return found[0].id;
  }
  const st = (await q("SELECT style_no FROM styles WHERE id = $1", [styleId]))[0];
  if (!st) throw bad("Style " + styleId + " does not exist.");
  const cw = colourwayId ? (await q("SELECT code, name FROM style_colourways WHERE id = $1", [colourwayId]))[0] : null;
  const base = [code(st.style_no), cw ? code(cw.code || cw.name) : "", code(sz)].filter(Boolean).join("-");
  const barcode = (await nextDocNo("SKU", 7)).replace("-", "");
  const id = newId();
  for (let i = 0; i < 50; i++) {
    const c = i === 0 ? base : base + "-" + (i + 1);
    const r = await q("INSERT INTO skus (id, sku_code, style_id, colourway_id, size, barcode, selling_price) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING id", [id, c, styleId, colourwayId || "", sz, barcode, price ?? null]);
    if (r.length) return id;
    const again = await q("SELECT id FROM skus WHERE style_id = $1 AND colourway_id = $2 AND lower(size) = lower($3)", [styleId, colourwayId || "", sz]);
    if (again.length) return again[0].id;
  }
  throw bad("Could not make a SKU code for " + base + ".");
}

// All the SKUs of a job (one per colour and size it orders), made when missing. Returns them with the ordered quantity.
export async function skusOfJob(orderId: number, q: Q = query) {
  const order = (await q("SELECT id, style_id, customer_id FROM orders WHERE id = $1", [orderId]))[0];
  if (!order) throw bad("That job does not exist.");
  if (!order.style_id) throw bad("The job's style is not set, so it has no SKUs.");
  const rows = await q("SELECT u.size, u.ordered, u.selling_price, c.id AS cw_row, c.colourway_id, c.colour FROM order_units u JOIN order_colourways c ON c.id = u.order_colourway_id WHERE u.order_id = $1 ORDER BY c.position, c.id, u.position, u.size", [orderId]);
  // a size with no price of its own takes the customer's price list price for the style (the newest list that has one)
  const listed = order.customer_id ? (await q("SELECT l.price FROM price_list_lines l JOIN price_lists p ON p.id = l.price_list_id WHERE p.customer_id = $1 AND l.style_id = $2 ORDER BY p.valid_from DESC NULLS LAST, p.id DESC LIMIT 1", [order.customer_id, order.style_id]))[0] : null;
  const out = [];
  for (const r of rows) {
    const price = r.selling_price !== null ? Number(r.selling_price) : listed ? Number(listed.price) : null;
    out.push({ skuId: await skuFor(order.style_id, r.colourway_id || "", r.size === "ALL" ? "ALL" : r.size, price, q), size: r.size, colour: r.colour, colourwayId: r.colourway_id || "", ordered: Number(r.ordered), price, cwRow: Number(r.cw_row) });
  }
  return out;
}

// Which job rows (colour and size) a SKU belongs to, for rolling quantities into the job's units.
export async function unitRowFor(orderId: number, skuId: string, q: Q = query): Promise<{ cwRow: number; size: string } | null> {
  const s = (await q("SELECT colourway_id, size FROM skus WHERE id = $1", [skuId]))[0];
  if (!s) return null;
  const r = (await q("SELECT u.order_colourway_id, u.size FROM order_units u JOIN order_colourways c ON c.id = u.order_colourway_id WHERE u.order_id = $1 AND COALESCE(c.colourway_id,'') = $2 AND lower(u.size) = lower($3)", [orderId, s.colourway_id || "", s.size]))[0];
  return r ? { cwRow: Number(r.order_colourway_id), size: r.size } : null;
}
