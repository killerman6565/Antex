import { Router, type IRouter } from "express";
import { createGzip } from "node:zlib";
import { createWriteStream, createReadStream, promises as fsp } from "node:fs";
import { once as onceEvent } from "node:events";
import os from "node:os";
import path from "node:path";
import type { PoolClient } from "pg";
import { getPool, query } from "../lib/pg";
import { requireAdmin } from "../lib/authorization";
import { audit } from "../lib/audit";
import { backupSettings } from "../lib/backupSettings";
import { objectStorageClient } from "../lib/objectStorage";
import { logger } from "../lib/logger";
import { text, fail, bad, missing } from "../lib/httpUtil";

// Backups (mounted at /api/backup). A backup is one compressed file holding every table of the database, one row a line, in an order that a restore can follow (tables other tables point to come first).
// Taken from one consistent snapshot of the database, so it does not matter that people are working while it runs. Made every Friday evening (South African time) and on demand; the last few are kept.
// Where it goes: the app's private object storage when that is set up (PRIVATE_OBJECT_DIR), otherwise a folder on the server (BACKUP_DIR), which does not survive a redeploy: download it.
// It does not hold uploaded photos and documents (they are in object storage already). Restore with scripts/restore-backup.mjs.
// The Antex nightly backup (ax/admin.ts) holds the Antex tables only; this one is the whole database, sign-in roles and audit trail included.
const router: IRouter = Router();
router.use(requireAdmin);
const SKIP = new Set(["idempotency_keys", "schema_migrations"]);
const localDir = () => process.env.BACKUP_DIR || path.join(process.cwd(), "data", "backups");
const storageDir = () => { const d = process.env.PRIVATE_OBJECT_DIR || ""; return d ? d.replace(/\/$/, "") + "/backups" : ""; };
const parts = (p: string) => { const m = /^\/?([^/]+)\/(.+)$/.exec(p); if (!m) throw new Error("PRIVATE_OBJECT_DIR is not a bucket path"); return { bucket: m[1], prefix: m[2] }; };

// Tables in the order they can be loaded: a table that others point to (foreign keys) comes before them.
async function orderedTables(q: (t: string, p?: unknown[]) => Promise<any>): Promise<string[]> {
  const names: string[] = (await q("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename")).rows.map((r: any) => r.tablename).filter((n: string) => !SKIP.has(n));
  const fk = (await q("SELECT c.conrelid::regclass::text AS child, c.confrelid::regclass::text AS parent FROM pg_constraint c WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace")).rows;
  const deps = new Map<string, Set<string>>(names.map((n) => [n, new Set<string>()]));
  for (const f of fk) { const c = String(f.child).replace(/"/g, "").replace(/^public\./, ""), p = String(f.parent).replace(/"/g, "").replace(/^public\./, ""); if (c !== p && deps.has(c) && deps.has(p)) deps.get(c)!.add(p); }
  const out: string[] = []; const left = new Set(names);
  while (left.size) { const ready = [...left].filter((n) => [...deps.get(n)!].every((d) => !left.has(d))).sort(); if (!ready.length) { out.push(...[...left].sort()); break; } for (const r of ready) { out.push(r); left.delete(r); } }
  return out;
}

// The definition of every table (columns, types, defaults, keys), so a restore into a database that has not yet made a table (some modules make theirs the first time they are used) can make it. Indexes and foreign keys are left out: the app adds them when it starts.
async function definitions(q: (t: string, p?: unknown[]) => Promise<any>, tables: string[]): Promise<Record<string, string>> {
  const cols = (await q("SELECT c.relname AS t, a.attname AS col, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS nn, pg_get_expr(d.adbin, d.adrelid) AS def FROM pg_class c JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace ORDER BY c.relname, a.attnum")).rows;
  const keys = (await q("SELECT conrelid::regclass::text AS t, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE contype IN ('p','u') AND connamespace = 'public'::regnamespace")).rows;
  const out: Record<string, string> = {};
  for (const t of tables) {
    const mine = cols.filter((c: any) => c.t === t).map((c: any) => {
      const serial = c.def && /^nextval\(/.test(c.def); const type = serial ? (c.type === "bigint" ? "BIGSERIAL" : "SERIAL") : c.type;
      return '"' + c.col + '" ' + type + (c.nn && !serial ? " NOT NULL" : "") + (!serial && c.def ? " DEFAULT " + c.def : "");
    });
    const ks = keys.filter((k: any) => String(k.t).replace(/"/g, "").replace(/^public\./, "") === t).map((k: any) => k.def);
    out[t] = 'CREATE TABLE IF NOT EXISTS "' + t + '" (' + mine.concat(ks).join(", ") + ")";
  }
  return out;
}

let running = false;
export async function runBackup(kind: "weekly" | "manual", by: string): Promise<number> {
  if (running) throw Object.assign(new Error("A backup is already running."), { status: 409 });
  running = true;
  let id: number; let client: PoolClient;
  try {
    // If the table insert or the connection fails here, "running" must not stay true, or every later backup says one is already running until the server restarts.
    id = Number((await query("INSERT INTO backups (kind, by_user) VALUES ($1,$2) RETURNING id", [kind, by]))[0].id);
    client = await getPool().connect();
  } catch (e) { running = false; throw e; }
  const stamp = new Date(Date.now() + 2 * 3600e3).toISOString().replace(/[-:]/g, "").slice(0, 13).replace("T", "-");
  const fileName = "bma-backup-" + stamp + "-" + id + ".ndjson.gz"; const tmp = path.join(os.tmpdir(), fileName);
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const tables = await orderedTables((t, p) => client.query(t, p as any[]));
    const migrations = (await client.query("SELECT id FROM schema_migrations ORDER BY id")).rows.map((r: any) => r.id);
    const gz = createGzip({ level: 6 }); const out = createWriteStream(tmp); gz.pipe(out);
    // A write error on the temp file (disk full) is an event with no listener unless one is added, and that would stop the whole server. It fails this backup only.
    const outFailed = new Promise<never>((_, reject) => { out.on("error", reject); gz.on("error", reject); });
    outFailed.catch(() => undefined);
    const drain = () => Promise.race([onceEvent(gz, "drain"), outFailed]);
    const put = async (obj: unknown) => { if (!gz.write(JSON.stringify(obj) + "\n")) await drain(); };
    await put({ manifest: { app: "BMA", format: 1, createdAt: new Date().toISOString(), tables, migrations, ddl: await definitions((t, p) => client.query(t, p as any[]), tables) } });
    let rows = 0;
    for (const t of tables) {
      const cur = "c_" + t.replace(/[^a-z0-9_]/gi, "_").slice(0, 40);
      await client.query(`DECLARE ${cur} NO SCROLL CURSOR FOR SELECT row_to_json(x)::text AS j FROM "${t}" x`);
      let n = 0;
      for (;;) { const r = await client.query(`FETCH 2000 FROM ${cur}`); if (!r.rows.length) break; for (const row of r.rows) { if (!gz.write('{"t":"' + t + '","r":' + row.j + "}\n")) await drain(); } n += r.rows.length; }
      await client.query(`CLOSE ${cur}`); rows += n; await put({ done: t, rows: n });
    }
    await put({ end: { tables: tables.length, rows } });
    gz.end(); await Promise.race([onceEvent(out, "finish"), outFailed]);
    await client.query("COMMIT");
    const bytes = (await fsp.stat(tmp)).size; let location = "";
    if (storageDir()) { const { bucket, prefix } = parts(storageDir()); await objectStorageClient.bucket(bucket).upload(tmp, { destination: prefix + "/" + fileName, resumable: false }); location = "storage"; await fsp.rm(tmp, { force: true }); }
    else { await fsp.mkdir(localDir(), { recursive: true }); await fsp.copyFile(tmp, path.join(localDir(), fileName)); await fsp.rm(tmp, { force: true }); location = "server"; }
    await query("UPDATE backups SET status = 'ok', finished_at = now(), file_name = $2, location = $3, bytes = $4, tables = $5, rows = $6 WHERE id = $1", [id, fileName, location, bytes, tables.length, rows]);
    await prune().catch((e) => logger.warn({ err: e }, "Backup pruning failed"));
    logger.info({ id, bytes, tables: tables.length, rows, location }, "Backup finished");
    return id;
  } catch (e: any) {
    try { await client.query("ROLLBACK"); } catch { /* already closed */ }
    await fsp.rm(tmp, { force: true }).catch(() => undefined);
    await query("UPDATE backups SET status = 'failed', finished_at = now(), error = $2 WHERE id = $1", [id, String(e && e.message || e).slice(0, 300)]).catch(() => undefined);
    logger.error({ err: e, id }, "Backup failed"); throw e;
  } finally { client.release(); running = false; }
}

// Keep the last N weekly backups, and the last 3 made by hand.
async function prune() {
  const { keep } = await backupSettings();
  const rows = await query("SELECT id, kind, file_name, location FROM backups WHERE status = 'ok' ORDER BY id DESC");
  const seen = { weekly: 0, manual: 0 } as Record<string, number>; const limit = { weekly: keep, manual: 3 } as Record<string, number>;
  for (const r of rows) {
    seen[r.kind] = (seen[r.kind] || 0) + 1; if (seen[r.kind] <= (limit[r.kind] || 3)) continue;
    try { if (r.location === "storage" && storageDir()) { const { bucket, prefix } = parts(storageDir()); await objectStorageClient.bucket(bucket).file(prefix + "/" + r.file_name).delete({ ignoreNotFound: true } as any); } else await fsp.rm(path.join(localDir(), r.file_name), { force: true }); } catch { /* leave the file, still drop the record below */ }
    await query("UPDATE backups SET status = 'removed' WHERE id = $1", [r.id]);
  }
}

// When a weekly backup is due. Two reasons, so a sleeping server cannot cause a missed week (the app runs on autoscale, and a timer in a sleeping server never fires):
//   "friday"   it is Friday from 18:00 South African time and no weekly backup has been started today.
//   "catchup"  no backup of any kind (weekly or by hand) has been started in the last 7 days: the next time the server is awake it makes the one that was missed.
// A backup that failed in the last 6 hours is not retried at once, so a fault cannot make one every half hour.
export async function backupDue(now: number = Date.now()): Promise<"friday" | "catchup" | null> {
  const sa = new Date(now + 2 * 3600e3);
  const at = new Date(now).toISOString();
  if ((await query("SELECT 1 FROM backups WHERE status = 'failed' AND started_at >= $1::timestamptz - interval '6 hours'", [at])).length) return null;
  if (sa.getUTCDay() === 5 && sa.getUTCHours() >= 18) {
    const dayStart = new Date(Date.UTC(sa.getUTCFullYear(), sa.getUTCMonth(), sa.getUTCDate()) - 2 * 3600e3).toISOString();
    if ((await query("SELECT 1 FROM backups WHERE kind = 'weekly' AND status IN ('ok','running') AND started_at >= $1", [dayStart])).length) return null;
    return "friday";
  }
  const recent = await query("SELECT 1 FROM backups WHERE status IN ('ok','running') AND started_at >= $1::timestamptz - interval '7 days'", [at]);
  return recent.length ? null : "catchup";
}

// Checked every half hour and a minute after start-up. One server only (an advisory lock), so two running copies never make two.
export function startBackupSchedule(): void {
  // A backup row left at "running" by a server that was stopped mid-backup would block that week's retry for ever: after two hours it is marked failed.
  query("UPDATE backups SET status = 'failed', finished_at = now(), error = 'Interrupted: the server stopped during the backup' WHERE status = 'running' AND started_at < now() - interval '2 hours'").catch(() => undefined);
  const tick = async () => {
    try {
      if (!(await backupSettings()).weekly) return;
      const why = await backupDue();
      if (!why) return;
      const lock = await getPool().connect();
      try { if (!(await lock.query("SELECT pg_try_advisory_lock(7420011) AS ok")).rows[0].ok) return; try { await runBackup("weekly", why === "catchup" ? "Weekly schedule (catch-up)" : "Weekly schedule"); } finally { await lock.query("SELECT pg_advisory_unlock(7420011)"); } } finally { lock.release(); }
    } catch (e) { logger.error({ err: e }, "Weekly backup did not run"); }
  };
  const t = setInterval(tick, 30 * 60_000); t.unref?.(); setTimeout(tick, 60_000).unref?.();
}

router.get("/list", async (_req, res) => {
  try {
    const rows = await query("SELECT * FROM backups WHERE status <> 'removed' ORDER BY id DESC LIMIT 30");
    const last = rows.find((r: any) => r.status === "ok"); const days = last ? Math.floor((Date.now() - new Date(last.finished_at).getTime()) / 864e5) : null;
    res.json({ storage: storageDir() ? "Private object storage" : "A folder on the server (not kept across a redeploy: download backups)", weekly: (await backupSettings()).weekly, lastOkDaysAgo: days, stale: days === null || days > 8, running,
      rows: rows.map((r: any) => ({ id: Number(r.id), kind: r.kind, startedAt: r.started_at, finishedAt: r.finished_at, status: r.status, fileName: r.file_name, location: r.location, bytes: Number(r.bytes), tables: r.tables, rows: Number(r.rows), error: r.error, by: r.by_user })) });
  } catch (e) { fail(res, e); }
});
router.post("/run", async (req, res) => {
  try { if (running) throw Object.assign(bad("A backup is already running."), { status: 409 }); const by = text(req.body && req.body.by, 80) || "Administrator"; runBackup("manual", by).catch(() => undefined); await audit(req, "create", "backup", "manual"); res.status(202).json({ started: true }); } catch (e) { fail(res, e); }
});
router.get("/:id/download", async (req, res) => {
  try {
    const b = (await query("SELECT * FROM backups WHERE id = $1 AND status = 'ok'", [Number(req.params.id)]))[0]; if (!b) throw missing("Backup");
    res.setHeader("Content-Type", "application/gzip"); res.setHeader("Content-Disposition", 'attachment; filename="' + b.file_name + '"'); res.setHeader("Cache-Control", "no-store");
    await audit(req, "download", "backup", String(b.id));
    if (b.location === "storage" && storageDir()) { const { bucket, prefix } = parts(storageDir()); objectStorageClient.bucket(bucket).file(prefix + "/" + b.file_name).createReadStream().on("error", () => res.destroy()).pipe(res); }
    else createReadStream(path.join(localDir(), b.file_name)).on("error", () => { if (!res.headersSent) res.status(404).end(); else res.destroy(); }).pipe(res);
  } catch (e) { fail(res, e); }
});
export default router;
