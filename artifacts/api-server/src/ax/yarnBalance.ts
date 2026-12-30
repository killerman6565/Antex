// Yarn balance (design: "issued less used"). Judged for each order line whose jobs are all finished, so issue and return always fall together.
// Packs belong to a line, not to a job, which is why the line is the unit. A line that is not packed yet is listed apart, never counted as lost yarn.
import { query } from "../lib/pg";
import { sumBalances, yarnBalance, type YarnBalance } from "@workspace/production-calc/antex";

export type BalanceLine = YarnBalance & {
  lineId: number; orderNo: string; customer: string; product: string; dept: string; jobs: string; machines: string; finished: string; cost: number | null;
};
export type MaterialShare = { code: string; name: string; netKg: number; unexplainedKg: number; cost: number | null };
export type YarnReport = { lines: BalanceLine[]; materials: MaterialShare[]; waiting: { orderNo: string; product: string; dept: string; jobs: string; finished: string }[]; noIssue: number };

const r2 = (n: number) => Math.round(n * 100) / 100;
const n = (v: unknown) => Number(v) || 0;

/** Lines whose last job finished between lo and hi (epoch ms). */
export async function yarnBalanceFor(lo: number, hi: number, dept: string): Promise<YarnReport> {
  const done = (await query(`SELECT j.line_id AS "lineId", max(j.dept) AS dept, string_agg(j.no, ', ' ORDER BY j.no) AS jobs, string_agg(DISTINCT nullif(j.machine, ''), ', ') AS machines,
      array_agg(j.id) AS ids, max(j.actual_end) AS finished, sum(j.produced_m)::float AS produced, o.no AS "orderNo", o.customer, l.product_code AS product
    FROM ax_jobs j JOIN ax_order_lines l ON l.id = j.line_id JOIN ax_orders o ON o.id = j.order_id
    WHERE j.kind = 'main' AND j.status <> 'cancelled' AND j.line_id IS NOT NULL
    GROUP BY j.line_id, o.no, o.customer, l.product_code
    HAVING bool_and(j.status = 'done') AND max(j.actual_end) >= to_timestamp($1/1000.0) AND max(j.actual_end) <= to_timestamp($2/1000.0) AND ($3::text = '' OR max(j.dept) = $3)`, [lo, hi, dept])) as any[];
  const out: YarnReport = { lines: [], materials: [], waiting: [], noIssue: 0 };
  if (!done.length) return out;
  const lineIds = done.map((d) => d.lineId), jobIds = done.flatMap((d) => d.ids);
  const [txns, packed, rejects, waste] = await Promise.all([
    // a prep job (warping, winding) that feeds a main job takes yarn for it
    query(`SELECT coalesce(x.feeds_job, x.id) AS job, t.material_code AS code, m.name, t.kind, t.qty::float AS qty, coalesce(lot.price_per_kg, m.price_per_kg)::float AS price
      FROM ax_mat_txns t JOIN ax_jobs x ON x.id = t.job_id LEFT JOIN ax_mat_lots lot ON lot.id = t.lot_id LEFT JOIN ax_materials m ON m.code = t.material_code
      WHERE t.kind IN ('issue', 'return') AND coalesce(x.feeds_job, x.id) = ANY($1::int[])`, [jobIds]),
    query(`SELECT u.line_id AS "lineId", sum(u.metres)::float AS metres, sum(coalesce(nullif(u.net_g, 0), u.metres * u.piece_weight_gpm, 0))::float / 1000 AS kg
      FROM ax_units u WHERE u.kind = 'unit' AND u.status <> 'void' AND u.returned_from IS NULL AND u.line_id = ANY($1::int[]) GROUP BY u.line_id`, [lineIds]),
    query(`SELECT coalesce(r.line_id, j.line_id) AS "lineId", sum(r.kg)::float AS kg, sum(coalesce(r.metres, 0))::float AS metres
      FROM ax_rejects r LEFT JOIN ax_jobs j ON j.id = r.job_id WHERE NOT r.rework AND coalesce(r.line_id, j.line_id) = ANY($1::int[]) GROUP BY 1`, [lineIds]),
    query(`SELECT coalesce(j.feeds_job, j.id) AS job, sum(w.kg)::float AS kg FROM ax_waste w JOIN ax_jobs j ON j.id = w.job_id WHERE coalesce(j.feeds_job, j.id) = ANY($1::int[]) GROUP BY 1`, [jobIds]),
  ]) as any[][];
  const packBy = new Map(packed.map((p) => [p.lineId, p])), rejBy = new Map(rejects.map((p) => [p.lineId, p])), wasteBy = new Map(waste.map((p) => [p.job, n(p.kg)]));
  const mats = new Map<string, MaterialShare & { priced: boolean }>();
  for (const d of done) {
    const t = txns.filter((x) => d.ids.includes(x.job));
    const issued = -t.filter((x) => x.kind === "issue").reduce((s, x) => s + n(x.qty), 0), returned = t.filter((x) => x.kind === "return").reduce((s, x) => s + n(x.qty), 0);
    if (issued <= 0) { out.noIssue++; continue; }
    const pack = packBy.get(d.lineId), rej = rejBy.get(d.lineId);
    // not packed yet (allow 5% for what the counter says against what was cut): nothing can be said about the yarn
    if (n(pack?.metres) + n(rej?.metres) < 0.95 * n(d.produced)) { out.waiting.push({ orderNo: d.orderNo, product: d.product, dept: d.dept, jobs: d.jobs, finished: d.finished }); continue; }
    const b = yarnBalance({ issuedKg: issued, returnedKg: returned, goodKg: n(pack?.kg), rejectKg: n(rej?.kg), wasteKg: d.ids.reduce((s: number, id: number) => s + (wasteBy.get(id) || 0), 0) });
    // the price of what stayed out of the store, weighted across the lots used; no rand figure unless every kg has a price
    const priced = t.every((x) => x.price !== null && x.price !== undefined), value = -t.reduce((s, x) => s + n(x.qty) * n(x.price), 0);
    const perKg = priced && b.netKg > 0 ? value / b.netKg : null;
    out.lines.push({ ...b, lineId: d.lineId, orderNo: d.orderNo, customer: d.customer, product: d.product, dept: d.dept, jobs: d.jobs, machines: d.machines || "", finished: d.finished, cost: perKg === null || b.moreOut ? null : r2(b.lossKg * perKg) });
    // by material: what each took, and its share of the not explained by weight (an estimate, since packs are not weighed by material)
    if (b.moreOut || b.netKg <= 0) continue;
    for (const code of new Set(t.map((x) => x.code))) {
      const mine = t.filter((x) => x.code === code), net = -mine.reduce((s, x) => s + n(x.qty), 0), share = (b.unexplainedKg * net) / b.netKg;
      const g = mats.get(code) || { code, name: mine[0].name || code, netKg: 0, unexplainedKg: 0, cost: 0, priced: true };
      g.netKg += net; g.unexplainedKg += share;
      if (mine.every((x) => x.price !== null && x.price !== undefined)) g.cost = n(g.cost) + share * n(mine[0].price); else g.priced = false;
      mats.set(code, g);
    }
  }
  out.lines.sort((a, b) => b.unexplainedKg - a.unexplainedKg || b.lossKg - a.lossKg);
  out.materials = [...mats.values()].map(({ priced, ...g }) => ({ ...g, netKg: r2(g.netKg), unexplainedKg: r2(g.unexplainedKg), cost: priced ? r2(n(g.cost)) : null })).sort((a, b) => b.unexplainedKg - a.unexplainedKg);
  return out;
}

/** The lines of one department (or all of them) added up, with a rand figure only when every line has one. */
export function totalOf(lines: BalanceLine[]) {
  const good = lines.filter((l) => !l.moreOut);
  return { ...sumBalances(lines), cost: good.length && good.every((l) => l.cost !== null) ? r2(good.reduce((s, l) => s + n(l.cost), 0)) : null, moreOut: good.length === 0 && lines.length > 0 };
}
