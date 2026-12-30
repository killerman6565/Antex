import { buildFactory, sampleDueDates } from "./sampleFactory";
import { Router, type IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { loadQualitySample, clearQualitySample } from "./qualityData";
import { requirePerm } from "./perm";
import { fail, bad, setSetting, settings, clearSettingsCache, type Q } from "./util";
import { loadCtx, recalcDept } from "./engine";
import { loadExtra, clearExtra } from "./sampleExtra";
import { refreshClosed } from "./close";
import { refreshSpeeds } from "./speeds";

// Sample data: made-up customers, orders, runs, stops, rejects, packed stock, raw material and a delivery note, so every screen has something to show before Antex's own orders go in.
// Everything made here is marked "sample" and "Clear sample data" removes it, and puts back any product weights and speeds it filled in. Mounted at /api/ax/admin/sample.
const router: IRouter = Router();
const admin = requirePerm("ax.admin");

const rng = (seed: number) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

router.get("/status", admin, async (_req, res) => { try { const s = await settings(); res.json({ loaded: !!s.sampleLoaded, at: s.sampleLoaded || null, orders: Number((await query("SELECT count(*)::int AS n FROM ax_orders WHERE created_by = 'sample'"))[0].n) }); } catch (e) { fail(res, e); } });

/** Loads the labelled sample data. The Load button and, in a demo, the first start-up both use this. */
export async function loadSample(): Promise<Record<string, number>> {
  if ((await settings()).sampleLoaded) throw bad("Sample data is already loaded. Clear it first.");
  const { seedMasters, mastersLoaded } = await import("./seed"); // the masters are large, so only loaded when they are wanted
  if (!(await mastersLoaded())) await seedMasters();
  const R = rng(20261212); const ctx = await loadCtx(); const out: Record<string, number> = {};
  await withTx(async (q: Q) => {
    Object.assign(out, (await buildFactory(q, R, ctx)).out);
    await refreshClosed(q, (await q("SELECT id FROM ax_orders WHERE created_by = 'sample'")).map((x: any) => x.id));
    Object.assign(out, await loadQualitySample(q));
    Object.assign(out, await loadExtra(q, R));
    await setSetting("sampleLoaded", new Date().toISOString());
  });
  await refreshSpeeds();
  const depts = ["weaving", "knitting", "braiding", "school", "decor"];
  for (const d of depts) await recalcDept(d);
  // the due dates follow the plan, so the sample has one late order with a reason and the rest on track
  const due = (await settings()).sampleDue as { down: number | null; risk: number[] } | undefined;
  await withTx((q: Q) => sampleDueDates(q, R, due?.down ?? null, due?.risk ?? []));
  return out;
}

router.post("/load", admin, async (_req, res) => {
  try { const out = await loadSample(); res.status(201).json({ ok: true, ...out, note: "Sample data loaded. Every sample row is marked, and Clear sample data removes it." }); } catch (e) { fail(res, e); }
});

router.post("/clear", admin, async (_req, res) => {
  try {
    const s = await settings(); if (!s.sampleLoaded) throw bad("There is no sample data loaded.");
    await withTx(async (q: Q) => {
      await clearQualitySample(q);
      await clearExtra(q);
      // what the sample factory made that is not tied to a sample job
      const f = (s.sampleFactory || {}) as { breakdowns?: number[]; waste?: number[]; down?: string };
      await q("DELETE FROM ax_breakdown_parts WHERE breakdown_id = ANY($1::int[])", [f.breakdowns || []]);
      await q("DELETE FROM ax_breakdowns WHERE id = ANY($1::int[])", [f.breakdowns || []]);
      await q("DELETE FROM ax_waste WHERE id = ANY($1::int[])", [f.waste || []]);
      if (f.down) await q("UPDATE ax_machines SET status = 'ok' WHERE code = $1 AND NOT EXISTS (SELECT 1 FROM ax_breakdowns WHERE machine = $1 AND ended_at IS NULL)", [f.down]);
      await q("DELETE FROM ax_stock_moves WHERE who = 'sample' OR dispatch_id IN (SELECT id FROM ax_dispatches WHERE created_by = 'sample')");
      const ids = (await q("SELECT id FROM ax_orders WHERE created_by = 'sample'")).map((r: any) => r.id);
      const jobs = (await q("SELECT id FROM ax_jobs WHERE order_id = ANY($1::int[]) OR (order_id IS NULL AND created_by = 'sample')", [ids])).map((r: any) => r.id);
      await q("DELETE FROM ax_changeovers WHERE to_job = ANY($1::int[]) OR from_job = ANY($1::int[]) OR source = 'sample'", [jobs]);
      for (const t of ["ax_runs", "ax_stops", "ax_output", "ax_checklist_entries"]) await q("DELETE FROM " + t + " WHERE job_id = ANY($1::int[])", [jobs]);
      await q("DELETE FROM ax_rejects WHERE order_id = ANY($1::int[]) OR job_id = ANY($2::int[])", [ids, jobs]);
      await q("DELETE FROM ax_mat_txns WHERE job_id = ANY($1::int[]) OR by = 'sample' OR note = 'sample'", [jobs]);
      // notes that carried only sample goods go too, with what they moved in and out of the other stock places
      const notes = (await q("SELECT dispatch_id AS id FROM ax_dispatch_lines GROUP BY dispatch_id HAVING bool_and(coalesce(order_id = ANY($1::int[]), FALSE))", [ids])).map((r: any) => r.id);
      await q("DELETE FROM ax_stock_moves WHERE dispatch_id = ANY($1::int[])", [notes]);
      await q("DELETE FROM ax_dispatches WHERE id = ANY($1::int[])", [notes]);
      await q("DELETE FROM ax_units WHERE order_id = ANY($1::int[])", [ids]);
      await q("DELETE FROM ax_dispatches WHERE created_by = 'sample'");
      await q("DELETE FROM ax_events WHERE order_id = ANY($1::int[]) OR who = 'sample'", [ids]);
      await q("DELETE FROM ax_jobs WHERE id = ANY($1::int[])", [jobs]);
      await q("DELETE FROM ax_order_lines WHERE order_id = ANY($1::int[])", [ids]);
      await q("DELETE FROM ax_orders WHERE id = ANY($1::int[])", [ids]);
      await q("DELETE FROM ax_mat_lots WHERE received_by = 'sample'");
      await q("DELETE FROM ax_customers WHERE name LIKE 'Sample customer %'");
      for (const k of (s.sampleBom as string[]) || []) { const [p, m] = k.split("|"); await q("DELETE FROM ax_bom WHERE product_code = $1 AND material_code = $2", [p, m]); }
      await q("DELETE FROM ax_customers WHERE name = $1 AND NOT EXISTS (SELECT 1 FROM ax_orders WHERE customer = $1)", [String((await settings()).stockOrderCustomer || "STOCK")]);
      // put back exactly what each product and material had before (a sample loaded by an older version only remembered the codes)
      for (const b of (s.sampleProducts as (string | Record<string, any>)[]) || []) {
        if (typeof b === "string") { await q("UPDATE ax_products SET piece_weight_gpm = NULL, run_rate_mpm = NULL, rate_source = '', price_per_m = NULL, make_to_stock = FALSE, min_stock_m = NULL, max_stock_m = NULL WHERE code = $1", [b]); continue; }
        await q("UPDATE ax_products SET piece_weight_gpm = $2, run_rate_mpm = $3, rate_source = $4, price_per_m = $5, make_to_stock = $6, min_stock_m = $7, max_stock_m = $8 WHERE code = $1", [b.code, b.gpm, b.rate, b.source ?? "", b.price, b.mts, b.min, b.max]);
      }
      for (const m of (s.sampleMin as { code: string; max: number | null }[]) || []) await q("UPDATE ax_materials SET min_qty = NULL, max_qty = $2 WHERE code = $1", [m.code, m.max]);
      await q("DELETE FROM ax_settings WHERE key IN ('sampleLoaded','sampleProducts','sampleBom','sampleMin','sampleDue','sampleFactory')");
    });
    clearSettingsCache();
    await refreshSpeeds();
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

export default router;
