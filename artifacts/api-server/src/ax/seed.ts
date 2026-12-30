import { TARGET_KINDS } from "@workspace/production-calc/antex";
import { settings, settingNum } from "./util";
import { getPool, query } from "../lib/pg";
import { logger } from "../lib/logger";
import { DEPARTMENTS, MACHINES, ROUTES, PACKAGING, STOP_REASONS, REJECT_REASONS, WASTE_CATEGORIES, CHECKLIST_RULES, SETTINGS } from "./defaults";
import products from "./data/products.json";
import materials from "./data/materials.json";
import customers from "./data/customers.json";
import people from "./data/people.json";
import checklists from "./data/checklists.json";
import { seedInspectionPlans } from "./qualityData";

// Loads Antex's masters the first time the server starts on an empty database. Safe to run twice: every insert is ON CONFLICT DO NOTHING, so nothing a person has edited is overwritten.
// The products, raw materials, customers, people and checklists come from the Fusion exports of 1 December 2026 (see scripts/antex/build-data.cjs). Customer contacts are not loaded.

const PACK_BY_FAMILY: Record<string, string> = { BC: "spool", BE: "spool", SC: "spool", BS: "spool", DE: "bag", WT: "roll", WE: "roll", SH: "roll", SM: "roll", KT: "roll", RH: "roll", KC: "roll" };
const chunks = <T,>(a: T[], n: number): T[][] => { const out: T[][] = []; for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n)); return out; };

/**
 * Starting targets, each marked est. and not agreed with Antex. Only for a figure that has no row at all, so nothing typed in Settings is ever overwritten.
 * A figure that was already set under the old settings (or a department's old uptime target) keeps that number.
 */
export async function seedTargets(): Promise<number> {
  const st = await settings(); const old = (k: string, d: number) => settingNum(st, k, d);
  const rows: [string, string, string, number, number | null][] = [];
  for (const [kind, t] of Object.entries(TARGET_KINDS)) if (t.value !== null) rows.push([kind, "factory", "", t.value, t.warn]);
  const set = (kind: string, value: number) => { const r = rows.find((x) => x[0] === kind && x[1] === "factory"); if (r) r[3] = value; };
  set("reject_kg_week", old("rejectCapKgWeek", 10)); set("waste_pct", old("yarnWasteTargetPct", 3));
  rows.push(["reject_pct", "dept", "knitting", old("knitRejectTargetPct", 0.5), null]);
  for (const d of await query("SELECT key, target_eff::float AS t FROM ax_departments WHERE target_eff > 0")) rows.push(["uptime_pct", "dept", d.key, d.t, Math.min(75, d.t)]);
  let n = 0;
  for (const [kind, scope, key, value, warn] of rows) {
    const r = await query(`INSERT INTO ax_targets (kind, scope, scope_key, value, warn, basis, est, from_day, set_by) SELECT $1,$2,$3,$4,$5,'Starting figure, not yet agreed with Antex',TRUE,'2000-01-01','start-up'
      WHERE NOT EXISTS (SELECT 1 FROM ax_targets WHERE kind = $1 AND scope = $2 AND scope_key = $3) RETURNING id`, [kind, scope, key, value, warn]);
    n += r.length;
  }
  return n;
}

export async function seedMasters(): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  const pool = getPool();
  const run = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rowCount || 0;

  let n = 0; let i = 0;
  for (const d of DEPARTMENTS) n += await run("INSERT INTO ax_departments (key, name, lanes, minutes_per_day, target_eff, changeover_min, default_rate, colour, sort) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING", [d.key, d.name, d.lanes, d.minutesPerDay, d.targetEff, d.changeoverMin, d.defaultRate, d.colour, i++]);
  out.departments = n;

  n = 0; i = 0;
  for (const m of MACHINES) n += await run("INSERT INTO ax_machines (code, name, dept, grp, kind, heads, notes, sort, in_rate) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING", [m.code, m.name, m.dept, m.grp, m.kind, m.heads || 1, m.notes || "", i++, m.dept === "knitting" && m.kind === "production"]);
  out.machines = n;

  n = 0;
  for (const r of ROUTES) n += await run("INSERT INTO ax_routes (key, name, steps) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [r.key, r.name, JSON.stringify(r.steps)]);
  out.routes = n;

  n = 0; i = 0;
  for (const p of PACKAGING) n += await run("INSERT INTO ax_packaging (key, name, tare_g, default_m, can_hold, sort) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING", [p.key, p.name, p.tareG, p.defaultM, p.canHold, i++]);
  out.packaging = n;

  n = 0; i = 0;
  for (const r of STOP_REASONS) n += await run("INSERT INTO ax_reasons (kind, dept, name, off_standard, sort) VALUES ('stop',$1,$2,$3,$4) ON CONFLICT DO NOTHING", [r.dept || "", r.name, !!r.offStandard, i++]);
  for (const r of REJECT_REASONS) n += await run("INSERT INTO ax_reasons (kind, dept, name, sort) VALUES ('reject','',$1,$2) ON CONFLICT DO NOTHING", [r, i++]);
  for (const r of WASTE_CATEGORIES) n += await run("INSERT INTO ax_reasons (kind, dept, name, sort) VALUES ('waste','',$1,$2) ON CONFLICT DO NOTHING", [r, i++]);
  out.reasons = n;

  n = 0;
  for (const [k, v] of Object.entries(SETTINGS)) n += await run("INSERT INTO ax_settings (key, value) VALUES ($1,$2) ON CONFLICT DO NOTHING", [k, JSON.stringify({ v })]);
  out.settings = n;
  // Job card numbers carry on from the paper series (JC4353 was on the board in December 2026).
  await run("INSERT INTO doc_numbers (prefix, next) VALUES ('JC', 4354) ON CONFLICT DO NOTHING");

  n = 0;
  for (const c of (checklists as any[]).filter((x) => x.code !== "Code")) { // the first row of the Fusion export is its header
    const rule = CHECKLIST_RULES[c.code] || { dept: "", scope: "job" as const, trigger: "manual" as const, spec: undefined };
    n += await run("INSERT INTO ax_checklist_defs (code, text, dept, scope, trigger, times, parameters, spec_name) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING", [c.code, c.text, rule.dept, rule.scope, rule.trigger, JSON.stringify(rule.times || []), JSON.stringify(c.parameters), rule.spec || ""]);
  }
  out.checklists = n;

  // Products: 2,554 rows in batches (unnest keeps it to a handful of statements).
  n = 0;
  for (const part of chunks(products as any[], 500)) {
    n += await run(
      "INSERT INTO ax_products (code, name, dept, route, family, width_mm, box_qty, packaging) SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::numeric[], $7::numeric[], $8::text[]) ON CONFLICT DO NOTHING",
      [part.map((p) => p.code), part.map((p) => p.name), part.map((p) => p.dept), part.map((p) => p.route), part.map((p) => p.family), part.map((p) => p.widthMm), part.map((p) => p.boxQty), part.map((p) => PACK_BY_FAMILY[p.family] || "spool")],
    );
  }
  out.products = n;

  n = 0;
  for (const part of chunks(materials as any[], 500)) {
    n += await run("INSERT INTO ax_materials (code, name, kind, unit) SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[]) ON CONFLICT DO NOTHING", [part.map((p) => p.code), part.map((p) => p.name), part.map((p) => p.kind), part.map((p) => p.unit)]);
  }
  out.materials = n;

  n = 0;
  for (const part of chunks(customers as any[], 500)) n += await run("INSERT INTO ax_customers (name) SELECT * FROM unnest($1::text[]) ON CONFLICT DO NOTHING", [part.map((p) => p.name)]);
  out.customers = n;

  // People: all 43 go on (no per-seat cost). Their department is blank until a supervisor sets it; the shift is from Fusion.
  n = 0;
  for (const p of people as any[]) n += await run("INSERT INTO ax_people (clock, name, shift, on_fusion) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING", [p.clock, p.name, p.shift, !!p.onFusion]);
  out.people = n;

  out.inspectionPlans = await seedInspectionPlans(); // only when the plan is empty
  out.targets = await seedTargets();

  logger.info(out, "Antex masters checked");
  return out;
}

/** True when the masters are already there (the products table is the marker). */
export async function mastersLoaded(): Promise<boolean> { return Number((await query("SELECT count(*)::int AS n FROM ax_products"))[0].n) > 0; }
