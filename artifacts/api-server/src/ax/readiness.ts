import { Router, type IRouter } from "express";
import { query } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { readinessPct, learnedGpm } from "@workspace/production-calc/antex";
import { fail } from "./util";
import { PRICE_NOW } from "./costing";

// How much the app knows about what it is making now: only products on open orders and products run in the last 90 days,
// busiest first. Nobody will fill in every product on the list, and nobody has to.
const router: IRouter = Router();

/** The facts, in the order they matter. `help` says what goes wrong without it. */
const FACTS = [
  { key: "weight", label: "Grams a metre", help: "No weight check, no reject percent, no yarn need." },
  { key: "speed", label: "Speed", help: "Finish dates are a guess." },
  { key: "recipe", label: "Recipe", help: "No yarn need and no yarn balance." },
  { key: "tapes", label: "Tapes across", help: "Output and speed can be out several times over." },
  { key: "yarnPrice", label: "Yarn price", help: "No cost and no margin." },
  { key: "sellPrice", label: "Selling price", help: "Finished stock has no value." },
  { key: "packaging", label: "Packaging and its weight", help: "The net weight on a pack is wrong." },
] as const;
const TAPE_DEPTS = ["knitting", "weaving"]; // where tapes come off side by side (est.)

export async function readiness() {
  const rows = await query(`
    WITH ordered AS (SELECT l.product_code AS code, sum(l.qty)::float AS m FROM ax_order_lines l JOIN ax_orders o ON o.id = l.order_id WHERE o.status <> 'cancelled' AND o.closed_at IS NULL GROUP BY 1),
    ran AS (SELECT j.product_code AS code, sum(o.metres)::float AS m FROM ax_output o JOIN ax_jobs j ON j.id = o.job_id WHERE o.at > now() - interval '90 days' GROUP BY 1),
    busy AS (SELECT code, coalesce(o.m, 0) + coalesce(r.m, 0) AS busy FROM ordered o FULL JOIN ran r USING (code))
    SELECT p.code, p.name, p.dept, p.unit, b.busy, p.piece_weight_gpm > 0 AS weight,
      ((p.run_rate_mpm > 0 AND p.rate_source NOT IN ('', 'default')) OR EXISTS (SELECT 1 FROM ax_speeds s WHERE s.product_code = p.code AND s.m_per_min > 0)) AS speed,
      EXISTS (SELECT 1 FROM ax_bom x WHERE x.product_code = p.code) AS recipe, p.tapes_checked AS tapes,
      (EXISTS (SELECT 1 FROM ax_bom x WHERE x.product_code = p.code) AND NOT EXISTS (SELECT 1 FROM ax_bom x JOIN ax_materials m ON m.code = x.material_code WHERE x.product_code = p.code AND ${PRICE_NOW} IS NULL)) AS "yarnPrice",
      p.price_per_m > 0 AS "sellPrice", coalesce((SELECT NOT k.est FROM ax_packaging k WHERE k.key = p.packaging), FALSE) AS packaging, p.packaging AS pack
    FROM busy b JOIN ax_products p ON p.code = b.code ORDER BY b.busy DESC, p.code`);
  const need = rows.filter((r: any) => r.weight !== true).map((r: any) => r.code);
  const packs = need.length ? await query("SELECT product_code AS code, (net_g / metres)::float AS gpm FROM ax_units WHERE product_code = ANY($1::text[]) AND status <> 'void' AND gross_g IS NOT NULL AND net_g > 0 AND metres > 0 ORDER BY packed_at DESC", [need]) : [];
  const facts = FACTS.map((f) => {
    const scope = f.key === "tapes" ? rows.filter((r: any) => TAPE_DEPTS.includes(r.dept)) : rows;
    const missing = scope.filter((r: any) => r[f.key] !== true);
    return { key: f.key, label: f.label, help: f.help, have: scope.length - missing.length, of: scope.length,
      missing: missing.slice(0, 50).map((r: any) => ({ code: r.code, name: r.name, dept: r.dept, unit: r.unit, busyM: Math.round(r.busy), packaging: r.pack || "",
        ...(f.key === "weight" ? { packs: learnedGpm(packs.filter((p: any) => p.code === r.code).map((p: any) => p.gpm)) } : {}) })) };
  });
  // yarn prices are typed once per material and empty packaging weighed once per kind, so those two are listed that way
  const codes = rows.map((r: any) => r.code);
  const materials = codes.length ? await query(`SELECT m.code, m.name, count(DISTINCT x.product_code)::int AS products FROM ax_bom x JOIN ax_materials m ON m.code = x.material_code
    WHERE x.product_code = ANY($1::text[]) AND ${PRICE_NOW} IS NULL GROUP BY m.code, m.name ORDER BY 3 DESC, m.code LIMIT 50`, [codes]) : [];
  const kinds = codes.length ? await query(`SELECT k.key, k.name, k.tare_g::float AS "tareG", count(*)::int AS products FROM ax_products p JOIN ax_packaging k ON k.key = p.packaging
    WHERE p.code = ANY($1::text[]) AND k.est GROUP BY k.key, k.name, k.tare_g ORDER BY 4 DESC, k.key`, [codes]) : [];
  return { pct: readinessPct(facts), products: rows.length, facts, materials, kinds };
}

router.get("/", requirePerm("ax.view"), async (_req, res) => { try { res.json(await readiness()); } catch (e) { fail(res, e); } });
export default router;
