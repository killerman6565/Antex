import { Router, type IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { nextDocNo } from "../lib/docNumbers";
import { planStatus, overproduction, saToday, daysBetween } from "@workspace/production-calc/antex";
import { text, num, fail, bad, missing, int, bool, dayStr, actor, event, assertDept, settings, settingNum, r1, type Q } from "./util";

// Orders: a customer order with lines in metres. A line goes to a department from its product's route and lands in that department's queue as a job.
// The status of an order is worked out from its lines, jobs and packed units, never typed in. Mounted at /api/ax/orders.
const router: IRouter = Router();
const view = requirePerm("ax.view");
const edit = requirePerm("ax.edit");

// One line's figures: what was made, packed, dispatched and rejected, and where it is on the boards.
const LINE_SQL = `
SELECT ol.*, o.no AS order_no, o.customer, o.due AS order_due, o.stock_order,
  coalesce((SELECT sum(j.produced_m) FROM ax_jobs j WHERE j.line_id = ol.id AND j.kind = 'main' AND j.status <> 'cancelled'), 0) AS produced,
  coalesce((SELECT sum(u.metres) FROM ax_units u WHERE u.line_id = ol.id AND u.kind = 'unit' AND u.status <> 'void'), 0) AS packed,
  coalesce((SELECT sum(u.metres) FROM ax_units u WHERE u.line_id = ol.id AND u.kind = 'unit' AND u.status = 'dispatched'), 0) AS dispatched,
  coalesce((SELECT sum(rj.metres) FROM ax_rejects rj WHERE rj.line_id = ol.id), 0) AS rejected,
  (SELECT count(*)::int FROM ax_jobs j WHERE j.line_id = ol.id AND j.kind = 'main' AND j.status = 'running') AS running_jobs,
  (SELECT count(*)::int FROM ax_jobs j WHERE j.line_id = ol.id AND j.kind = 'main' AND j.machine <> '' AND j.status IN ('planned','ready','stopped','draft')) AS planned_jobs,
  (SELECT count(*)::int FROM ax_jobs j WHERE j.line_id = ol.id AND j.kind = 'main' AND j.status = 'done') AS done_jobs,
  (SELECT count(*)::int FROM ax_jobs j WHERE j.line_id = ol.id AND j.kind = 'main' AND j.status <> 'cancelled') AS jobs,
  (SELECT max(j.planned_end) FROM ax_jobs j WHERE j.line_id = ol.id AND j.status IN ('planned','ready','running','stopped','draft')) AS predicted_end
FROM ax_order_lines ol JOIN ax_orders o ON o.id = ol.order_id`;

export type LineView = ReturnType<typeof lineOut>;
export function lineOut(l: any, pack: number, buffer: number) {
  const ordered = Number(l.qty), packed = Number(l.packed), produced = Number(l.produced), dispatched = Number(l.dispatched);
  const done = ordered > 0 && packed >= ordered - 0.0001;
  const stage = l.cancelled ? "cancelled" : dispatched >= ordered - 0.0001 && ordered > 0 ? "dispatched" : done ? "packed" : produced > 0 && l.running_jobs === 0 && Number(l.done_jobs) === Number(l.jobs) && Number(l.jobs) > 0 ? "made" : l.running_jobs > 0 ? "running" : l.planned_jobs > 0 ? "planned" : "waiting";
  const due = l.due ? String(l.due).slice(0, 10) : l.order_due ? String(l.order_due).slice(0, 10) : null;
  const finish = l.predicted_end ? new Date(l.predicted_end) : null;
  const risk = stage === "packed" || stage === "dispatched" || stage === "cancelled" ? "on_track" : planStatus(finish, due, pack, buffer);
  const over = overproduction(ordered, Math.max(packed, produced));
  return { id: l.id, orderId: l.order_id, orderNo: l.order_no, lineNo: l.line_no, suffix: l.order_no + "-" + l.line_no + "-1", customer: l.customer, productCode: l.product_code, productName: l.product_name, dept: l.dept, qty: ordered, unit: l.unit, due, notes: l.notes, packaging: l.packaging, pieceWeightGpm: l.piece_weight_gpm === null ? null : Number(l.piece_weight_gpm), cancelled: l.cancelled,
    producedM: r1(produced), packedM: r1(packed), dispatchedM: r1(dispatched), rejectedM: r1(Number(l.rejected)), stage, risk, predictedEnd: finish ? finish.toISOString() : null, overM: over.overM, overPct: over.overPct, stockOrder: l.stock_order };
}
const STAGE_RANK: Record<string, number> = { waiting: 0, planned: 1, running: 2, made: 3, packed: 4, dispatched: 5, cancelled: 6 };
export function orderStage(lines: LineView[]): string {
  const live = lines.filter((l) => l.stage !== "cancelled");
  if (!live.length) return "cancelled";
  if (live.every((l) => l.stage === "dispatched")) return "dispatched";
  if (live.every((l) => l.stage === "packed" || l.stage === "dispatched")) return "packed";
  if (live.some((l) => l.stage === "running")) return "running";
  const min = Math.min(...live.map((l) => STAGE_RANK[l.stage])), max = Math.max(...live.map((l) => STAGE_RANK[l.stage]));
  if (max >= STAGE_RANK.running || (min < STAGE_RANK.planned && max >= STAGE_RANK.planned && live.some((l) => l.stage === "made"))) return "running";
  return live.some((l) => l.stage === "planned") ? "planned" : "waiting";
}
const worstRisk = (lines: LineView[]) => lines.some((l) => l.risk === "late") ? "late" : lines.some((l) => l.risk === "at_risk") ? "at_risk" : lines.every((l) => l.risk === "no_date") ? "no_date" : "on_track";

async function loadLines(orderIds: number[]): Promise<any[]> {
  if (!orderIds.length) return [];
  return query(LINE_SQL + " WHERE ol.order_id = ANY($1::int[]) ORDER BY ol.order_id, ol.line_no", [orderIds]);
}

// The list: filters by status, department, customer, search and late. Newest first.
router.get("/", view, async (req, res) => {
  try {
    const st = await settings(); const pack = settingNum(st, "packLeadDays", 1), buf = settingNum(st, "bufferDays", 1);
    const where: string[] = ["o.status <> 'cancelled'"]; const v: unknown[] = [];
    const q = text(req.query.q, 80);
    if (q) { v.push("%" + q.replace(/[%_]/g, "") + "%"); where.push("(o.no ILIKE $" + v.length + " OR o.customer ILIKE $" + v.length + " OR o.po ILIKE $" + v.length + " OR EXISTS (SELECT 1 FROM ax_order_lines x WHERE x.order_id = o.id AND (x.product_code ILIKE $" + v.length + " OR x.product_name ILIKE $" + v.length + ")))"); }
    if (text(req.query.customer)) { v.push(text(req.query.customer, 120)); where.push("o.customer = $" + v.length); }
    if (text(req.query.dept)) { v.push(text(req.query.dept, 30)); where.push("EXISTS (SELECT 1 FROM ax_order_lines x WHERE x.order_id = o.id AND x.dept = $" + v.length + " AND NOT x.cancelled)"); }
    const orders = await query("SELECT o.* FROM ax_orders o WHERE " + where.join(" AND ") + " ORDER BY o.created_at DESC LIMIT 600", v);
    const lines = await loadLines(orders.map((o: any) => o.id));
    const by = new Map<number, LineView[]>();
    for (const l of lines) { const a = by.get(l.order_id) || []; a.push(lineOut(l, pack, buf)); by.set(l.order_id, a); }
    const dept = text(req.query.dept, 30), status = text(req.query.status, 20), late = text(req.query.late) === "1";
    let out = orders.map((o: any) => {
      const ls = (by.get(o.id) || []).filter((l) => !dept || l.dept === dept);
      const stage = orderStage(ls);
      const ordered = ls.reduce((s, l) => s + (l.cancelled ? 0 : l.qty), 0), packed = ls.reduce((s, l) => s + l.packedM, 0), produced = ls.reduce((s, l) => s + l.producedM, 0);
      return { id: o.id, no: o.no, customer: o.customer, po: o.po, due: o.due ? String(o.due).slice(0, 10) : null, source: o.source, stockOrder: o.stock_order, createdAt: o.created_at, lines: ls.length, depts: [...new Set(ls.map((l) => l.dept))], stage, risk: stage === "packed" || stage === "dispatched" ? "on_track" : worstRisk(ls), orderedM: r1(ordered), producedM: r1(produced), packedM: r1(packed), progressPct: ordered > 0 ? Math.min(100, Math.round((packed / ordered) * 100)) : 0, overM: r1(ls.reduce((s, l) => s + l.overM, 0)) };
    });
    if (status === "open") out = out.filter((o) => o.stage !== "dispatched" && o.stage !== "cancelled");
    else if (status) out = out.filter((o) => o.stage === status);
    if (late) out = out.filter((o) => o.risk === "late");
    res.json(out.slice(0, Math.min(400, int(req.query.limit, 200))));
  } catch (e) { fail(res, e); }
});

// Copy the last order for a customer (repeat orders are most of the work).
router.get("/last", view, async (req, res) => {
  try {
    const name = text(req.query.customer, 120); if (!name) throw bad("Choose a customer.");
    const o = (await query("SELECT id, no, po, created_at FROM ax_orders WHERE customer = $1 AND status <> 'cancelled' ORDER BY created_at DESC LIMIT 1", [name]))[0];
    if (!o) { res.json({ order: null, lines: [] }); return; }
    const lines = await query("SELECT l.product_code AS \"productCode\", l.product_name AS \"productName\", l.qty, l.unit, l.dept FROM ax_order_lines l WHERE l.order_id = $1 AND NOT l.cancelled ORDER BY l.line_no", [o.id]);
    res.json({ order: { id: o.id, no: o.no, po: o.po, createdAt: o.created_at }, lines });
  } catch (e) { fail(res, e); }
});

// A pasted email or Excel block becomes a draft order to confirm: product codes are recognised, quantities read, a PO and a due date looked for.
// It never creates anything: the order clerk checks the draft and saves it (and nothing here reads a mailbox; see docs/ANTEX_APP.md).
export async function parseOrderText(raw: string) {
    raw = raw.slice(0, 20000); if (!raw.trim()) throw bad("Paste the order text first.");
    const lines = raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    const po = (/\b(?:P\.?O\.?|purchase order|order no\.?|order number)\s*(?:(?:no\.?|number)\s*)?[#:]?\s*([A-Z0-9][A-Z0-9\/\-]{2,24})/i.exec(raw) || [])[1] || "";
    let due = "";
    const d1 = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(raw), d2 = /\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](20\d{2})\b/.exec(raw);
    if (d1) due = d1[0]; else if (d2) due = d2[3] + "-" + d2[2].padStart(2, "0") + "-" + d2[1].padStart(2, "0");
    const customers = await query("SELECT name FROM ax_customers WHERE active");
    const lower = raw.toLowerCase();
    const cust = customers.filter((c: any) => c.name.length > 3 && lower.includes(c.name.toLowerCase())).sort((a: any, b: any) => b.name.length - a.name.length)[0];
    const out: any[] = [];
    for (const ln of lines.slice(0, 200)) {
      const tokens = ln.toUpperCase().split(/[\s,;|\t]+/).map((t) => t.replace(/^[("']+|[)"':]+$/g, "")).filter((t) => t.length >= 4);
      let prod: any = tokens.length ? (await query("SELECT code, name, dept, unit FROM ax_products WHERE live AND upper(code) = ANY($1::text[]) LIMIT 1", [tokens]))[0] : null;
      let confidence = prod ? "exact" : "none"; let candidates: any[] = [];
      if (!prod) {
        const words = ln.replace(/[^A-Za-z0-9. ]/g, " ").split(/\s+/).filter((w) => w.length >= 3 && !/^\d+$/.test(w)).slice(0, 5);
        if (words.length) {
          const conds = words.map((_, i) => "(code ILIKE $" + (i + 1) + " OR name ILIKE $" + (i + 1) + ")").join(" AND ");
          candidates = await query("SELECT code, name, dept, unit FROM ax_products WHERE live AND " + conds + " ORDER BY code LIMIT 4", words.map((w) => "%" + w + "%"));
          if (candidates.length === 1) { prod = candidates[0]; confidence = "guess"; }
        }
      }
      const rest = prod ? ln.replace(new RegExp(prod.code.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), " ") : ln;
      const qm = /(\d[\d ,]*(?:\.\d+)?)\s*(?:m\b|mtr|mtrs|meter|meters|metre|metres|rolls?|pcs|pieces|each|units?)?/gi; let best: number | null = null; let mm: RegExpExecArray | null;
      while ((mm = qm.exec(rest))) { const n = Number(mm[1].replace(/[ ,]/g, "")); if (n > 0 && (best === null || /m|roll|pcs|piece|each|unit/i.test(mm[0].replace(/[\d., ]/g, "")))) best = n; }
      if (prod || candidates.length) out.push({ raw: ln, productCode: prod ? prod.code : "", productName: prod ? prod.name : "", qty: best, confidence, candidates });
    }
  return { customer: cust ? cust.name : "", po, due, lines: out, note: "This is a draft. Check every line before saving." };
}

router.post("/parse", view, async (req, res) => {
  try { res.json(await parseOrderText(String((req.body && req.body.text) || ""))); } catch (e) { fail(res, e); }
});

async function makeQueueJob(q: Q, orderId: number, line: any, order: any, who: string) {
  const no = await nextDocNo("JC", q, 4);
  const seq = Number((await q("SELECT coalesce(max(seq),0)+1 AS s FROM ax_jobs WHERE dept = $1", [line.dept]))[0].s);
  const p = (await q("SELECT piece_weight_gpm FROM ax_products WHERE code = $1", [line.product_code]))[0];
  const j = await q("INSERT INTO ax_jobs (no, kind, order_id, line_id, product_code, product_name, customer, dept, metres, status, seq, due, piece_weight_gpm, created_by) VALUES ($1,'main',$2,$3,$4,$5,$6,$7,$8,'queued',$9,$10,$11,$12) RETURNING id",
    [no, orderId, line.id, line.product_code, line.product_name, order.customer, line.dept, line.qty, seq, line.due || order.due, line.piece_weight_gpm ?? (p ? p.piece_weight_gpm : null), who]);
  return { id: j[0].id, no };
}

router.post("/", edit, async (req, res) => {
  try {
    const b = req.body || {}; const who = actor(req);
    const stock = bool(b.stockOrder); const st = await settings();
    const customer = stock ? String(st.stockOrderCustomer || "STOCK") : text(b.customer, 120);
    if (!customer) throw bad("Choose a customer, or tick make to stock.");
    const inLines: any[] = Array.isArray(b.lines) ? b.lines : [];
    if (!inLines.length) throw bad("Add at least one line.");
    const due = dayStr(b.due);
    const codes = inLines.map((l) => text(l.productCode, 60)); const prods = await query("SELECT code, name, dept, unit FROM ax_products WHERE code = ANY($1::text[])", [codes]);
    const pm = new Map(prods.map((p: any) => [p.code, p]));
    for (const l of inLines) { const p = pm.get(text(l.productCode, 60)); if (!p) throw bad("Product " + text(l.productCode, 60) + " is not on the list."); if (!(num(l.qty)! > 0)) throw bad("Every line needs a quantity above zero (" + p.code + ")."); }
    const result = await withTx(async (q: Q) => {
      const cust = (await q("INSERT INTO ax_customers (name) VALUES ($1) ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id", [customer]))[0];
      const no = await nextDocNo("ORD", q, 5);
      const o = (await q("INSERT INTO ax_orders (no, customer_id, customer, po, due, source, stock_order, notes, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *", [no, cust.id, customer, text(b.po, 60), due, ["back_office", "department", "pasted"].includes(b.source) ? b.source : "back_office", stock, text(b.notes, 500), who]))[0];
      const jobs: string[] = [];
      let n = 1;
      for (const l of inLines) {
        const p = pm.get(text(l.productCode, 60)) as any;
        const ld = dayStr(l.due);
        const row = (await q("INSERT INTO ax_order_lines (order_id, line_no, product_code, product_name, dept, qty, unit, due, notes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *", [o.id, n++, p.code, p.name, p.dept, num(l.qty), p.unit, ld, text(l.notes, 300)]))[0];
        const j = await makeQueueJob(q, o.id, row, o, who); jobs.push(j.no);
      }
      await event("order", who, "Order " + no + " entered with " + inLines.length + " line" + (inLines.length === 1 ? "" : "s") + " for " + customer, { orderId: o.id }, q);
      return { id: o.id, no, jobs };
    });
    res.status(201).json(result);
  } catch (e) { fail(res, e); }
});

router.get("/:id", view, async (req, res) => {
  try {
    const st = await settings(); const pack = settingNum(st, "packLeadDays", 1), buf = settingNum(st, "bufferDays", 1);
    const o = (await query("SELECT * FROM ax_orders WHERE id = $1", [int(req.params.id)]))[0]; if (!o) throw missing("Order");
    const lines = (await loadLines([o.id])).map((l) => lineOut(l, pack, buf));
    const [jobs, units, rejects, events] = await Promise.all([
      query("SELECT id, no, kind, prep_type AS \"prepType\", line_id AS \"lineId\", dept, machine, status, metres, produced_m AS \"producedM\", planned_start AS \"plannedStart\", planned_end AS \"plannedEnd\", actual_start AS \"actualStart\", actual_end AS \"actualEnd\" FROM ax_jobs WHERE order_id = $1 AND status <> 'cancelled' ORDER BY kind, seq", [o.id]),
      query("SELECT id, label, kind, line_id AS \"lineId\", product_code AS \"productCode\", packaging, metres, gross_g AS \"grossG\", net_g AS \"netG\", status, location, packer, packed_at AS \"packedAt\", dispatch_id AS \"dispatchId\" FROM ax_units WHERE order_id = $1 AND status <> 'void' ORDER BY id", [o.id]),
      query("SELECT stage, reason, sum(kg)::float AS kg, sum(metres)::float AS metres FROM ax_rejects WHERE order_id = $1 GROUP BY stage, reason ORDER BY 3 DESC", [o.id]),
      query("SELECT at, kind, who, text FROM ax_events WHERE order_id = $1 ORDER BY at DESC LIMIT 100", [o.id]),
    ]);
    const live = lines.filter((l) => l.stage !== "cancelled");
    res.json({ id: o.id, no: o.no, customer: o.customer, po: o.po, due: o.due ? String(o.due).slice(0, 10) : null, source: o.source, stockOrder: o.stock_order, notes: o.notes, createdBy: o.created_by, createdAt: o.created_at, status: o.status,
      stage: orderStage(lines), risk: worstRisk(live), lines, jobs, units, rejects, events, daysToDue: o.due ? daysBetween(saToday(), String(o.due).slice(0, 10)) : null });
  } catch (e) { fail(res, e); }
});

router.put("/:id", edit, async (req, res) => {
  try {
    const b = req.body || {}; const who = actor(req);
    const o = (await query("SELECT * FROM ax_orders WHERE id = $1", [int(req.params.id)]))[0]; if (!o) throw missing("Order");
    const sets: string[] = []; const v: unknown[] = [o.id]; const said: string[] = [];
    const put = (col: string, val: unknown, say: string) => { v.push(val); sets.push(col + " = $" + v.length); said.push(say); };
    if ("po" in b && text(b.po, 60) !== o.po) put("po", text(b.po, 60), "PO changed to " + text(b.po, 60));
    if ("due" in b && dayStr(b.due) !== (o.due ? String(o.due).slice(0, 10) : null)) { put("due", dayStr(b.due), "Due date changed to " + (dayStr(b.due) || "none")); }
    if ("notes" in b) put("notes", text(b.notes, 500), "Notes changed");
    if (b.cancel === true) {
      const packed = Number((await query("SELECT count(*)::int AS n FROM ax_units WHERE order_id = $1 AND status <> 'void'", [o.id]))[0].n);
      if (packed) throw bad("This order already has packed stock. Void or move the units first.");
      put("status", "cancelled", "Order cancelled");
      await query("UPDATE ax_jobs SET status = 'cancelled', updated_at = now() WHERE order_id = $1 AND status NOT IN ('running','done')", [o.id]);
      await query("UPDATE ax_order_lines SET cancelled = TRUE WHERE order_id = $1", [o.id]);
    }
    if (!sets.length) throw bad("Nothing to change.");
    await query("UPDATE ax_orders SET " + sets.join(", ") + ", updated_at = now() WHERE id = $1", v);
    if ("due" in b) await query("UPDATE ax_jobs SET due = $2, updated_at = now() WHERE order_id = $1 AND status NOT IN ('done','cancelled') AND line_id IN (SELECT id FROM ax_order_lines WHERE order_id = $1 AND due IS NULL)", [o.id, dayStr(b.due)]);
    await event("order", who, said.join(". "), { orderId: o.id });
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

router.post("/:id/lines", edit, async (req, res) => {
  try {
    const b = req.body || {}; const who = actor(req);
    const o = (await query("SELECT * FROM ax_orders WHERE id = $1", [int(req.params.id)]))[0]; if (!o) throw missing("Order");
    const p = (await query("SELECT code, name, dept, unit FROM ax_products WHERE code = $1", [text(b.productCode, 60)]))[0]; if (!p) throw bad("That product is not on the list.");
    if (!(num(b.qty)! > 0)) throw bad("A quantity above zero is required.");
    const r = await withTx(async (q: Q) => {
      const n = Number((await q("SELECT coalesce(max(line_no),0)+1 AS n FROM ax_order_lines WHERE order_id = $1", [o.id]))[0].n);
      const row = (await q("INSERT INTO ax_order_lines (order_id, line_no, product_code, product_name, dept, qty, unit, due, notes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *", [o.id, n, p.code, p.name, p.dept, num(b.qty), p.unit, dayStr(b.due), text(b.notes, 300)]))[0];
      const j = await makeQueueJob(q, o.id, row, { ...o, due: o.due }, who);
      await event("order", who, "Line " + n + " added: " + p.code + ", " + num(b.qty) + " " + p.unit, { orderId: o.id, jobId: j.id }, q);
      return { id: row.id, job: j.no };
    });
    res.status(201).json(r);
  } catch (e) { fail(res, e); }
});

// Changing a line. The quantity change is the one back office makes most (the customer changes the order): a job that has not started follows it at once,
// a job that has started keeps its metres and the change is written in the history so the floor and the office see the same story.
router.put("/lines/:id", edit, async (req, res) => {
  try {
    const b = req.body || {}; const who = actor(req);
    const l = (await query("SELECT l.*, o.no AS order_no FROM ax_order_lines l JOIN ax_orders o ON o.id = l.order_id WHERE l.id = $1", [int(req.params.id)]))[0]; if (!l) throw missing("Line");
    await assertDept(req, l.dept);
    const sets: string[] = []; const v: unknown[] = [l.id]; const said: string[] = [];
    const put = (col: string, val: unknown) => { v.push(val); sets.push(col + " = $" + v.length); };
    let newQty: number | null = null;
    if ("qty" in b) { newQty = num(b.qty); if (newQty === null || newQty <= 0) throw bad("A quantity above zero is required."); if (newQty !== Number(l.qty)) { put("qty", newQty); said.push("Quantity changed from " + Number(l.qty) + " to " + newQty); } }
    if ("due" in b) { put("due", dayStr(b.due)); said.push("Due date " + (dayStr(b.due) || "cleared")); }
    if ("notes" in b) put("notes", text(b.notes, 300));
    if ("packaging" in b) put("packaging", text(b.packaging, 30));
    if ("pieceWeightGpm" in b) { put("piece_weight_gpm", num(b.pieceWeightGpm)); said.push("Piece weight set to " + num(b.pieceWeightGpm) + " g per metre"); }
    if (b.cancelled === true) {
      const packed = Number((await query("SELECT count(*)::int AS n FROM ax_units WHERE line_id = $1 AND status <> 'void'", [l.id]))[0].n);
      if (packed) throw bad("This line already has packed stock.");
      put("cancelled", true); said.push("Line cancelled");
      await query("UPDATE ax_jobs SET status = 'cancelled', updated_at = now() WHERE line_id = $1 AND status NOT IN ('running','done')", [l.id]);
    }
    if (!sets.length) throw bad("Nothing to change.");
    await query("UPDATE ax_order_lines SET " + sets.join(", ") + " WHERE id = $1", v);
    if (newQty !== null && newQty !== Number(l.qty)) {
      const moved = await query("UPDATE ax_jobs SET metres = $2, updated_at = now() WHERE line_id = $1 AND kind = 'main' AND status IN ('queued','planned','ready','draft') RETURNING id", [l.id, newQty]);
      const started = Number((await query("SELECT count(*)::int AS n FROM ax_jobs WHERE line_id = $1 AND kind = 'main' AND status IN ('running','stopped','done')", [l.id]))[0].n);
      if (started) said.push("A job on this line has already started, so its metres were not changed: the department decides");
      else if (moved.length) said.push("Not started yet, so the job followed");
    }
    if ("due" in b) await query("UPDATE ax_jobs SET due = $2, updated_at = now() WHERE line_id = $1 AND status NOT IN ('done','cancelled')", [l.id, dayStr(b.due)]);
    await event("order", who, "Line " + l.line_no + " (" + l.product_code + "): " + said.join(". "), { orderId: l.order_id });
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

export default router;
