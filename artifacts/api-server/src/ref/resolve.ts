import { query } from "../lib/pg";
import { logger } from "../lib/logger";
import { newId } from "./store";

// Names to ids. Customer, garment type, style, line and supplier are plain text on orders, rolls, cut sheets and bundle runs;
// the new master tables give each an id. Each function finds the record by name (ignoring case and extra spaces) and makes it
// when it is not there, so old screens that only know the name keep working and the new screens get the id.
// Writers keep storing the name as well as the id; readers prefer the id.

const clean = (v: unknown) => String(v === undefined || v === null ? "" : v).replace(/\s+/g, " ").trim();
const alnum = (s: string) => s.replace(/[^A-Za-z0-9]/g, "").toUpperCase();

// A short code from a name: the first four letters and digits (Karoo Outfitters gives KARO). A clash adds a number.
function codeCandidates(name: string, fallback: string): string[] {
  const base = alnum(name).slice(0, 4) || fallback;
  return [base, ...Array.from({ length: 50 }, (_, i) => base + (i + 2))];
}

async function refList<T = any>(key: string): Promise<T[]> {
  try {
    const rows = await query("SELECT data FROM ref_data WHERE key = $1", [key]);
    return rows[0] && Array.isArray(rows[0].data) ? rows[0].data : [];
  } catch {
    return []; // ref_data not made yet
  }
}

export async function customerIdFor(name: unknown): Promise<string> {
  const n = clean(name);
  if (!n) return "";
  const found = await query("SELECT id FROM customers WHERE lower(name) = lower($1)", [n]);
  if (found.length) return found[0].id;
  for (const code of codeCandidates(n, "CUST")) {
    const id = newId();
    await query("INSERT INTO customers (id, code, name) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [id, code, n]);
    const again = await query("SELECT id FROM customers WHERE lower(name) = lower($1)", [n]);
    if (again.length) return again[0].id;
  }
  throw new Error("Could not make a customer code for " + n);
}

export async function vendorIdFor(name: unknown, kind = "fabric"): Promise<string> {
  const n = clean(name);
  if (!n) return "";
  const found = await query("SELECT id FROM vendors WHERE lower(name) = lower($1)", [n]);
  if (found.length) return found[0].id;
  for (const code of codeCandidates(n, "VEND")) {
    const id = newId();
    await query("INSERT INTO vendors (id, code, name, kind) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING", [id, code, n, kind]);
    const again = await query("SELECT id FROM vendors WHERE lower(name) = lower($1)", [n]);
    if (again.length) return again[0].id;
  }
  throw new Error("Could not make a vendor code for " + n);
}

// The id of a garment type, from the shared lists (they are made in Settings, never here). Empty when there is none.
export async function garmentIdFor(name: unknown): Promise<string> {
  const n = clean(name).toLowerCase();
  if (!n) return "";
  const hit = (await refList("garments")).find((g) => clean(g && g.name).toLowerCase() === n);
  return hit ? String(hit.id || "") : "";
}

// The id of a production line, from the shared lists. Empty when there is none.
export async function lineIdFor(name: unknown): Promise<string> {
  const n = clean(name).toLowerCase();
  if (!n) return "";
  const hit = (await refList("lines")).find((l) => clean(l && (l.omLineName || l.name)).toLowerCase() === n || clean(l && l.name).toLowerCase() === n);
  return hit ? String(hit.id || "") : "";
}

// A style is found by its number for that customer, and made when it is not there. extra fills a new style only.
export async function styleIdFor(styleNo: unknown, customerId: string, extra: { name?: string; garmentTypeId?: string; smv?: number | null; smvSource?: string } = {}): Promise<string> {
  const no = clean(styleNo);
  if (!no) return "";
  const found = await query("SELECT id FROM styles WHERE customer_id = $1 AND lower(style_no) = lower($2)", [customerId || "", no]);
  if (found.length) return found[0].id;
  const id = newId();
  await query(
    "INSERT INTO styles (id, style_no, name, customer_id, garment_type_id, smv, smv_source) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING",
    [id, no, clean(extra.name) || no, customerId || "", extra.garmentTypeId || "", extra.smv ?? null, extra.smvSource || ""],
  );
  const again = await query("SELECT id FROM styles WHERE customer_id = $1 AND lower(style_no) = lower($2)", [customerId || "", no]);
  return again.length ? again[0].id : id;
}

// A colour of a style, found by its code (the colour name when there is no code) and made when missing.
export async function colourwayIdFor(styleId: string, colour: unknown): Promise<string> {
  const c = clean(colour);
  if (!styleId || !c) return "";
  const found = await query("SELECT id FROM style_colourways WHERE style_id = $1 AND lower(code) = lower($2)", [styleId, c]);
  if (found.length) return found[0].id;
  const id = newId();
  const pos = await query("SELECT COALESCE(MAX(position), -1) + 1 AS p FROM style_colourways WHERE style_id = $1", [styleId]);
  await query("INSERT INTO style_colourways (id, style_id, code, name, position) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING", [id, styleId, c, c, pos[0].p]);
  const again = await query("SELECT id FROM style_colourways WHERE style_id = $1 AND lower(code) = lower($2)", [styleId, c]);
  return again.length ? again[0].id : id;
}

// Links one job (an orders row) to its customer, style and colourway, making whichever is missing. Never throws: a job must
// save even when the masters cannot be reached, and the backfill picks up anything missed.
export async function linkOrderToMasters(orderId: number): Promise<void> {
  try {
    const rows = await query("SELECT id, client, style_name, colour, garment_type, description FROM orders WHERE id = $1", [orderId]);
    if (!rows.length) return;
    const o = rows[0];
    const customerId = await customerIdFor(o.client);
    let styleId = "";
    if (clean(o.style_name)) {
      const garmentTypeId = await garmentIdFor(o.garment_type);
      const g = garmentTypeId ? (await refList("garments")).find((x) => String(x.id) === garmentTypeId) : null;
      const smv = g && Number(g.smv) > 0 ? Number(g.smv) : null;
      styleId = await styleIdFor(o.style_name, customerId, { name: o.style_name, garmentTypeId, smv, smvSource: smv ? "garment type" : "" });
    }
    // A job takes its category (and so its critical path template) from its style.
    await query("UPDATE orders SET customer_id = $2, style_id = $3, category_id = COALESCE(NULLIF((SELECT category_id FROM styles WHERE id = $3), ''), category_id) WHERE id = $1", [orderId, customerId || null, styleId || null]);
    if (styleId && clean(o.colour)) {
      const cwId = await colourwayIdFor(styleId, o.colour);
      await query("UPDATE order_colourways SET colourway_id = $2 WHERE order_id = $1 AND colour = $3 AND colourway_id = ''", [orderId, cwId, clean(o.colour)]);
    }
  } catch (err) {
    logger.error({ err, orderId }, "Could not link the job to customers and styles");
  }
}

// One-off: customers, vendors, styles and colourways from what is already in the database, and every existing job linked to
// them. Recorded in masters_backfill so it runs once; safe to run again (every step finds before it makes). Called at start-up
// after the module tables exist.
export async function backfillMasters(): Promise<void> {
  if (!process.env.DATABASE_URL) return;
  const done = await query("SELECT 1 FROM masters_backfill WHERE name = 'customers_styles_v1'");
  if (done.length) return;

  // customers: the shared list keeps its ids, then the names found on jobs, the critical path customer list and the stores
  for (const c of await refList("customers")) {
    const name = clean(c && c.name);
    if (!name) continue;
    const exists = await query("SELECT 1 FROM customers WHERE lower(name) = lower($1)", [name]);
    if (exists.length) continue;
    let placed = false;
    for (const code of codeCandidates(name, "CUST")) {
      const r = await query("INSERT INTO customers (id, code, name, active) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING id", [String(c.id || newId()), code, name, c.active !== false]);
      if (r.length) { placed = true; break; }
      if ((await query("SELECT 1 FROM customers WHERE lower(name) = lower($1)", [name])).length) { placed = true; break; }
    }
    if (!placed) logger.warn({ name }, "Backfill: could not place a customer");
  }
  for (const r of await query("SELECT DISTINCT client AS name FROM orders WHERE client <> ''")) await customerIdFor(r.name);
  try { for (const r of await query("SELECT name FROM cp_customers")) await customerIdFor(r.name); } catch { /* table not there */ }
  try {
    const s = await query("SELECT data FROM stores_settings WHERE key = 'customers'");
    if (s[0] && Array.isArray(s[0].data)) for (const n of s[0].data) await customerIdFor(typeof n === "string" ? n : n && n.name);
  } catch { /* nothing yet */ }

  // vendors: who the fabric came from
  for (const r of await query("SELECT DISTINCT supplier AS name FROM rolls WHERE coalesce(supplier, '') <> ''")) await vendorIdFor(r.name, "fabric");
  for (const r of await query("SELECT DISTINCT supplier AS name FROM receivings WHERE coalesce(supplier, '') <> ''")) await vendorIdFor(r.name, "fabric");
  try {
    const s = await query("SELECT data FROM stores_settings WHERE key = 'supplier-contacts'");
    if (s[0] && s[0].data && typeof s[0].data === "object") for (const n of Object.keys(s[0].data)) await vendorIdFor(n, "fabric");
  } catch { /* nothing yet */ }

  // styles, colourways and the link on every job
  for (const r of await query("SELECT id FROM orders ORDER BY id")) await linkOrderToMasters(Number(r.id));

  await query("INSERT INTO masters_backfill (name) VALUES ('customers_styles_v1') ON CONFLICT DO NOTHING");
  const n = await query("SELECT (SELECT count(*) FROM customers) AS c, (SELECT count(*) FROM styles) AS s, (SELECT count(*) FROM vendors) AS v");
  logger.info({ customers: Number(n[0].c), styles: Number(n[0].s), vendors: Number(n[0].v) }, "Masters backfilled from existing data");
}
