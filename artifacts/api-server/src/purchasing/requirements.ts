import { query } from "../lib/pg";
import { missing } from "./util";

// What a job needs to be bought: its style's bill of materials x the units on the job, against what is in stock and already on order.
// On hand is shared between jobs (each job is worked out on its own), so two jobs can both show the same stock as covering them.

type JobRow = { id: number; order_no: string; client: string; style_name: string; style_id: string | null; delivery_date: string };

// Several jobs are worked out together with one query per kind of fact (the old version ran about ten queries per job and per bill of materials line, which is what made the
// Purchasing requirements page and the trim shortage reports slow when the database is not on the same machine). One job goes through the same code with a list of one.
export async function requirementsForMany(orderIds: number[]): Promise<Map<number, any>> {
  const out = new Map<number, any>();
  if (!orderIds.length) return out;
  const jobs = (await query("SELECT id, order_no, client, style_name, style_id, delivery_date FROM orders WHERE id = ANY($1::int[])", [orderIds])) as JobRow[];
  const styleIds = Array.from(new Set(jobs.map((j) => j.style_id).filter(Boolean))) as string[];
  const jobIds = jobs.map((j) => Number(j.id));
  const [boms, cws, units, openPos] = await Promise.all([
    styleIds.length ? query("SELECT * FROM style_boms WHERE style_id = ANY($1::text[]) ORDER BY style_id, colourway_id, version DESC", [styleIds]) : Promise.resolve([] as any[]),
    query("SELECT id, order_id, colourway_id FROM order_colourways WHERE order_id = ANY($1::int[])", [jobIds]),
    query("SELECT order_id, order_colourway_id, size, ordered FROM order_units WHERE order_id = ANY($1::int[])", [jobIds]),
    query("SELECT COALESCE(l.order_id, p.order_id) AS job_id, p.po_no, p.status, l.description, l.qty_ordered, l.qty_received, to_char(l.due,'YYYY-MM-DD') AS due FROM purchase_order_lines l JOIN purchase_orders p ON p.id = l.po_id WHERE COALESCE(l.order_id, p.order_id) = ANY($1::int[]) AND p.status <> 'cancelled' ORDER BY p.id", [jobIds]),
  ]);
  const latestByStyle = new Map<string, Map<string, any>>();
  for (const b of boms) { const m = latestByStyle.get(b.style_id) || new Map<string, any>(); if (!m.has(b.colourway_id)) m.set(b.colourway_id, b); latestByStyle.set(b.style_id, m); }
  const bomIds = Array.from(new Set(Array.from(latestByStyle.values()).flatMap((m) => Array.from(m.values()).map((b) => b.id))));
  const lineRows = bomIds.length ? await query("SELECT * FROM style_bom_lines WHERE bom_id = ANY($1::bigint[]) ORDER BY position, id", [bomIds]) : [];
  const linesByBom = new Map<string, any[]>();
  for (const l of lineRows) { const a = linesByBom.get(String(l.bom_id)) || []; a.push(l); linesByBom.set(String(l.bom_id), a); }

  // the items the lines point at, by id or by code or name
  const ids = new Set<string>(), codes = new Set<string>(), names = new Set<string>();
  for (const l of lineRows) { if (l.item_id) ids.add(String(l.item_id)); if (l.item_code) codes.add(String(l.item_code).toLowerCase()); if (l.description) names.add(String(l.description).toLowerCase()); }
  const itemRows = (ids.size || codes.size || names.size) ? await query("SELECT * FROM items WHERE id = ANY($1::text[]) OR lower(code) = ANY($2::text[]) OR lower(name) = ANY($3::text[])", [Array.from(ids), Array.from(codes), Array.from(names)]) : [];
  const itemById = new Map<string, any>(itemRows.map((i) => [String(i.id), i]));
  const matchItem = (l: any): any | null => {
    if (l.item_id && itemById.has(String(l.item_id))) return itemById.get(String(l.item_id));
    const code = String(l.item_code || "").toLowerCase(), name = String(l.description || "").toLowerCase();
    return itemRows.find((i) => code !== "" && String(i.code || "").toLowerCase() === code) || itemRows.find((i) => name !== "" && String(i.name || "").toLowerCase() === name) || null;
  };
  const itemIds = Array.from(new Set(itemRows.map((i) => String(i.id))));
  const [onHandRows, onOrderRows] = itemIds.length ? await Promise.all([
    query("SELECT item_id, COALESCE(SUM(qty),0) AS q FROM stock_txns WHERE item_id = ANY($1::text[]) AND warehouse_id NOT IN ('QUAR','FG') GROUP BY item_id", [itemIds]),
    query("SELECT l.item_id, COALESCE(SUM(l.qty_ordered - l.qty_received),0) AS q FROM purchase_order_lines l JOIN purchase_orders p ON p.id = l.po_id WHERE l.item_id = ANY($1::text[]) AND p.status IN ('issued','part_received') AND l.status <> 'closed' GROUP BY l.item_id", [itemIds]),
  ]) : [[], []];
  const onHandBy = new Map<string, number>(onHandRows.map((r: any) => [String(r.item_id), Number(r.q)]));
  const onOrderBy = new Map<string, number>(onOrderRows.map((r: any) => [String(r.item_id), Number(r.q)]));

  for (const job of jobs) {
    const jid = Number(job.id);
    const myCws = cws.filter((c) => Number(c.order_id) === jid);
    const myUnits = units.filter((u) => Number(u.order_id) === jid);
    const raw: any[] = [];
    for (const [cwId, b] of job.style_id ? latestByStyle.get(job.style_id) || new Map<string, any>() : new Map<string, any>()) {
      const mine = cwId === "" ? myUnits : myUnits.filter((u) => myCws.some((c) => Number(c.id) === Number(u.order_colourway_id) && c.colourway_id === cwId));
      if (!mine.length) continue;
      const bySize = new Map<string, number>();
      for (const u of mine) bySize.set(u.size, (bySize.get(u.size) || 0) + Number(u.ordered));
      const total = Array.from(bySize.values()).reduce((a, n) => a + n, 0);
      for (const l of linesByBom.get(String(b.id)) || []) {
        const breaks = l.size_breaks && typeof l.size_breaks === "object" ? l.size_breaks : {};
        const base = Number(l.consumption);
        const perUnit = Object.keys(breaks).length ? Array.from(bySize.entries()).reduce((a, [size, n]) => a + n * (Number(breaks[size]) > 0 ? Number(breaks[size]) : base), 0) : total * base;
        raw.push({ bom: b, line: l, required: perUnit * (1 + Number(l.wastage_pct || 0) / 100), units: total });
      }
    }
    const lines: any[] = [];
    for (const r of raw) {
      const item = matchItem(r.line);
      const itemId = item ? item.id : "";
      const onHand = item ? onHandBy.get(String(item.id)) || 0 : 0;
      const onOrder = item ? onOrderBy.get(String(item.id)) || 0 : 0;
      const required = Math.round(r.required * 1000) / 1000;
      const kind = r.line.kind === "fabric" ? "fabric" : "trim";
      lines.push({
        key: r.bom.id + ":" + r.line.id, bomLineId: Number(r.line.id), kind, itemId, itemCode: item ? item.code : r.line.item_code || "", description: r.line.description, colour: r.line.colour, uom: r.line.uom || "m",
        required, onHand: Math.round(onHand * 1000) / 1000, onOrder: Math.round(onOrder * 1000) / 1000, short: Math.max(0, Math.round((required - onHand - onOrder) * 1000) / 1000),
        stdCost: item && item.std_cost !== null ? Number(item.std_cost) : r.line.unit_cost !== null ? Number(r.line.unit_cost) : null, vendorId: item ? item.vendor_id : "", itemKnown: !!item,
      });
    }
    const open = openPos.filter((o) => Number(o.job_id) === jid).map(({ job_id, ...rest }) => rest);
    out.set(jid, { job: { orderId: job.id, orderNo: job.order_no, customer: job.client, style: job.style_name, delivery: job.delivery_date }, lines, purchaseOrders: open });
  }
  return out;
}

export async function requirementsFor(orderId: number | null) {
  if (orderId === null) {
    const jobs = await query("SELECT id FROM orders WHERE COALESCE(dispatched_date,'') = '' AND status NOT ILIKE '%cancel%' AND status NOT ILIKE '%dispatch%' ORDER BY delivery_date, id");
    const many = await requirementsForMany(jobs.map((j) => Number(j.id)));
    const out: any[] = [];
    for (const j of jobs) {
      const r: any = many.get(Number(j.id));
      if (!r || !r.lines.length) continue;
      const short = r.lines.filter((l: any) => l.short > 0);
      out.push({ ...r.job, lines: r.lines.length, shortLines: short.length, shortValue: Math.round(short.reduce((a: number, l: any) => a + l.short * (l.stdCost || 0), 0) * 100) / 100 });
    }
    return { jobs: out };
  }
  const r = (await requirementsForMany([orderId])).get(orderId);
  if (!r) throw missing("Job");
  return r;
}
