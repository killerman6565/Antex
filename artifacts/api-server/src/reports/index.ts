import { Router, type IRouter } from "express";
import { query } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { audit } from "../lib/audit";
import { text, fail, bad, missing } from "../purchasing/util";
import { STANDARD } from "./standard";
import { INSIGHTS } from "./insights";
import type { Report, Col } from "./types";

// The report framework: every report is an entry in the registry (standard.ts, insights.ts). One router runs them all, so a filter, sort, grouping, page and CSV export
// behave the same way everywhere. Mounted at /api/reports. Reports only read; the AI endpoint (Phase 8) runs the same registry.
export const REGISTRY: Report[] = [...STANDARD, ...INSIGHTS];
export const byKey = (k: string) => REGISTRY.find((r) => r.key === k);
const router: IRouter = Router();
const actor = (req: any) => text(req.body && req.body.by, 80) || "Demo user";

const num = (v: any) => (typeof v === "number" && isFinite(v) ? v : 0);
type RunOpts = { filters?: Record<string, string>; q?: string; sort?: { key: string; dir: "asc" | "desc" }; groupBy?: string; page?: number; pageSize?: number; all?: boolean };

// Run a report: its rows, narrowed by the search text, sorted, then grouped with subtotals and paged. Totals and subtotals are over every row, not just the page.
export async function runReport(rep: Report, o: RunOpts) {
  let rows = await rep.run(o.filters || {});
  const q = (o.q || "").trim().toLowerCase();
  if (q) { const textCols = rep.columns.filter((c) => !c.type || c.type === "text" || c.type === "date"); rows = rows.filter((r) => textCols.some((c) => String(r[c.key] ?? "").toLowerCase().includes(q))); }
  const sort = o.sort && rep.columns.some((c) => c.key === o.sort!.key) ? o.sort : rep.defaultSort;
  if (sort) { const dir = sort.dir === "desc" ? -1 : 1; rows = rows.slice().sort((a, b) => { const x = a[sort.key], y = b[sort.key]; if (x === y) return 0; if (x === null || x === undefined || x === "") return 1; if (y === null || y === undefined || y === "") return -1; return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * dir; }); }
  const sumCols = rep.columns.filter((c) => c.sum);
  const sums = (rs: any[]) => Object.fromEntries(sumCols.map((c) => [c.key, Math.round(rs.reduce((a, r) => a + num(r[c.key]), 0) * 100) / 100]));
  const totals = sums(rows);
  let groups: { value: string; count: number; sums: Record<string, number> }[] | null = null;
  if (o.groupBy && rep.columns.some((c) => c.key === o.groupBy)) {
    const gm = new Map<string, any[]>();
    for (const r of rows) { const k = String(r[o.groupBy] ?? ""); gm.set(k, [...(gm.get(k) || []), r]); }
    groups = Array.from(gm.entries()).map(([value, rs]) => ({ value, count: rs.length, sums: sums(rs) }));
    rows = Array.from(gm.values()).flat();
  }
  const total = rows.length, size = Math.max(1, Math.min(2000, o.pageSize || 100)), page = Math.max(1, o.page || 1);
  return { key: rep.key, title: rep.title, columns: rep.columns, total, totals, groups, page, pageSize: size, rows: o.all ? rows : rows.slice((page - 1) * size, page * size) };
}

const meta = (r: Report) => ({ key: r.key, title: r.title, module: r.module, group: r.group, description: r.description, columns: r.columns, filters: r.filters, defaultSort: r.defaultSort || null });
const csvCell = (c: Col, v: any) => { if (v === null || v === undefined) return ""; const s = String(v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export const toCsv = (rep: Report, rows: any[]) => [rep.columns.map((c) => csvCell(c, c.label)).join(",")].concat(rows.map((r) => rep.columns.map((c) => csvCell(c, r[c.key])).join(","))).join("\r\n");

router.get("/", (_req, res) => { res.json(REGISTRY.map(meta)); });

// saved views (before the :key routes so "views" is not taken for a report)
router.get("/views", requirePerm("reports.view"), async (req, res) => {
  try {
    const key = text(req.query.key, 60);
    const rows = await query("SELECT id, report_key, name, owner, shared, state FROM report_views WHERE ($1 = '' OR report_key = $1) AND (shared OR owner = $2 OR $2 = '') ORDER BY name", [key, text(req.query.owner, 80)]);
    res.json(rows.map((v) => ({ id: Number(v.id), key: v.report_key, name: v.name, owner: v.owner, shared: v.shared, state: v.state })));
  } catch (e) { fail(res, e); }
});
router.post("/views", requirePerm("reports.view"), async (req, res) => {
  try {
    const b = req.body || {};
    const rep = byKey(text(b.key, 60));
    if (!rep) throw bad("Unknown report.");
    const name = text(b.name, 80);
    if (!name) throw bad("Name the view.");
    const state = b.state && typeof b.state === "object" ? b.state : {};
    const r = await query("INSERT INTO report_views (report_key, name, owner, shared, state) VALUES ($1,$2,$3,$4,$5) RETURNING id", [rep.key, name, actor(req), !!b.shared, JSON.stringify(state)]);
    await audit(req, "create", "report_view", r[0].id);
    res.status(201).json({ id: Number(r[0].id) });
  } catch (e) { fail(res, e); }
});
router.delete("/views/:id", requirePerm("reports.view"), async (req, res) => {
  try {
    const r = await query("DELETE FROM report_views WHERE id = $1 RETURNING id", [Number(req.params.id)]);
    if (!r.length) throw missing("View");
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

router.post("/:key/run", requirePerm("reports.view"), async (req, res) => {
  try {
    const rep = byKey(String(req.params.key));
    if (!rep) throw missing("Report");
    const b = req.body || {};
    res.json(await runReport(rep, { filters: b.filters || {}, q: b.q, sort: b.sort, groupBy: b.groupBy, page: b.page, pageSize: b.pageSize }));
  } catch (e) { fail(res, e); }
});
router.get("/:key/csv", requirePerm("reports.view"), async (req, res) => {
  try {
    const rep = byKey(String(req.params.key));
    if (!rep) throw missing("Report");
    let st: any = {}; try { st = req.query.state ? JSON.parse(String(req.query.state)) : {}; } catch { throw bad("The view state is not valid."); }
    const out = await runReport(rep, { filters: st.filters || {}, q: st.q, sort: st.sort, groupBy: st.groupBy, all: true });
    res.setHeader("Content-Type", "text/csv; charset=utf-8"); res.setHeader("Content-Disposition", 'attachment; filename="' + rep.key + '.csv"'); res.send(toCsv(rep, out.rows));
  } catch (e) { fail(res, e); }
});

export default router;
