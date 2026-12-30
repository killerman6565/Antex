import { writeDispatchLines } from "./sent";
import { sampleChangeovers } from "./changeovers";
import { Router, type IRouter } from "express";
import { query, withTx } from "../lib/pg";
import { loadQualitySample, clearQualitySample } from "./qualityData";
import { requirePerm } from "./perm";
import { nextDocNo } from "../lib/docNumbers";
import { addDays, saToday } from "@workspace/production-calc/antex";
import { fail, bad, setSetting, settings, clearSettingsCache, type Q } from "./util";
import { loadCtx, recalcDept, mainStep } from "./engine";
import { loadExtra, clearExtra } from "./sampleExtra";
import { refreshClosed } from "./close";
import { refreshSpeeds } from "./speeds";

// Sample data: made-up customers, orders, runs, stops, rejects, packed stock, raw material and a delivery note, so every screen has something to show before Antex's own orders go in.
// Everything made here is marked "sample" and "Clear sample data" removes it, and puts back any product weights and speeds it filled in. Mounted at /api/ax/admin/sample.
const router: IRouter = Router();
const admin = requirePerm("ax.admin");

const rng = (seed: number) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const CUSTOMERS = ["Sample customer A", "Sample customer B", "Sample customer C", "Sample customer D", "Sample customer E", "Sample customer F"];
const STOPS = ["Waiting for material", "Yarn break", "Beam change", "Mechanical breakdown", "Changeover", "No operator", "Quality check"];
const REJ = ["Wrong width", "Broken ends", "Stains", "Uneven edge", "Joins", "Weight out"];

router.get("/status", admin, async (_req, res) => { try { const s = await settings(); res.json({ loaded: !!s.sampleLoaded, at: s.sampleLoaded || null, orders: Number((await query("SELECT count(*)::int AS n FROM ax_orders WHERE created_by = 'sample'"))[0].n) }); } catch (e) { fail(res, e); } });

/** Loads the labelled sample data. The Load button and, in a demo, the first start-up both use this. */
export async function loadSample(): Promise<Record<string, number>> {
  {
    if ((await settings()).sampleLoaded) throw bad("Sample data is already loaded. Clear it first.");
    const { seedMasters, mastersLoaded } = await import("./seed"); // the masters are large, so only loaded when they are wanted
    if (!(await mastersLoaded())) await seedMasters();
    const R = rng(20261212); const pick = <T,>(a: T[]): T => a[Math.floor(R() * a.length)]; const between = (a: number, b: number) => a + R() * (b - a);
    const ctx = await loadCtx(); const today = saToday(); const out: Record<string, number> = {};
    const nowMs = Date.now();
    const at = (daysBack: number, hourSA: number) => new Date(new Date(addDays(today, -daysBack) + "T00:00:00+02:00").getTime() + hourSA * 3600e3);
    const workday = (back: number) => { let d = back; for (;;) { const dow = new Date(addDays(today, -d) + "T12:00:00Z").getUTCDay(); if (dow !== 0 && dow !== 6) return d; d++; } };

    await withTx(async (q: Q) => {
      for (const c of CUSTOMERS) await q("INSERT INTO ax_customers (name) VALUES ($1) ON CONFLICT DO NOTHING", [c]);
      // products: a spread across the departments; fill in a weight and a speed where there is none (remembered so Clear can undo it)
      const prods: any[] = [];
      for (const [dept, n] of [["weaving", 5], ["knitting", 5], ["braiding", 5], ["school", 2], ["decor", 2]] as [string, number][]) prods.push(...await q("SELECT * FROM ax_products WHERE dept = $1 AND live ORDER BY md5(code || 'ax') LIMIT $2", [dept, n]));
      const touched: string[] = [];
      for (const p of prods) {
        const w = Number(p.width_mm) || 20; const gpm = p.piece_weight_gpm ? Number(p.piece_weight_gpm) : Math.round((0.6 + w * 0.09) * 100) / 100; const rate = p.run_rate_mpm ? Number(p.run_rate_mpm) : Math.round(between(1.5, 7) * 100) / 100;
        if (!p.piece_weight_gpm || !p.run_rate_mpm) { await q("UPDATE ax_products SET piece_weight_gpm = $2, run_rate_mpm = $3, rate_source = CASE WHEN run_rate_mpm IS NULL THEN 'default' ELSE rate_source END, price_per_m = coalesce(price_per_m, $4) WHERE code = $1", [p.code, gpm, rate, Math.round((0.4 + w * 0.12) * 100) / 100]); touched.push(p.code); }
        p.gpm = gpm; p.rate = rate;
      }
      await setSetting("sampleProducts", touched);
      // raw material with a bill of materials for the sample products
      const mats = await q("SELECT code, kind FROM ax_materials WHERE kind IN ('yarn','spandex','rubber') AND active ORDER BY md5(code || 'rm') LIMIT 14");
      for (const m of mats) {
        const lots = 1 + Math.floor(R() * 3);
        for (let i = 0; i < lots; i++) { const label = await nextDocNo("RM", q, 6); const kg = Math.round(between(150, 1400)); const l = (await q("INSERT INTO ax_mat_lots (material_code, lot, label, qty_in, qty, location, supplier, received_at, received_by) VALUES ($1,$2,$3,$4,$4,'Raw store','Sample supplier',$5,'sample') RETURNING id", [m.code, "L" + Math.floor(R() * 9000 + 1000), label, kg, at(Math.floor(between(2, 40)), 10)]))[0]; await q("INSERT INTO ax_mat_txns (material_code, lot_id, kind, qty, by, at, note) VALUES ($1,$2,'receive',$3,'sample',$4,'sample')", [m.code, l.id, kg, at(5, 10)]); }
        if (R() < 0.5) await q("UPDATE ax_materials SET min_qty = $2, max_qty = $3 WHERE code = $1 AND min_qty IS NULL", [m.code, 300, 1500]);
      }
      const bomMade: string[] = [];
      for (const p of prods) { const k = 1 + Math.floor(R() * 2); const use = [...mats].sort(() => R() - 0.5).slice(0, k); for (const m of use) { const ex = await q("SELECT 1 FROM ax_bom WHERE product_code = $1 AND material_code = $2", [p.code, m.code]); if (ex.length) continue; await q("INSERT INTO ax_bom (product_code, material_code, kg_per_100m) VALUES ($1,$2,$3)", [p.code, m.code, Math.round((p.gpm / 10 / k) * 1000) / 1000]); bomMade.push(p.code + "|" + m.code); } }
      await setSetting("sampleBom", bomMade);

      const machineFor = (p: any, heads = 1) => { const step = mainStep(ctx, p.route); const list = [...ctx.machines.values()].filter((m: any) => m.dept === p.dept && m.kind === "production" && (!step || !step.group || m.grp === step.group) && Number(m.heads) >= heads); return list.length ? pick(list) : null; };
      const used = new Set<string>();
      let orderNo = 0, jobCount = 0, unitCount = 0;
      // 30 finished orders over the last eight weeks (24 dispatched), 8 running or paused, 7 planned, 6 unplanned
      const plan: { state: string; days: number }[] = [...Array(30).fill(0).map((_, i) => ({ state: i < 24 ? "dispatched" : "packed", days: 2 + Math.floor(i * 1.8) })), ...Array(8).fill({ state: "running", days: 0 }), ...Array(7).fill(0).map((_, i) => ({ state: "planned", days: i })), ...Array(6).fill({ state: "queued", days: 0 })];
      for (const sp of plan) {
        const p = pick(prods); const customer = pick(CUSTOMERS); const metres = Math.round(between(300, 4000) / 50) * 50;
        const m: any = machineFor(p, 1); if (!m && sp.state !== "queued") continue;
        const free = m && !used.has(m.code);
        if (sp.state === "running" && !free) continue; if (m && sp.state === "running") used.add(m.code);
        const no = await nextDocNo("ORD", q, 5);
        const due = sp.state === "queued" ? addDays(today, Math.floor(between(3, 18))) : sp.state === "running" ? addDays(today, Math.floor(between(-1, 6))) : sp.state === "planned" ? addDays(today, Math.floor(between(2, 14))) : addDays(today, -sp.days + 5);
        const o = (await q("INSERT INTO ax_orders (no, customer, po, due, source, created_by, created_at) VALUES ($1,$2,$3,$4,'back_office','sample',$5) RETURNING id", [no, customer, "PO" + Math.floor(R() * 90000 + 10000), due, at(sp.state === "queued" ? 1 : 12, 8)]))[0]; orderNo++;
        const l = (await q("INSERT INTO ax_order_lines (order_id, line_no, product_code, product_name, dept, qty, unit) VALUES ($1,1,$2,$3,$4,$5,'m') RETURNING id", [o.id, p.code, p.name, p.dept, metres]))[0];
        const jno = await nextDocNo("JC", q, 4); jobCount++;
        const heads = ctx.depts.get(p.dept)?.lanes && m ? Math.max(1, Math.min(Number(m.heads), 1 + Math.floor(R() * 3))) : 1;
        const status = sp.state === "queued" ? "queued" : sp.state === "planned" ? "planned" : sp.state === "running" ? "running" : "done";
        const made = status === "done" ? metres : status === "running" ? Math.round(metres * between(0.2, 0.7)) : 0;
        const j = (await q("INSERT INTO ax_jobs (no, kind, order_id, line_id, product_code, product_name, customer, dept, machine, lane, heads, metres, produced_m, rate_mpm, rate_source, status, seq, due, piece_weight_gpm, actual_start, actual_end, created_by) VALUES ($1,'main',$2,$3,$4,$5,$6,$7,$8,1,$9,$10,$11,$12,'default',$13,$14,$15,$16,$17,$18,'sample') RETURNING id", [jno, o.id, l.id, p.code, p.name, customer, p.dept, status === "queued" ? "" : m.code, heads, metres, made, p.rate, status, 100 + jobCount, due, p.gpm, status === "planned" || status === "queued" ? null : at(status === "done" ? sp.days + 1 : 0, 7), status === "done" ? at(sp.days, 14) : null]))[0];
        if (status === "done" || status === "running") {
          const startAt = status === "done" ? at(workday(sp.days + 1), 7.2) : new Date(Math.min(nowMs - 3600e3, at(0, 7.3).getTime()));
          const mins = Math.max(60, Math.round(metres / (p.rate * heads * 0.85)));
          const endAt = status === "done" ? new Date(startAt.getTime() + Math.min(mins, 540) * 60e3) : null;
          await q("INSERT INTO ax_runs (job_id, machine, lane, heads, operator, started_at, ended_at, metres, end_kind) VALUES ($1,$2,1,$3,'sample',$4,$5,$6,$7)", [j.id, m.code, heads, startAt, endAt, made, endAt ? "finished" : ""]);
          await q("INSERT INTO ax_output (job_id, machine, metres, operator, at) VALUES ($1,$2,$3,'sample',$4)", [j.id, m.code, made, endAt || new Date()]);
          const stops = Math.floor(R() * 3);
          for (let k = 0; k < stops; k++) { const s0 = new Date(startAt.getTime() + between(20, Math.max(40, Math.min(mins, 480) - 30)) * 60e3); const len = Math.round(between(4, 55)); const reason = pick(STOPS); await q("INSERT INTO ax_stops (machine, job_id, scope, dept, reason, off_standard, operator, started_at, ended_at) VALUES ($1,$2,'machine',$3,$4,false,'sample',$5,$6)", [m.code, j.id, p.dept, reason, s0, new Date(s0.getTime() + len * 60e3)]); }
          if (R() < 0.7 && made > 0) { const kg = Math.max(0.1, Math.round((made * p.gpm / 1000) * between(0.002, 0.012) * 10) / 10); await q("INSERT INTO ax_rejects (job_id, order_id, line_id, product_code, machine, dept, stage, kg, metres, reason, operator, at) VALUES ($1,$2,$3,$4,$5,$6,'machine',$7,$8,$9,'sample',$10)", [j.id, o.id, l.id, p.code, m.code, p.dept, kg, Math.round((kg * 1000) / p.gpm), pick(REJ), endAt || new Date()]); }
        }
        if (sp.state === "running" && R() < 0.4) await q("INSERT INTO ax_stops (machine, job_id, scope, dept, reason, operator, started_at) VALUES ($1,$2,'machine',$3,$4,'sample', now() - ($5 || ' minutes')::interval)", [m.code, j.id, p.dept, pick(STOPS), String(Math.round(between(6, 45)))]), await q("UPDATE ax_jobs SET status = 'stopped' WHERE id = $1", [j.id]);
        if (status === "done") {
          const pkg = (p.packaging as string) || "spool"; const per = Math.max(50, Math.round(metres / (3 + Math.floor(R() * 4)) / 10) * 10); let left = metres; const ids: number[] = [];
          while (left > 0.5) { const mm = Math.min(per, left); left -= mm; const label = await nextDocNo("AX", q, 6); unitCount++;
            const u = (await q("INSERT INTO ax_units (label, kind, product_code, product_name, packaging, metres, gross_g, tare_g, net_g, piece_weight_gpm, job_no, order_id, line_id, order_no, customer, machine, packer, location, status, packed_at) VALUES ($1,'unit',$2,$3,$4,$5,$6,45,$7,$8,$9,$10,$11,$12,$13,$14,'sample',$15,$16,$17) RETURNING id", [label, p.code, p.name, pkg, mm, Math.round(mm * p.gpm + 45), Math.round(mm * p.gpm), p.gpm, jno, o.id, l.id, no, customer, m.code, ctx.depts.get(p.dept)?.name + " packing", sp.state === "dispatched" ? "dispatched" : "allocated", at(sp.days, 15)]))[0]; ids.push(u.id); }
          if (sp.state === "dispatched") { const dn = await nextDocNo("DN", q, 5); const d = (await q("INSERT INTO ax_dispatches (no, customer, order_id, courier, waybill, created_by, created_at) VALUES ($1,$2,$3,'Sample courier',$4,'sample',$5) RETURNING id", [dn, customer, o.id, "WB" + Math.floor(R() * 90000 + 10000), at(sp.days - 1 < 0 ? 0 : sp.days - 1, 9)]))[0]; await q("UPDATE ax_units SET dispatch_id = $2 WHERE id = ANY($1::int[])", [ids, d.id]); await writeDispatchLines(q, d.id); }
        }
        await q("INSERT INTO ax_events (kind, order_id, job_id, who, text) VALUES ('order',$1,$2,'sample',$3)", [o.id, j.id, "Sample order " + no + " entered"]);
      }
      out.orders = orderNo; out.jobs = jobCount; out.units = unitCount;
      await refreshClosed(q, (await q("SELECT id FROM ax_orders WHERE created_by = 'sample'")).map((x: any) => x.id));
      // some stock for a make-to-stock product
      const stk = prods[0]; await q("UPDATE ax_products SET make_to_stock = TRUE, min_stock_m = 2000, max_stock_m = 8000 WHERE code = $1 AND NOT make_to_stock", [stk.code]);
      out.changeovers = await sampleChangeovers(q, R);
      Object.assign(out, await loadQualitySample(q));
      Object.assign(out, await loadExtra(q, R));
      await setSetting("sampleLoaded", new Date().toISOString());
    });
    await refreshSpeeds();
    for (const d of ["weaving", "knitting", "braiding", "school", "decor"]) await recalcDept(d);
    return out;
  }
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
      await q("UPDATE ax_products SET piece_weight_gpm = NULL, run_rate_mpm = NULL, rate_source = '', price_per_m = NULL WHERE code = ANY($1::text[])", [(s.sampleProducts as string[]) || []]);
      await q("UPDATE ax_products SET make_to_stock = FALSE, min_stock_m = NULL, max_stock_m = NULL WHERE make_to_stock AND code = ANY($1::text[])", [(s.sampleProducts as string[]) || []]);
      await q("DELETE FROM ax_settings WHERE key IN ('sampleLoaded','sampleProducts','sampleBom')");
    });
    clearSettingsCache();
    await refreshSpeeds();
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

export default router;
