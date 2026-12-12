import type { IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { audit } from "../lib/audit";
import { nextDocNo } from "../lib/docNumbers";
import { postTxn } from "../stock/ledger";
import { text, num, fail, bad, missing, isDay } from "../purchasing/util";

type Q = (t: string, p?: unknown[]) => Promise<any[]>;
const OPS = ["sew", "embroidery", "print", "wash", "full_cmt"];

// What a contractor holds of one operation, by size: issued less returned (perfects and rejects). Materials are tracked by lot.
export async function cmtPosition(opId: number, q: Q = query) {
  const issued = await q("SELECT l.size, SUM(l.qty)::int AS n FROM cmt_movement_lines l JOIN cmt_movements m ON m.id = l.movement_id WHERE m.cmt_op_id = $1 AND m.kind = 'issue' GROUP BY l.size", [opId]);
  const back = await q("SELECT l.size, SUM(l.perfects)::int AS p, SUM(l.rejects)::int AS r FROM cmt_movement_lines l JOIN cmt_movements m ON m.id = l.movement_id WHERE m.cmt_op_id = $1 AND m.kind = 'return' GROUP BY l.size", [opId]);
  const sizes = Array.from(new Set([...issued.map((x) => x.size), ...back.map((x) => x.size)])).sort();
  const rows = sizes.map((size) => { const i = Number((issued.find((x) => x.size === size) || { n: 0 }).n), b = back.find((x) => x.size === size) || { p: 0, r: 0 }; return { size, issued: i, perfects: Number(b.p), rejects: Number(b.r), outstanding: i - Number(b.p) - Number(b.r) }; });
  const t = rows.reduce((a, r) => ({ issued: a.issued + r.issued, perfects: a.perfects + r.perfects, rejects: a.rejects + r.rejects, outstanding: a.outstanding + r.outstanding }), { issued: 0, perfects: 0, rejects: 0, outstanding: 0 });
  return { rows, ...t };
}

export async function invoicedOnOp(opId: number, q: Q = query): Promise<number> {
  const r = await q("SELECT COALESCE(SUM(l.qty),0) AS n FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id WHERE l.cmt_op_id = $1 AND i.status <> 'void' AND i.kind = 'contractor'", [opId]);
  const c = await q("SELECT COALESCE(SUM(l.qty),0) AS n FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id WHERE l.cmt_op_id = $1 AND i.status <> 'void' AND i.kind = 'vendor_credit'", [opId]);
  return Number(r[0].n) - Number(c[0].n);
}

export function registerCmt(router: IRouter) {
  const view = requirePerm("finance.view");
  const edit = requirePerm("finance.edit");
  const actor = (req: any) => text(req.body && req.body.by, 80) || "Demo user";

  const OP_SQL = "SELECT o.*, j.order_no, j.client, j.style_name, v.name AS vendor_name, v.code AS vendor_code, to_char(o.due_day,'YYYY-MM-DD') AS due_s FROM cmt_operations o LEFT JOIN orders j ON j.id = o.order_id LEFT JOIN vendors v ON v.id = o.vendor_id";
  // The position and invoiced quantity of many operations in three grouped queries (the list used to ask four questions for every operation).
  async function summariesFor(ids: number[]): Promise<Map<number, { pos: { issued: number; perfects: number; rejects: number; outstanding: number }; inv: number }>> {
    const out = new Map<number, { pos: { issued: number; perfects: number; rejects: number; outstanding: number }; inv: number }>();
    for (const id of ids) out.set(id, { pos: { issued: 0, perfects: 0, rejects: 0, outstanding: 0 }, inv: 0 });
    if (!ids.length) return out;
    for (const r of await query("SELECT m.cmt_op_id AS op, m.kind, SUM(l.qty)::int AS q, SUM(l.perfects)::int AS p, SUM(l.rejects)::int AS r FROM cmt_movement_lines l JOIN cmt_movements m ON m.id = l.movement_id WHERE m.cmt_op_id = ANY($1::bigint[]) GROUP BY m.cmt_op_id, m.kind", [ids])) {
      const s = out.get(Number(r.op)); if (!s) continue;
      if (r.kind === "issue") s.pos.issued += Number(r.q); else if (r.kind === "return") { s.pos.perfects += Number(r.p); s.pos.rejects += Number(r.r); }
    }
    for (const s of out.values()) s.pos.outstanding = s.pos.issued - s.pos.perfects - s.pos.rejects;
    for (const r of await query("SELECT l.cmt_op_id AS op, i.kind, COALESCE(SUM(l.qty),0) AS n FROM invoice_lines l JOIN invoices i ON i.id = l.invoice_id WHERE l.cmt_op_id = ANY($1::bigint[]) AND i.status <> 'void' AND i.kind IN ('contractor','vendor_credit') GROUP BY l.cmt_op_id, i.kind", [ids])) {
      const s = out.get(Number(r.op)); if (s) s.inv += (r.kind === "contractor" ? 1 : -1) * Number(r.n);
    }
    return out;
  }
  const opOut = async (o: any, pre?: { pos: { issued: number; perfects: number; rejects: number; outstanding: number }; inv: number }) => {
    const pos = pre ? pre.pos : await cmtPosition(Number(o.id)); const inv = pre ? pre.inv : await invoicedOnOp(Number(o.id));
    return { id: Number(o.id), opNo: o.op_no, orderId: o.order_id, orderNo: o.order_no || "", client: o.client || "", style: o.style_name || "", vendorId: o.vendor_id, vendorName: o.vendor_name || "", vendorCode: o.vendor_code || "", operation: o.operation, ratePerUnit: Number(o.rate_per_unit), currency: o.currency, agreedQty: o.agreed_qty, dueDay: o.due_s, status: o.status, smv: o.smv === null ? null : Number(o.smv), notes: o.notes,
      issued: pos.issued, returned: pos.perfects + pos.rejects, perfects: pos.perfects, rejects: pos.rejects, outstanding: pos.outstanding, invoicedQty: inv, toInvoice: Math.max(0, pos.perfects - inv), expectedValue: Math.round(o.agreed_qty * Number(o.rate_per_unit) * 100) / 100 };
  };
  const statusOf = async (opId: number, q: Q = query) => {
    const p = await cmtPosition(opId, q);
    const cur = (await q("SELECT status FROM cmt_operations WHERE id = $1", [opId]))[0];
    if (cur.status === "closed" || cur.status === "cancelled") return cur.status;
    const st = p.issued === 0 ? "open" : p.perfects + p.rejects === 0 ? "issued" : "part_returned";
    await q("UPDATE cmt_operations SET status = $2 WHERE id = $1", [opId, st]);
    return st;
  };

  router.get("/cmt/operations", view, async (req, res) => {
    try {
      const where: string[] = []; const vals: unknown[] = [];
      if (text(req.query.status)) { vals.push(text(req.query.status, 20)); where.push("o.status = $" + vals.length); }
      if (text(req.query.vendorId)) { vals.push(text(req.query.vendorId, 60)); where.push("o.vendor_id = $" + vals.length); }
      if (num(req.query.orderId) !== null) { vals.push(num(req.query.orderId)); where.push("o.order_id = $" + vals.length); }
      const rows = await query(OP_SQL + (where.length ? " WHERE " + where.join(" AND ") : "") + " ORDER BY o.id DESC LIMIT 300", vals);
      const sums = await summariesFor(rows.map((r) => Number(r.id)));
      res.json(await Promise.all(rows.map((r) => opOut(r, sums.get(Number(r.id))))));
    } catch (e) { fail(res, e); }
  });

  router.post("/cmt/operations", edit, async (req, res) => {
    try {
      const b = req.body || {};
      const job = (await query("SELECT id, ordered_quantity FROM orders WHERE id = $1", [num(b.orderId)]))[0];
      if (!job) throw bad("Choose the job.");
      const vendor = (await query("SELECT id, kind, active FROM vendors WHERE id = $1", [text(b.vendorId, 60)]))[0];
      if (!vendor || !vendor.active) throw bad("Choose the contractor.");
      if (!["CMT", "outwork", "service"].includes(vendor.kind)) throw bad("That vendor is not a contractor (its kind is " + vendor.kind + ").");
      const operation = text(b.operation, 20) || "full_cmt";
      if (!OPS.includes(operation)) throw bad("The operation must be one of " + OPS.join(", ") + ".");
      const rate = Number(b.ratePerUnit);
      if (!Number.isFinite(rate) || rate < 0) throw bad("Enter the agreed rate per unit (0 or more).");
      const agreed = b.agreedQty === undefined || b.agreedQty === "" ? job.ordered_quantity : Number(b.agreedQty);
      if (!Number.isInteger(agreed) || agreed < 1) throw bad("The agreed quantity must be a whole number, 1 or more.");
      if (b.dueDay && !isDay(b.dueDay)) throw bad("The due date must be yyyy-mm-dd.");
      const id = await withTx(async (q) => {
        const no = await nextDocNo("CMT", q);
        const r = await q("INSERT INTO cmt_operations (op_no, order_id, vendor_id, operation, rate_per_unit, agreed_qty, due_day, smv, ppo_id, notes, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id", [no, job.id, vendor.id, operation, rate, agreed, b.dueDay || null, num(b.smv), num(b.ppoId), text(b.notes, 300), actor(req)]);
        return Number(r[0].id);
      });
      await audit(req, "create", "cmt_operation", id);
      res.status(201).json(await opOut((await query(OP_SQL + " WHERE o.id = $1", [id]))[0]));
    } catch (e) { fail(res, e); }
  });

  const MV_SQL = "SELECT m.*, to_char(m.at,'YYYY-MM-DD HH24:MI') AS at_s FROM cmt_movements m";
  async function movementOut(m: any) {
    const lines = await query("SELECT size, qty, perfects, rejects, reject_reasons FROM cmt_movement_lines WHERE movement_id = $1 ORDER BY id", [m.id]);
    const items = await query("SELECT mi.lot_id, mi.item_id, mi.qty, it.name, it.code, it.uom, l.lot_no FROM cmt_movement_items mi LEFT JOIN items it ON it.id = mi.item_id LEFT JOIN material_lots l ON l.id = mi.lot_id WHERE mi.movement_id = $1 ORDER BY mi.id", [m.id]);
    return { id: Number(m.id), docNo: m.doc_no, kind: m.kind, at: m.at_s, by: m.by_user, signedBy: m.signed_by, note: m.note,
      lines: lines.map((l) => ({ size: l.size, qty: l.qty, perfects: l.perfects, rejects: l.rejects, rejectReasons: l.reject_reasons })),
      items: items.map((i) => ({ lotId: Number(i.lot_id), itemId: i.item_id, name: i.name || "", code: i.code || "", lotNo: i.lot_no || "", uom: i.uom || "", qty: Number(i.qty) })) };
  }

  router.get("/cmt/operations/:id", view, async (req, res) => {
    try {
      const o = (await query(OP_SQL + " WHERE o.id = $1", [Number(req.params.id)]))[0];
      if (!o) throw missing("CMT operation");
      const pos = await cmtPosition(Number(o.id));
      const mvs = await query(MV_SQL + " WHERE m.cmt_op_id = $1 ORDER BY m.id", [o.id]);
      const mats = await query("SELECT mi.lot_id, mi.item_id, it.name, it.uom, l.lot_no, SUM(CASE WHEN m.kind = 'issue' THEN mi.qty ELSE 0 END) AS issued, SUM(CASE WHEN m.kind = 'return' THEN mi.qty ELSE 0 END) AS back FROM cmt_movement_items mi JOIN cmt_movements m ON m.id = mi.movement_id LEFT JOIN items it ON it.id = mi.item_id LEFT JOIN material_lots l ON l.id = mi.lot_id WHERE m.cmt_op_id = $1 GROUP BY mi.lot_id, mi.item_id, it.name, it.uom, l.lot_no", [o.id]);
      const invs = await query("SELECT DISTINCT i.id, i.inv_no, i.reference, i.status, i.total, to_char(i.date,'YYYY-MM-DD') AS date_s FROM invoices i JOIN invoice_lines l ON l.invoice_id = i.id WHERE l.cmt_op_id = $1 ORDER BY i.id", [o.id]);
      res.json({ ...(await opOut(o)), sizes: pos.rows, materials: mats.map((m) => ({ lotId: Number(m.lot_id), itemId: m.item_id, name: m.name || "", uom: m.uom || "", lotNo: m.lot_no || "", issued: Number(m.issued), returned: Number(m.back), outstanding: Math.round((Number(m.issued) - Number(m.back)) * 1000) / 1000 })), movements: await Promise.all(mvs.map(movementOut)), invoices: invs.map((i) => ({ id: Number(i.id), invNo: i.inv_no, reference: i.reference, status: i.status, total: Number(i.total), date: i.date_s })) });
    } catch (e) { fail(res, e); }
  });
  router.get("/cmt/movements/:id", view, async (req, res) => {
    try {
      const m = (await query(MV_SQL + " WHERE m.id = $1", [Number(req.params.id)]))[0];
      if (!m) throw missing("CMT note");
      const o = (await query(OP_SQL + " WHERE o.id = $1", [m.cmt_op_id]))[0];
      res.json({ ...(await movementOut(m)), op: await opOut(o) });
    } catch (e) { fail(res, e); }
  });

  // sizes the job orders (summed over colours), for the size checks
  async function jobSizes(orderId: number, q: Q = query): Promise<Map<string, number>> {
    const r = await q("SELECT size, SUM(ordered)::int AS n FROM order_units WHERE order_id = $1 GROUP BY size", [orderId]);
    return new Map(r.map((x) => [x.size, Number(x.n)]));
  }
  const lotBalance = async (lotId: number, q: Q = query) => Number((await q("SELECT COALESCE(SUM(qty),0) AS n FROM stock_txns WHERE lot_id = $1", [lotId]))[0].n);

  router.post("/cmt/operations/:id/issue", edit, async (req, res) => {
    try {
      const id = Number(req.params.id), b = req.body || {};
      const o = (await query("SELECT * FROM cmt_operations WHERE id = $1", [id]))[0];
      if (!o) throw missing("CMT operation");
      if (["closed", "cancelled"].includes(o.status)) throw bad("This operation is " + o.status + ".");
      const lines: any[] = Array.isArray(b.lines) ? b.lines.filter((l: any) => Number(l.qty) > 0) : [];
      const items: any[] = Array.isArray(b.items) ? b.items.filter((l: any) => Number(l.qty) > 0) : [];
      if (!lines.length && !items.length) throw bad("Add the units or the materials being sent.");
      const signedBy = text(b.signedBy, 80);
      if (!signedBy) throw bad("The person releasing the goods must sign.");
      const mid = await withTx(async (q) => {
        // Lock the operation, then check the position and the lot balances, so two overlapping notes cannot both pass the same check.
        const cur = (await q("SELECT status FROM cmt_operations WHERE id = $1 FOR UPDATE", [id]))[0];
        if (!cur || ["closed", "cancelled"].includes(cur.status)) throw bad("This operation is " + (cur ? cur.status : "gone") + ".");
        const sizes = await jobSizes(Number(o.order_id), q); const pos = await cmtPosition(id, q);
        const seen = new Set<string>();
        for (const [i, l] of lines.entries()) {
          const size = text(l.size, 12), qty = Number(l.qty);
          if (!Number.isInteger(qty) || qty < 1) throw bad("Line " + (i + 1) + ": the quantity must be a whole number, 1 or more.");
          if (!sizes.has(size)) throw bad("Line " + (i + 1) + ": size " + size + " is not on the job.");
          if (seen.has(size)) throw bad("Line " + (i + 1) + ": size " + size + " is listed twice.");
          seen.add(size);
          const have = (pos.rows.find((r) => r.size === size) || { issued: 0 }).issued;
          const cap = Math.ceil((sizes.get(size) as number) * 1.1);
          if (have + qty > cap) throw bad("Line " + (i + 1) + ": " + (have + qty) + " of size " + size + " would be more than 110% of the " + sizes.get(size) + " ordered.");
        }
        const taken = new Map<number, number>();
        for (const [i, it] of items.entries()) {
          const lot = (await q("SELECT id, item_id, warehouse_id, unit_cost FROM material_lots WHERE id = $1", [num(it.lotId)]))[0];
          if (!lot) throw bad("Material " + (i + 1) + ": choose a trim lot.");
          if (Number(it.qty) <= 0) throw bad("Material " + (i + 1) + ": the quantity must be more than 0.");
          await q("SELECT pg_advisory_xact_lock(hashtext($1))", ["trim-item:" + lot.item_id]);
          const bal = (await lotBalance(Number(lot.id), q)) - (taken.get(Number(lot.id)) || 0);
          if (Number(it.qty) > bal + 1e-9) throw bad("Material " + (i + 1) + ": only " + bal + " is left in that lot.");
          taken.set(Number(lot.id), (taken.get(Number(lot.id)) || 0) + Number(it.qty));
        }
        const no = await nextDocNo("CMTI", q);
        const ins = await q("INSERT INTO cmt_movements (cmt_op_id, kind, doc_no, by_user, note, signed_by) VALUES ($1,'issue',$2,$3,$4,$5) RETURNING id", [id, no, actor(req), text(b.note, 300), signedBy]);
        for (const l of lines) await q("INSERT INTO cmt_movement_lines (movement_id, size, qty) VALUES ($1,$2,$3)", [ins[0].id, text(l.size, 12), Number(l.qty)]);
        for (const it of items) {
          const lot = (await q("SELECT id, item_id, warehouse_id, unit_cost, uom FROM material_lots WHERE id = $1", [num(it.lotId)]))[0];
          await q("INSERT INTO cmt_movement_items (movement_id, lot_id, item_id, qty) VALUES ($1,$2,$3,$4)", [ins[0].id, lot.id, lot.item_id, Number(it.qty)]);
          await postTxn({ kind: "CMT_ISSUE", itemId: lot.item_id, lotId: Number(lot.id), qty: -Number(it.qty), warehouseId: lot.warehouse_id || "MAIN", uom: lot.uom || "each", unitCost: lot.unit_cost === null ? null : Number(lot.unit_cost), docType: "CMTI", docId: no, orderId: Number(o.order_id), counterpartyType: "vendor", counterpartyId: o.vendor_id, by: signedBy }, q);
        }
        await statusOf(id, q);
        return Number(ins[0].id);
      });
      await audit(req, "issue", "cmt_operation", id);
      res.status(201).json(await movementOut((await query(MV_SQL + " WHERE m.id = $1", [mid]))[0]));
    } catch (e) { fail(res, e); }
  });

  router.post("/cmt/operations/:id/return", edit, async (req, res) => {
    try {
      const id = Number(req.params.id), b = req.body || {};
      const o = (await query("SELECT * FROM cmt_operations WHERE id = $1", [id]))[0];
      if (!o) throw missing("CMT operation");
      if (["closed", "cancelled"].includes(o.status)) throw bad("This operation is " + o.status + ".");
      const lines: any[] = Array.isArray(b.lines) ? b.lines.filter((l: any) => Number(l.perfects || 0) + Number(l.rejects || 0) > 0) : [];
      const items: any[] = Array.isArray(b.items) ? b.items.filter((l: any) => Number(l.qty) > 0) : [];
      if (!lines.length && !items.length) throw bad("Add what came back.");
      const signedBy = text(b.signedBy, 80);
      if (!signedBy) throw bad("The person receiving the goods must sign.");
      const mid = await withTx(async (q) => {
        // Lock the operation, then check what is still at the contractor, so two overlapping returns cannot both take the same units.
        const cur = (await q("SELECT status FROM cmt_operations WHERE id = $1 FOR UPDATE", [id]))[0];
        if (!cur || ["closed", "cancelled"].includes(cur.status)) throw bad("This operation is " + (cur ? cur.status : "gone") + ".");
        const pos = await cmtPosition(id, q);
        const seenSize = new Map<string, number>();
        for (const [i, l] of lines.entries()) {
          const size = text(l.size, 12), p = Number(l.perfects || 0), r = Number(l.rejects || 0);
          if (!Number.isInteger(p) || !Number.isInteger(r) || p < 0 || r < 0) throw bad("Line " + (i + 1) + ": perfects and rejects must be whole numbers, 0 or more.");
          const row = pos.rows.find((x) => x.size === size);
          if (!row) throw bad("Line " + (i + 1) + ": nothing of size " + size + " was sent.");
          const already = seenSize.get(size) || 0;
          if (p + r + already > row.outstanding) throw bad("Line " + (i + 1) + ": only " + row.outstanding + " of size " + size + " are still at the contractor.");
          seenSize.set(size, already + p + r);
          if (r > 0) { const rs = Object.values(l.rejectReasons || {}).reduce((a: number, n: any) => a + Number(n || 0), 0); if (rs !== r) throw bad("Line " + (i + 1) + ": the reject reasons add up to " + rs + " but " + r + " are rejected. Give a reason for each."); }
        }
        const seenLot = new Map<number, number>();
        for (const [i, it] of items.entries()) {
          const out = await q("SELECT COALESCE(SUM(CASE WHEN m.kind = 'issue' THEN mi.qty ELSE -mi.qty END),0) AS n FROM cmt_movement_items mi JOIN cmt_movements m ON m.id = mi.movement_id WHERE m.cmt_op_id = $1 AND mi.lot_id = $2", [id, num(it.lotId)]);
          const already = seenLot.get(Number(it.lotId)) || 0;
          if (Number(it.qty) + already > Number(out[0].n) + 1e-9) throw bad("Material " + (i + 1) + ": only " + Number(out[0].n) + " of that lot is still at the contractor.");
          seenLot.set(Number(it.lotId), already + Number(it.qty));
        }
        const no = await nextDocNo("CMTR", q);
        const ins = await q("INSERT INTO cmt_movements (cmt_op_id, kind, doc_no, by_user, note, signed_by) VALUES ($1,'return',$2,$3,$4,$5) RETURNING id", [id, no, actor(req), text(b.note, 300), signedBy]);
        for (const l of lines) {
          const reasons: Record<string, number> = {}; if (l.rejectReasons) for (const [k, v] of Object.entries(l.rejectReasons)) if (Number(v) > 0) reasons[text(k, 80)] = Number(v);
          await q("INSERT INTO cmt_movement_lines (movement_id, size, qty, perfects, rejects, reject_reasons) VALUES ($1,$2,$3,$4,$5,$6)", [ins[0].id, text(l.size, 12), Number(l.perfects || 0) + Number(l.rejects || 0), Number(l.perfects || 0), Number(l.rejects || 0), JSON.stringify(reasons)]);
        }
        for (const it of items) {
          const lot = (await q("SELECT id, item_id, warehouse_id, unit_cost, uom FROM material_lots WHERE id = $1", [num(it.lotId)]))[0];
          await q("INSERT INTO cmt_movement_items (movement_id, lot_id, item_id, qty) VALUES ($1,$2,$3,$4)", [ins[0].id, lot.id, lot.item_id, Number(it.qty)]);
          await postTxn({ kind: "CMT_RETURN", itemId: lot.item_id, lotId: Number(lot.id), qty: Number(it.qty), warehouseId: lot.warehouse_id || "MAIN", uom: lot.uom || "each", unitCost: lot.unit_cost === null ? null : Number(lot.unit_cost), docType: "CMTR", docId: no, orderId: Number(o.order_id), counterpartyType: "vendor", counterpartyId: o.vendor_id, by: signedBy }, q);
        }
        await statusOf(id, q);
        return Number(ins[0].id);
      });
      await audit(req, "return", "cmt_operation", id);
      res.status(201).json(await movementOut((await query(MV_SQL + " WHERE m.id = $1", [mid]))[0]));
    } catch (e) { fail(res, e); }
  });

  router.post("/cmt/operations/:id/close", edit, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const o = (await query("SELECT status FROM cmt_operations WHERE id = $1", [id]))[0];
      if (!o) throw missing("CMT operation");
      const pos = await cmtPosition(id);
      if (pos.issued === 0) throw bad("Nothing was sent, so there is nothing to close. Cancel it instead.");
      if (pos.outstanding > 0) throw bad(pos.outstanding + " units are still at the contractor. Receive them back first.");
      const mats = await query("SELECT COALESCE(SUM(CASE WHEN m.kind = 'issue' THEN mi.qty ELSE -mi.qty END),0) AS n FROM cmt_movement_items mi JOIN cmt_movements m ON m.id = mi.movement_id WHERE m.cmt_op_id = $1", [id]);
      if (Math.abs(Number(mats[0].n)) > 1e-9) throw bad("Materials are still at the contractor (" + Number(mats[0].n) + "). Receive them back or return them first.");
      await query("UPDATE cmt_operations SET status = 'closed' WHERE id = $1", [id]);
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });
  router.post("/cmt/operations/:id/cancel", edit, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const o = (await query("SELECT status FROM cmt_operations WHERE id = $1", [id]))[0];
      if (!o) throw missing("CMT operation");
      if ((await query("SELECT 1 FROM cmt_movements WHERE cmt_op_id = $1", [id])).length) throw bad("Goods have moved on this operation, so it cannot be cancelled. Close it once everything is back.");
      if ((await query("SELECT 1 FROM invoice_lines WHERE cmt_op_id = $1", [id])).length) throw bad("An invoice is against this operation.");
      await query("UPDATE cmt_operations SET status = 'cancelled' WHERE id = $1", [id]);
      res.json({ ok: true });
    } catch (e) { fail(res, e); }
  });

  // Stock at contractors: units still out by operation and size, and materials still out by lot.
  router.get("/cmt/stock", view, async (_req, res) => {
    try {
      const ops = await query(OP_SQL + " WHERE o.status IN ('issued','part_returned') ORDER BY v.name, o.id");
      const units = [];
      for (const o of ops) { const p = await cmtPosition(Number(o.id)); if (p.outstanding > 0) units.push({ opId: Number(o.id), opNo: o.op_no, vendorName: o.vendor_name, orderNo: o.order_no, outstanding: p.outstanding, bySize: p.rows.filter((r) => r.outstanding > 0).map((r) => ({ size: r.size, qty: r.outstanding })) }); }
      const mats = await query("SELECT o.vendor_id, v.name AS vendor_name, o.op_no, mi.lot_id, mi.item_id, it.name, it.uom, l.lot_no, SUM(CASE WHEN m.kind = 'issue' THEN mi.qty ELSE -mi.qty END) AS n FROM cmt_movement_items mi JOIN cmt_movements m ON m.id = mi.movement_id JOIN cmt_operations o ON o.id = m.cmt_op_id LEFT JOIN vendors v ON v.id = o.vendor_id LEFT JOIN items it ON it.id = mi.item_id LEFT JOIN material_lots l ON l.id = mi.lot_id GROUP BY o.vendor_id, v.name, o.op_no, mi.lot_id, mi.item_id, it.name, it.uom, l.lot_no HAVING SUM(CASE WHEN m.kind = 'issue' THEN mi.qty ELSE -mi.qty END) > 0 ORDER BY v.name");
      res.json({ units, materials: mats.map((m) => ({ vendorName: m.vendor_name, opNo: m.op_no, lotId: Number(m.lot_id), itemId: m.item_id, name: m.name, uom: m.uom, lotNo: m.lot_no, qty: Number(m.n) })) });
    } catch (e) { fail(res, e); }
  });
}
