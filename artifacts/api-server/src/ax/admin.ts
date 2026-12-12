import { Router, type IRouter } from "express";
import { query } from "../lib/pg";
import { requirePerm } from "../lib/authorization";
import { fail, bad, text } from "./util";

// Admin: the data belongs to Antex, so every table can be downloaded as a CSV file at any time. Mounted at /api/ax/admin.
const router: IRouter = Router();
const admin = requirePerm("ax.admin");

const TABLES: Record<string, string> = {
  orders: "SELECT * FROM ax_orders ORDER BY id", order_lines: "SELECT * FROM ax_order_lines ORDER BY id", jobs: "SELECT * FROM ax_jobs ORDER BY id", runs: "SELECT * FROM ax_runs ORDER BY id",
  stops: "SELECT * FROM ax_stops ORDER BY id", output: "SELECT * FROM ax_output ORDER BY id", rejects: "SELECT * FROM ax_rejects ORDER BY id", waste: "SELECT * FROM ax_waste ORDER BY id",
  units: "SELECT * FROM ax_units ORDER BY id", dispatches: "SELECT * FROM ax_dispatches ORDER BY id", materials: "SELECT * FROM ax_materials ORDER BY code", material_lots: "SELECT * FROM ax_mat_lots ORDER BY id",
  material_ledger: "SELECT * FROM ax_mat_txns ORDER BY id", bom: "SELECT * FROM ax_bom ORDER BY 1, 2", products: "SELECT * FROM ax_products ORDER BY code", customers: "SELECT id, name, active FROM ax_customers ORDER BY name",
  machines: "SELECT * FROM ax_machines ORDER BY sort", people: "SELECT clock, name, dept, shift, role, lang, active FROM ax_people ORDER BY name", events: "SELECT * FROM ax_events ORDER BY id",
};
const cell = (v: unknown): string => { if (v === null || v === undefined) return ""; let s = v instanceof Date ? v.toISOString() : typeof v === "object" ? JSON.stringify(v) : String(v); if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s; // a text value that starts like a formula stays text in Excel
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export const toCsv = (rows: any[]): string => { if (!rows.length) return ""; const cols = Object.keys(rows[0]); return "\uFEFF" + [cols.join(","), ...rows.map((r) => cols.map((c) => cell(r[c])).join(","))].join("\r\n") + "\r\n"; };

router.get("/export", admin, async (_req, res) => {
  try { const out = []; for (const k of Object.keys(TABLES)) out.push({ table: k, rows: Number((await query("SELECT count(*)::int AS n FROM (" + TABLES[k] + ") x"))[0].n) }); res.json(out); } catch (e) { fail(res, e); }
});
router.get("/export/:table.csv", admin, async (req, res) => {
  try {
    const sql = TABLES[text(req.params.table, 30)]; if (!sql) throw bad("Unknown table.");
    res.setHeader("Content-Type", "text/csv; charset=utf-8"); res.setHeader("Content-Disposition", "attachment; filename=antex-" + req.params.table + "-" + new Date().toISOString().slice(0, 10) + ".csv");
    res.send(toCsv(await query(sql)));
  } catch (e) { fail(res, e); }
});
// All of it in one JSON file, for a weekly copy kept on Antex's own computer.
router.get("/export-all.json", admin, async (_req, res) => {
  try { const out: Record<string, unknown> = { exportedAt: new Date().toISOString() }; for (const k of Object.keys(TABLES)) out[k] = await query(TABLES[k]); res.setHeader("Content-Disposition", "attachment; filename=antex-all-" + new Date().toISOString().slice(0, 10) + ".json"); res.json(out); } catch (e) { fail(res, e); }
});

export default router;
