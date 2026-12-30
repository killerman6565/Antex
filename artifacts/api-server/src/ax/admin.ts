import { Router, type IRouter } from "express";
import { query } from "../lib/pg";
import { requirePerm } from "./perm";
import { promises as fsp } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { fail, bad, text, int, actor, event, missing } from "./util";
import { saToday } from "@workspace/production-calc/antex";
import { runHealth, saveHealth, lastHealth } from "./health";

// Admin: the data belongs to Antex, so every table can be downloaded as a CSV file at any time. Mounted at /api/ax/admin.
const router: IRouter = Router();
const admin = requirePerm("ax.admin");

const TABLES: Record<string, string> = {
  orders: "SELECT * FROM ax_orders ORDER BY id", order_lines: "SELECT * FROM ax_order_lines ORDER BY id", jobs: "SELECT * FROM ax_jobs ORDER BY id", runs: "SELECT * FROM ax_runs ORDER BY id",
  stops: "SELECT * FROM ax_stops ORDER BY id", output: "SELECT * FROM ax_output ORDER BY id", rejects: "SELECT * FROM ax_rejects ORDER BY id", waste: "SELECT * FROM ax_waste ORDER BY id",
  units: "SELECT * FROM ax_units ORDER BY id", dispatches: "SELECT * FROM ax_dispatches ORDER BY id", dispatch_lines: "SELECT * FROM ax_dispatch_lines ORDER BY id", stock_places: "SELECT * FROM ax_warehouses ORDER BY sort", stock_moves: "SELECT * FROM ax_stock_moves ORDER BY id", changeovers: "SELECT * FROM ax_changeovers ORDER BY id", materials: "SELECT * FROM ax_materials ORDER BY code", material_lots: "SELECT * FROM ax_mat_lots ORDER BY id",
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
    res.setHeader("Cache-Control", "no-store"); res.setHeader("Content-Type", "text/csv; charset=utf-8"); res.setHeader("Content-Disposition", "attachment; filename=antex-" + req.params.table + "-" + saToday() + ".csv");
    res.send(toCsv(await query(sql)));
  } catch (e) { fail(res, e); }
});
// All of it in one JSON file, for a weekly copy kept on Antex's own computer.
router.get("/export-all.json", admin, async (_req, res) => {
  try {
    res.setHeader("Cache-Control", "no-store");
    const out: Record<string, unknown> = { exportedAt: new Date().toISOString() };
    // every table of the app, named without its ax_ start; PIN and link hashes are of no use to anybody and are left out
    for (const t of await allTables()) out[t.slice(3)] = (await query('SELECT * FROM "' + t + '"')).map(({ pin_hash: _pin, token_hash: _token, badge: _badge, ...row }: any) => row);
    res.setHeader("Content-Disposition", "attachment; filename=antex-all-" + saToday() + ".json"); res.json(out);
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- server backups
// Every ax_ table as one JSON file, gzipped, in AX_BACKUP_DIR (default ./backups). One a night after 02:00 South African time and one on demand; the newest 14 of each kind are kept.
// On Replit the disk may not survive a republish: keep a second copy somewhere else (the Friday browser download, or copy the folder out). scripts/antex/restore-backup.mjs loads a file into an empty database.
const KEEP = 14;
const backupDir = () => path.resolve(process.env.AX_BACKUP_DIR || "./backups");
const allTables = async (): Promise<string[]> => (await query("SELECT tablename FROM pg_tables WHERE schemaname = current_schema() AND tablename LIKE 'ax\\_%' ORDER BY 1")).map((r: any) => r.tablename as string);
const FILE = /^antex-backup-\d{4}-\d{2}-\d{2}-\d{4}-(nightly|manual)\.json\.gz$/;
export async function runBackup(kind: "nightly" | "manual") {
  const dir = backupDir(); await fsp.mkdir(dir, { recursive: true });
  const names = await allTables();
  const tables: Record<string, unknown[]> = {}; let rows = 0;
  for (const t of names) { tables[t] = await query('SELECT * FROM "' + t + '"'); rows += tables[t].length; }
  const sa = new Date(Date.now() + 2 * 3600e3).toISOString(); // South African clock
  const name = "antex-backup-" + sa.slice(0, 10) + "-" + sa.slice(11, 13) + sa.slice(14, 16) + "-" + kind + ".json.gz";
  const buf = gzipSync(JSON.stringify({ app: "antex", version: 1, exportedAt: new Date().toISOString(), tables }));
  await fsp.writeFile(path.join(dir, name + ".tmp"), buf); await fsp.rename(path.join(dir, name + ".tmp"), path.join(dir, name));
  const old = (await fsp.readdir(dir)).filter((f) => FILE.test(f) && f.endsWith("-" + kind + ".json.gz")).sort().reverse().slice(KEEP);
  for (const f of old) await fsp.unlink(path.join(dir, f)).catch(() => undefined);
  return { name, bytes: buf.length, tables: names.length, rows };
}
async function listBackups() {
  const dir = backupDir(); let files: string[] = []; try { files = (await fsp.readdir(dir)).filter((f) => FILE.test(f)); } catch { /* none yet */ }
  const out = []; for (const f of files.sort().reverse()) { const st = await fsp.stat(path.join(dir, f)); out.push({ name: f, bytes: st.size, at: st.mtime.toISOString(), kind: f.includes("-nightly") ? "nightly" : "manual" }); }
  return out;
}
router.get("/backups", admin, async (_req, res) => {
  try { res.json({ dir: backupDir(), keep: KEEP, rows: await listBackups(), note: "Copies are kept on this server's disk. On Replit the disk may not survive a republish, so also keep a copy somewhere else." }); } catch (e) { fail(res, e); }
});
router.post("/backups/run", admin, async (req, res) => {
  try { const r = await runBackup("manual"); await event("backup", actor(req), "Backup made: " + r.name); res.status(201).json(r); } catch (e) { fail(res, e); }
});
// "Does it all add up": the result of the last run, and a button to run it now. It also runs each night after the backup.
const latestBackup = async () => (await listBackups())[0]?.at ?? null;
export const healthNow = async () => saveHealth(await runHealth(await latestBackup()));
router.get("/health", admin, async (_req, res) => { try { res.json((await lastHealth()) ?? (await healthNow())); } catch (e) { fail(res, e); } });
router.post("/health", admin, async (_req, res) => { try { res.json(await healthNow()); } catch (e) { fail(res, e); } });
router.get("/backups/:name", admin, async (req, res) => {
  try {
    const n = String(req.params.name); if (!FILE.test(n)) throw bad("That is not a backup file name.");
    const f = path.join(backupDir(), n); try { await fsp.access(f); } catch { throw missing("Backup file"); }
    res.download(f, n);
  } catch (e) { fail(res, e); }
});
let nightlyTimer: NodeJS.Timeout | null = null;
export function startAxBackupSchedule() {
  if (nightlyTimer || !process.env.DATABASE_URL || process.env.AX_BACKUP_OFF === "1") return;
  const tick = async () => {
    try {
      const sa = new Date(Date.now() + 2 * 3600e3); if (sa.getUTCHours() < 2) return;
      const today = "antex-backup-" + sa.toISOString().slice(0, 10);
      if (!(await listBackups()).some((b) => b.kind === "nightly" && b.name.startsWith(today))) await runBackup("nightly");
      // once a day, after the backup: the check runs even if the backup made earlier today was not followed by one
      const last = await lastHealth();
      if (!last || new Date(last.at.getTime() + 2 * 3600e3).toISOString().slice(0, 10) !== sa.toISOString().slice(0, 10)) await healthNow();
    } catch (e) { console.error("[ax backup] nightly backup failed:", (e as Error).message); }
  };
  nightlyTimer = setInterval(tick, 15 * 60e3); nightlyTimer.unref(); setTimeout(tick, 60e3).unref();
}
startAxBackupSchedule();

// ---------------------------------------------------------------- which departments a signed-in person may plan and change. None = all of them (util.ts assertDept).
router.get("/scopes", admin, async (_req, res) => {
  try { res.json(await query("SELECT user_id AS \"userId\", depts FROM ax_user_scope")); } catch (e) { fail(res, e); }
});
router.put("/scopes/:userId", admin, async (req, res) => {
  try {
    const userId = text(req.params.userId, 80); if (!userId) throw bad("Choose the person.");
    const keys = new Set((await query("SELECT key FROM ax_departments")).map((d: any) => d.key));
    const depts = [...new Set((Array.isArray(req.body?.depts) ? req.body.depts : []).map((d: unknown) => text(d, 30)))] as string[];
    if (depts.some((d) => !keys.has(d))) throw bad("That department does not exist.");
    if (depts.length) await query("INSERT INTO ax_user_scope (user_id, depts) VALUES ($1,$2) ON CONFLICT (user_id) DO UPDATE SET depts = EXCLUDED.depts", [userId, depts]);
    else await query("DELETE FROM ax_user_scope WHERE user_id = $1", [userId]);
    await event("people", actor(req), "Departments for a sign-in set to " + (depts.join(", ") || "all"));
    res.json({ userId, depts });
  } catch (e) { fail(res, e); }
});

// ---------------------------------------------------------------- audit read-back: the history lines, filtered, 50 to a page
router.get("/audit", admin, async (req, res) => {
  try {
    const q = req.query; const page = Math.max(0, int(q.page)); const w: string[] = []; const p: unknown[] = [];
    const add = (sql: string, v: unknown) => { p.push(v); w.push(sql.replaceAll("?", "$" + p.length)); };
    if (text(q.order, 40)) add("(o.no ILIKE ? OR o.po ILIKE ?)", "%" + text(q.order, 40).replace(/[\\%_]/g, "") + "%");
    if (text(q.job, 40)) add("j.no ILIKE ?", "%" + text(q.job, 40).replace(/[\\%_]/g, "") + "%");
    if (text(q.person, 60)) add("e.who ILIKE ?", "%" + text(q.person, 60).replace(/[\\%_]/g, "") + "%");
    if (text(q.kind, 40)) add("e.kind = ?", text(q.kind, 40));
    const rows = await query("SELECT e.id, e.at, e.kind, e.who, e.text, o.no AS \"orderNo\", j.no AS \"jobNo\" FROM ax_events e LEFT JOIN ax_orders o ON o.id = e.order_id LEFT JOIN ax_jobs j ON j.id = e.job_id" + (w.length ? " WHERE " + w.join(" AND ") : "") + " ORDER BY e.id DESC LIMIT 51 OFFSET " + page * 50, p);
    res.json({ rows: rows.slice(0, 50), more: rows.length > 50, page, kinds: (await query("SELECT DISTINCT kind FROM ax_events ORDER BY 1")).map((r: any) => r.kind) });
  } catch (e) { fail(res, e); }
});

export default router;
