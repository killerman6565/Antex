import { query } from "../lib/pg";
import { nextDocNo } from "../lib/docNumbers";
import type { Q } from "./util";

// Starter inspection plan and sample quality data. Called from seed.ts (plan, only when empty) and sample.ts (sample rows, marked sample = true).
// Every starter limit is a placeholder (est.) until Antex gives real limits per product.
const D = (dept: string, name: string, unit: string, target: number, min: number, max: number, freq: number | null) => ({ dept, name, unit, target, min, max, freq });
const STARTER = [
  D("knitting", "Width", "mm", 20, 17, 23, 120), D("knitting", "Weight per metre", "g/m", 5, 4, 6, 120), D("knitting", "Stretch", "%", 120, 100, 140, 120), D("knitting", "Recovery", "%", 95, 90, 100, null), D("weaving", "Recovery", "%", 95, 90, 100, null),
  D("weaving", "Width", "mm", 25, 22, 28, 120), D("weaving", "Weight per metre", "g/m", 8, 6.5, 9.5, 120), D("weaving", "Picks per cm", "picks", 12, 10, 14, 240),
  D("braiding", "Diameter", "mm", 4, 3.5, 4.5, 120), D("braiding", "Weight per metre", "g/m", 6, 5, 7, 120),
  D("school", "Diameter", "mm", 5, 4.5, 5.5, 120), D("school", "Weight per metre", "g/m", 10, 8.5, 11.5, 120),
  D("decor", "Weight per metre", "g/m", 12, 10, 14, 240), D("decor", "Width", "mm", 30, 27, 33, null),
];
export async function seedInspectionPlans(): Promise<number> {
  if (Number((await query("SELECT count(*)::int AS n FROM ax_qc_specs"))[0].n) > 0) return 0;
  for (const s of STARTER) await query("INSERT INTO ax_qc_specs (name, unit, target, min_v, max_v, freq_min, est, dept, created_by) VALUES ($1,$2,$3,$4,$5,$6,TRUE,$7,'starter plan')", [s.name, s.unit, s.target, s.min, s.max, s.freq, s.dept]);
  return STARTER.length;
}

/** Sample quality rows on the jobs and units of the sample orders. Safe to call once inside sample.ts's load transaction. */
export async function loadQualitySample(q: Q): Promise<Record<string, number>> {
  const jobs = await q("SELECT j.id, j.no, j.dept, j.product_code, j.machine, j.order_id, o.no AS ono FROM ax_jobs j JOIN ax_orders o ON o.id = j.order_id WHERE o.created_by = 'sample' AND j.kind = 'main' AND j.status IN ('running','done','stopped') ORDER BY j.id LIMIT 8");
  let readings = 0, ncrs = 0, holds = 0, complaints = 0;
  for (const [ji, j] of jobs.entries()) {
    const specs = await q("SELECT id, name, unit, target::float AS target, min_v::float AS min, max_v::float AS max FROM ax_qc_specs WHERE active AND dept = $1 AND product_code = ''", [j.dept]);
    for (const sp of specs) for (let k = 0; k < 6; k++) {
      const spread = ((sp.max - sp.min) / 2) * 0.55, wob = Math.sin((ji + 1) * (k + 2) * 1.3 + sp.id) * spread, drift = ji === 1 && k === 5 ? (sp.max - sp.target) * 1.3 : 0;
      const v = Math.round((sp.target + wob + drift) * 100) / 100, ok = v >= sp.min && v <= sp.max;
      await q("INSERT INTO ax_qc_readings (spec_id, job_id, machine, value, in_limit, operator, at, reason, sample) VALUES ($1,$2,$3,$4,$5,'sample', now() - ($6 || ' hours')::interval, $7, TRUE)", [sp.id, j.id, j.machine, v, ok, String((6 - k) * 5 + ji), ok ? "" : "Tension looked high"]); readings++;
    }
  }
  const ncr = async (src: string, what: string, j: any, status: string, due: string, extra: any = {}) => {
    const no = await nextDocNo("NC", q, 5);
    return (await q("INSERT INTO ax_ncrs (no, target_kind, target_label, description, severity, status, owner, due, raised_by, source, where_at, dept, product_code, order_no, root_cause, action, preventive, sample) VALUES ($1,'job',$2,$3,'minor',$4,$5,$6::date,'sample',$7,$8,$9,$10,$11,$12,$13,$14,TRUE) RETURNING id", [no, j ? j.no : "", what, status, extra.owner || "", due, src, j ? j.machine : "", j ? j.dept : "", j ? j.product_code : "", j ? j.ono : "", extra.root || "", extra.action || "", extra.prev || ""]))[0].id;
  };
  let firstNcr = 0;
  if (jobs[0]) { firstNcr = await ncr("manual", "Edge slightly wavy on the first spools", jobs[0], "action", new Date(Date.now() - 3 * 86400e3).toISOString().slice(0, 10), { owner: "Sample supervisor", root: "set-up", action: "Re-set the tension and check every hour", prev: "Add a tension reading to the set-up sheet" }); ncrs++; }
  if (jobs[1]) { await ncr("check", "Width read above the limit", jobs[1], "open", new Date(Date.now() + 5 * 86400e3).toISOString().slice(0, 10)); ncrs++; }
  const u = (await q("SELECT id, label, order_no, customer FROM ax_units u WHERE kind = 'unit' AND status = 'stock' AND order_no <> 'STOCK' AND EXISTS (SELECT 1 FROM ax_orders o WHERE o.id = u.order_id AND o.created_by = 'sample') ORDER BY id LIMIT 1"))[0];
  if (u) { await q("INSERT INTO ax_holds (target_kind, target_id, reason, held_by, sample) VALUES ('unit',$1,'Width looks narrow, waiting for a re-check','sample',TRUE)", [u.id]); holds++; }
  const sold = (await q("SELECT label, customer, order_no FROM ax_units u WHERE kind = 'unit' AND status = 'dispatched' AND EXISTS (SELECT 1 FROM ax_orders o WHERE o.id = u.order_id AND o.created_by = 'sample') ORDER BY id LIMIT 1"))[0];
  if (sold) { const no = await nextDocNo("CC", q, 5); await q("INSERT INTO ax_complaints (no, customer, order_no, unit_label, description, status, outcome, raised_by, sample) VALUES ($1,$2,$3,$4,'Tape is narrower than ordered','open','','sample',TRUE)", [no, sold.customer, sold.order_no, sold.label]); complaints++; }
  return { qualityReadings: readings, qualityNcrs: ncrs, qualityHolds: holds, qualityComplaints: complaints };
}
export async function clearQualitySample(q: Q) {
  for (const t of ["ax_qc_readings", "ax_ncrs", "ax_complaints", "ax_holds"]) await q("DELETE FROM " + t + " WHERE sample");
}
