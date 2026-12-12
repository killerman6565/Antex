import { Router, type IRouter } from "express";
import { getPool, withTx } from "../lib/pg";
import type { Pool } from "pg";
import { requireAdmin } from "../lib/authorization";
import { costingGarments } from "../ref/readthrough";
import { getRef } from "../ref/store";
import { effectiveCostLines, factoryRate, clearRateCache, mergeLines, GROUPS } from "./rate";

const router: IRouter = Router();
const pool = getPool();

let ready: Promise<void> | null = null;
function init(): Promise<void> {
  if (!ready) {
    ready = pool
      .query("CREATE TABLE IF NOT EXISTS costing_proposals (id TEXT PRIMARY KEY, data JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now())")
      .then(() => pool.query("CREATE TABLE IF NOT EXISTS costing_settings (key TEXT PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())"))
      .then(() => undefined);
    ready.catch(() => {
      ready = null;
    });
  }
  return ready;
}

router.use(async (_req, res, next) => {
  if (!process.env.DATABASE_URL) {
    res.status(503).json({ message: "DATABASE_URL is not set" });
    return;
  }
  try {
    await init();
    next();
  } catch (e: any) {
    res.status(503).json({ message: "Costing database unavailable: " + e.message });
  }
});

// The garment types (name, SMV and price) are read from Settings. Costing keeps only its own factory settings.
// Working time, headcount and efficiency are not typed here: they come from where they live. Hours and days from the shift timetable, operators from the operators list, efficiency from the
// lines' planning efficiency. Each can be typed instead ("manualKeys"), and then the typed number is used.
const DERIVABLE = ["operators", "hoursPerWeek", "hoursPerDay", "daysPerMonth", "weekdaysInYear", "publicHolidays", "efficiency"] as const;
async function derivedCapacity(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  try {
    const { getConfig } = await import("../robot/index");
    const { addDays, workingDaysBetween, workingMinutesBetween, isDayString } = await import("@workspace/production-calc");
    const cfg = await getConfig();
    const from = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10), to = addDays(from, 364);
    const days = workingDaysBetween(cfg.shift, from, to), mins = workingMinutesBetween(cfg.shift, from, to);
    if (days > 0) {
      out.hoursPerDay = String(Math.round((mins / 60 / days) * 10) / 10);
      out.hoursPerWeek = String(Math.round((mins / 60 / (365 / 7)) * 10) / 10);
      out.daysPerMonth = String(Math.round((days / 12) * 10) / 10);
    }
    let weekdays = 0; for (let d = from, i = 0; i < 365; d = addDays(d, 1), i++) { const w = new Date(d + "T00:00:00Z").getUTCDay(); if (w >= 1 && w <= 5) weekdays++; }
    out.weekdaysInYear = String(weekdays);
    out.publicHolidays = String((cfg.shift.holidays || []).filter((h: string) => isDayString(h) && h >= from && h <= to && [1, 2, 3, 4, 5].includes(new Date(h + "T00:00:00Z").getUTCDay())).length);
    const ops = await getRef<any[]>(pool, "operators", []);
    const active = ops.filter((o) => o && o.active !== false).length;
    if (active > 0) out.operators = String(active);
    const lines = (await getRef<any[]>(pool, "lines", [])).filter((l) => l && l.active !== false && l.robotLineId && Number(l.efficiency) > 0);
    if (lines.length) { const w = lines.reduce((a, l) => a + (Number(l.operators) || 1), 0); out.efficiency = String(Math.round((lines.reduce((a, l) => a + Number(l.efficiency) * (Number(l.operators) || 1), 0) / w) * 10) / 10); }
  } catch (e: any) { console.error("[costing] could not derive the capacity", e.message); }
  return out;
}
// The settings every calculation uses: what is stored, with the capacity figures that are worked out from the lines, the shift calendar and the operator list laid over it unless someone typed their own (manualKeys).
// The Costing page (GET /settings below), the minute rate in the loss tree and after-costing must all read the same thing, so they all come here.
export async function effectiveFactory(stored: any): Promise<any> {
  const s = stored || {}; const manual: string[] = Array.isArray(s.manualKeys) ? s.manualKeys : [];
  const d = await derivedCapacity();
  // The cost lines carry what each really contributes: the bills' average where a line follows the bills, nothing where a line is left out of the rate.
  const costLines = await effectiveCostLines(s.costLines).catch(() => s.costLines || []);
  return { ...s, costLines, ...Object.fromEntries(DERIVABLE.filter((k) => d[k] !== undefined && !manual.includes(k)).map((k) => [k, d[k]])) };
}
router.get("/settings", async (_req, res) => {
  const r = await pool.query("SELECT data FROM costing_settings WHERE key = 'factory'");
  const stored = r.rows[0] ? r.rows[0].data : {};
  const manualKeys: string[] = Array.isArray(stored.manualKeys) ? stored.manualKeys : [];
  const derived = await derivedCapacity();
  const derivedKeys = DERIVABLE.filter((k) => derived[k] !== undefined);
  const data: any = { ...stored, ...Object.fromEntries(derivedKeys.filter((k) => !manualKeys.includes(k)).map((k) => [k, derived[k]])), derivedKeys, derivedValues: Object.fromEntries(derivedKeys.map((k) => [k, derived[k]])), manualKeys };
  // ?effective=1 is for the screens that value a minute (the calculator): the lines carry the bills' amounts and leave out what is left out of the rate. The settings page itself never asks for it, so it never saves them back.
  if (_req.query.effective === "1") data.costLines = await effectiveCostLines(stored.costLines); // otherwise exactly what is stored (an empty list means nobody has entered any yet)
  let garments = Array.isArray(data.garments) ? data.garments : [];
  try {
    const central = await costingGarments();
    if (central.length) garments = central;
  } catch (e: any) {
    console.error("[costing] could not read the garment types from Settings", e.message);
  }
  res.json({ ...data, garments });
});

// ---- the factory minute rate: one answer for every screen that values a minute ----
router.get("/rate", async (_req, res) => { try { res.json(await factoryRate()); } catch (e: any) { res.status(500).json({ message: e.message }); } });
async function storedFactory(): Promise<any> { const r = await pool.query("SELECT data FROM costing_settings WHERE key = 'factory'"); return r.rows[0] ? r.rows[0].data : {}; }
async function saveFactory(d: any) { await pool.query("INSERT INTO costing_settings (key, data, updated_at) VALUES ('factory', $1, now()) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()", [JSON.stringify(d)]); clearRateCache(); }
// Read the stored factory settings, change them and write them back while holding one lock, so two people saving at the same moment cannot overwrite each other.
// The lock is an advisory one (the row may not exist yet) and the settings page and the cost lines share it.
const FACTORY_LOCK = 718301;
async function changeFactory(change: (f: any) => any): Promise<any> {
  const out = await withTx(async (q) => {
    await q("SELECT pg_advisory_xact_lock($1)", [FACTORY_LOCK]);
    const rows = await q("SELECT data FROM costing_settings WHERE key = 'factory'");
    const f = rows[0] ? rows[0].data : {};
    const next = change(f);
    await q("INSERT INTO costing_settings (key, data, updated_at) VALUES ('factory', $1, now()) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()", [JSON.stringify(next)]);
    return next;
  });
  clearRateCache();
  return out;
}
class BadInput extends Error {}
class NotFound extends Error {}
class Conflict extends Error {}
router.put("/rate/lines/:id", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {};
    await changeFactory((f) => {
      const lines = mergeLines(f.costLines); const l = lines.find((x) => x.id === req.params.id);
      if (!l) throw new NotFound("No such cost category");
      if (b.source !== undefined) l.source = b.source === "bills" ? "bills" : "typed";
      if (b.include !== undefined) l.include = b.include === false ? false : true;
      if (b.amount !== undefined) { const a = String(b.amount).trim(); if (a !== "" && !isFinite(parseFloat(a))) throw new BadInput("The amount must be a number."); l.amount = a; }
      if (b.period !== undefined) l.period = b.period === "annual" ? "annual" : "monthly";
      if (b.name !== undefined && l.custom) l.name = String(b.name).slice(0, 80);
      return { ...f, costLines: lines };
    });
    res.json(await factoryRate());
  } catch (e: any) {
    if (e instanceof NotFound) { res.status(404).json({ message: e.message }); return; }
    if (e instanceof BadInput) { res.status(400).json({ message: e.message }); return; }
    res.status(500).json({ message: e.message });
  }
});
// A new cost category: it appears in the Bills in allocation list at once and is in the rate (typed or from bills, as chosen).
router.post("/rate/lines", requireAdmin, async (req, res) => {
  try {
    const b = req.body || {}; const name = String(b.name || "").trim().slice(0, 80); const group = GROUPS.includes(b.group) ? b.group : "Overheads";
    if (!name) { res.status(400).json({ message: "Name the cost category." }); return; }
    await changeFactory((f) => {
      const lines = mergeLines(f.costLines);
      if (lines.some((x) => x.name.trim().toLowerCase() === name.toLowerCase())) throw new Conflict("There is already a category called " + name + ".");
      lines.push({ id: "c" + Date.now().toString(36), name, group, amount: "", period: "monthly", source: b.source === "typed" ? "typed" : "bills", include: b.include === false ? false : true, custom: true });
      return { ...f, costLines: lines };
    });
    res.status(201).json(await factoryRate());
  } catch (e: any) {
    if (e instanceof Conflict) { res.status(409).json({ message: e.message }); return; }
    res.status(500).json({ message: e.message });
  }
});
router.put("/rate/policy", requireAdmin, async (req, res) => {
  const m = Number(req.body && req.body.months); if (!(m >= 1 && m <= 12)) { res.status(400).json({ message: "Months must be 1 to 12." }); return; }
  await pool.query("INSERT INTO costing_settings (key, data, updated_at) VALUES ('rate_policy', $1, now()) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()", [JSON.stringify({ months: Math.round(m) })]); clearRateCache(); res.json(await factoryRate());
});

router.put("/settings", requireAdmin, async (req, res) => {
  // Garment types are edited only in Settings, so whatever list comes back with the page is ignored.
  const { garments: _ignored, derivedKeys: _dk, derivedValues: _dv, ...rest } = (req.body || {}) as Record<string, unknown>;
  // Written under the same lock as the cost lines, so a save from this page and a change to a cost category are applied one after the other.
  await changeFactory(() => rest);
  res.json({ ok: true });
});

router.get("/proposals", async (_req, res) => {
  const r = await pool.query("SELECT data FROM costing_proposals ORDER BY updated_at DESC");
  res.json(r.rows.map((x: any) => x.data));
});

router.get("/proposals/:id", async (req, res) => {
  const r = await pool.query("SELECT data FROM costing_proposals WHERE id = $1", [req.params.id]);
  if (!r.rows[0]) {
    res.status(404).json({ message: "Not found" });
    return;
  }
  res.json(r.rows[0].data);
});

router.put("/proposals/:id", async (req, res) => {
  // An editor opened before the proposal was pushed must not wipe the link to the order, so the push fields always come from the stored copy.
  const data = await withTx(async (q) => {
    await q("SELECT pg_advisory_xact_lock(718302, hashtext($1))", [req.params.id]);
    const cur = (await q("SELECT data FROM costing_proposals WHERE id = $1", [req.params.id]))[0]?.data;
    const d: any = { ...(req.body || {}), id: req.params.id, updatedAt: new Date().toISOString() };
    if (cur && cur.pushedOrderId) { d.pushedOrderId = cur.pushedOrderId; d.pushedAt = cur.pushedAt; d.status = cur.status; }
    await q("INSERT INTO costing_proposals (id, data) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()", [req.params.id, JSON.stringify(d)]);
    return d;
  });
  res.json(data);
});

router.delete("/proposals/:id", requireAdmin, async (req, res) => {
  await pool.query("DELETE FROM costing_proposals WHERE id = $1", [req.params.id]);
  res.json({ ok: true });
});


// proposal -> job: the link, the SMV and bill of materials of the style (when it has none), and the price per unit on the unit rows of the job. All in one transaction, so a half-made bill of materials is never left behind.
async function carryProposalToJob(orderId: number, p: any, proposalId: string) {
  const nf = (v: unknown) => { const x = parseFloat(String(v ?? "")); return isFinite(x) ? x : 0; };
  await withTx(async (q) => {
    await q("UPDATE orders SET proposal_id = $2 WHERE id = $1", [orderId, proposalId]);
    const o = (await q("SELECT style_id FROM orders WHERE id = $1", [orderId]))[0];
    const styleId = o && o.style_id;
    const smv = (p.cmtRows || []).reduce((a: number, r: any) => a + nf(r.smv), 0);
    if (styleId) {
      if (smv > 0) await q("UPDATE styles SET smv = $2, smv_source = 'costing proposal' WHERE id = $1 AND smv IS NULL", [styleId, smv]);
      await q("SELECT pg_advisory_xact_lock(718303, $1)", [Number(styleId) || 0]);
      const has = (await q("SELECT 1 FROM style_boms WHERE style_id = $1 LIMIT 1", [styleId])).length;
      if (!has) {
        const bom = (await q("INSERT INTO style_boms (style_id, colourway_id, version, status) VALUES ($1, '', 1, 'draft') RETURNING id", [styleId]))[0];
        let pos = 0;
        const add = (kind: string, description: string, consumption: number, unitCost: number, wastage: number, uom: string) => q("INSERT INTO style_bom_lines (bom_id, position, kind, description, consumption, wastage_pct, uom, unit_cost) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [bom.id, pos++, kind, description, consumption, wastage, uom, unitCost]);
        for (const r of p.fabricRows || []) await add("fabric", r.desc || "Fabric", nf(r.rating), nf(r.costPerM), nf(p.shrinkage), "m");
        for (const r of p.trimRows || []) await add("trim", r.item || "Trim", r.qty === "" ? 1 : nf(r.qty), nf(r.cost), 0, "each");
        for (const r of p.packRows || []) await add("packaging", r.item || "Packaging", r.qty === "" ? 1 : nf(r.qty), nf(r.cost), 0, "each");
      }
    }
    if (nf(p.finalCost) > 0) await q("UPDATE order_units SET selling_price = $2 WHERE order_id = $1 AND selling_price IS NULL", [orderId, nf(p.finalCost)]);
  });
}

// Approve a proposal and create the matching order in Order Management.
router.post("/proposals/:id/push", async (req, res) => {
  // One push per proposal at a time: a session advisory lock on a pooled connection, held until the push is finished. A second tap gets a 409 straight away.
  const client = await pool.connect();
  let locked = false; let destroy = false;
  try {
    const got = await client.query("SELECT pg_try_advisory_lock(718304, hashtext($1)) AS ok", [req.params.id]);
    if (!got.rows[0].ok) { res.status(409).json({ message: "A push of this proposal is already in progress" }); return; }
    locked = true;
    const r = await client.query("SELECT data FROM costing_proposals WHERE id = $1", [req.params.id]);
    const p: any = r.rows[0] && r.rows[0].data;
    if (!p) { res.status(404).json({ message: "Not found" }); return; }
    if (p.pushedOrderId) { res.status(409).json({ message: "Already pushed to Order Management" }); return; }
    const { ensureSchema } = await import("../om/schemaInit");
    const { storage } = await import("../om/storage");
    await ensureSchema();
    const note = "From costing proposal. Awaiting PO. Price per unit R " + Number(p.finalCost || 0).toFixed(2);
    const order: any = await (storage as any).createOrder({
      client: p.customer || "",
      deliveryDate: p.dueDate || "",
      orderNo: "Awaiting PO",
      styleName: p.style || "",
      description: p.garmentType || "",
      colour: p.colour || "",
      orderedQuantity: Math.round(Number(p.units) || 0),
      materialDeliveryDate: "",
      cutQuantity: 0,
      dispatchedQuantity: 0,
      variances: 0,
      garmentType: p.garmentType || "Other",
      orderType: "CMT",
      status: "Prepping",
      comments: note,
      noDeliveryDate: !p.dueDate,
      productionLines: [],
    });
    // The job keeps the proposal it was priced from, and its style gets the proposal bill of materials and price, so after-costing can compare the two.
    if (order && order.id) { try { await carryProposalToJob(Number(order.id), p, req.params.id); } catch (err) { console.error("[costing] could not carry the proposal onto the job", err); } }
    // The link is written from the stored copy under the lock, so edits saved in between are kept.
    const cur = (await client.query("SELECT data FROM costing_proposals WHERE id = $1", [req.params.id])).rows[0]?.data || p;
    const next = { ...cur, status: "Approved", pushedOrderId: order && order.id, pushedAt: new Date().toISOString() };
    await client.query("UPDATE costing_proposals SET data = $2, updated_at = now() WHERE id = $1", [req.params.id, JSON.stringify(next)]);
    res.json(next);
  } finally {
    if (locked) { try { await client.query("SELECT pg_advisory_unlock(718304, hashtext($1))", [req.params.id]); } catch { destroy = true; } }
    client.release(destroy);
  }
});

router.use((err: any, _req: any, res: any, _next: any) => {
  console.error("[costing]", err);
  res.status(500).json({ message: err && err.message ? err.message : "Server error" });
});

export default router;
