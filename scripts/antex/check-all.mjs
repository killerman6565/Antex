#!/usr/bin/env node
// Every Antex check, in one command. Builds the API, seeds one throwaway database, gives each check its own copy of it and its own API, runs them side by side and drops the lot.
//
//   node scripts/antex/check-all.mjs                 everything
//   node scripts/antex/check-all.mjs orders flow     only these API checks (names after "check-")
//   node scripts/antex/check-all.mjs --no-build --no-static
//
// AX_BASE_DB names an existing database to start every check from, in place of an empty one, to prove the program still runs on an older database.
// AX_DB_SERVER is a Postgres URL with the right to create databases (default: postgres://postgres:postgres@127.0.0.1:54340/postgres). Only databases named ax_check_* are made or dropped.
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const api = path.join(root, "artifacts", "api-server");
const pg = createRequire(path.join(api, "package.json"))("pg");
const server = process.env.AX_DB_SERVER || "postgres://postgres:postgres@127.0.0.1:54340/postgres";
const urlFor = (db) => { const u = new URL(server); u.pathname = "/" + db; return u.toString(); };
const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const only = args.filter((a) => !a.startsWith("--"));
const tag = "ax_check_" + process.pid;
const work = mkdtempSync(path.join(tmpdir(), "ax-check-"));
const dist = path.join(api, "dist-check");
const started = Date.now();
const results = [];
const children = new Set();
const databases = new Set();

const run = (cmd, argv, opts = {}) => new Promise((resolve) => {
  const p = spawn(cmd, argv, { cwd: root, ...opts, env: { ...process.env, ...(opts.env || {}) } });
  children.add(p);
  let out = "";
  p.stdout.on("data", (d) => (out += d));
  p.stderr.on("data", (d) => (out += d));
  const timer = setTimeout(() => p.kill("SIGKILL"), opts.timeout || 240000);
  p.on("close", (code) => { clearTimeout(timer); children.delete(p); resolve({ code, out }); });
});
const record = (name, ok, detail = "", seconds = 0) => { results.push({ name, ok, detail }); console.log((ok ? "ok    " : "FAIL  ") + name + (seconds ? "  " + seconds + "s" : "") + (detail ? "  " + detail : "")); };
const secs = (t) => Math.round((Date.now() - t) / 1000);

async function sql(statement) {
  const c = new pg.Client({ connectionString: server });
  await c.connect();
  try { return await c.query(statement); } finally { await c.end(); }
}
async function createDb(name, template) { await sql(`CREATE DATABASE ${name}${template ? " TEMPLATE " + template : ""}`); databases.add(name); }
async function dropDb(name) { await sql(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`).catch(() => undefined); databases.delete(name); }

let nextPort = 8300 + (process.pid % 200) * 3;
async function startApi(db, extra = {}) {
  const port = nextPort++;
  const p = spawn(process.execPath, [path.join(dist, "index.mjs")], { cwd: api, env: { ...process.env, PORT: String(port), DATABASE_URL: urlFor(db), DEMO_MODE: "1", AX_BACKUP_DIR: path.join(work, db), ...extra } });
  children.add(p);
  let log = "";
  p.stdout.on("data", (d) => (log = (log + d).slice(-20000)));
  p.stderr.on("data", (d) => (log = (log + d).slice(-20000)));
  p.on("close", () => children.delete(p));
  const base = "http://127.0.0.1:" + port;
  const stop = () => new Promise((done) => { if (p.exitCode !== null) return done(); p.on("close", () => done()); p.kill("SIGTERM"); setTimeout(() => p.kill("SIGKILL"), 4000).unref(); });
  for (let i = 0; i < 240; i++) {
    if (p.exitCode !== null) break;
    try {
      const h = await (await fetch(base + "/api/healthz")).json();
      if (h.startupError) break;
      if (h.ready) return { base, stop, log: () => log };
    } catch { /* not listening yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  await stop();
  throw new Error("The API did not start:\n" + log.split("\n").filter((l) => /error|Error|fail/.test(l)).slice(-8).join("\n"));
}

async function staticChecks() {
  const tsx = path.join(api, "node_modules", "tsx", "dist", "cli.mjs");
  const calc = path.join(root, "lib", "production-calc");
  const tests = readdirSync(path.join(calc, "test")).filter((f) => f.endsWith(".test.ts")).map((f) => path.join("test", f));
  const jobs = [
    ["sums (production-calc tests)", () => run(process.execPath, [tsx, "--test", ...tests], { cwd: calc })],
    ["small checks (*.check.ts)", () => run(process.execPath, ["scripts/run-checks.mjs"])],
    ["types (no new errors)", () => run(process.execPath, ["scripts/tc-diff.mjs"], { timeout: 420000 })],
  ];
  await Promise.all(jobs.map(async ([name, fn]) => { const t = Date.now(); const r = await fn(); record(name, r.code === 0, r.code === 0 ? "" : r.out.split("\n").filter((l) => /NEW|FAIL|not ok|rror/.test(l)).slice(0, 8).join(" | ").slice(0, 900), secs(t)); }));
}

async function apiChecks() {
  const dir = path.join(root, "scripts", "antex");
  const all = readdirSync(dir).filter((f) => /^check-.*\.mjs$/.test(f) && f !== "check-all.mjs").map((f) => f.slice(6, -4));
  const names = only.length ? all.filter((n) => only.includes(n)) : all;
  const fixedFile = path.join(dir, "fixed-findings.txt");
  const fixed = existsSync(fixedFile) ? readFileSync(fixedFile, "utf8").split(/\s+/).filter((x) => /^F\d\d$/.test(x)) : [];
  const base = tag + "_base";
  const t0 = Date.now();
  await createDb(base, process.env.AX_BASE_DB);
  const seeder = await startApi(base);
  // "ready" comes before the one-off start-up work, so wait for the sample itself
  let loaded = { loaded: false };
  for (let n = 0; n < 240 && !loaded.loaded; n++) { loaded = await (await fetch(seeder.base + "/api/ax/admin/sample/status")).json(); if (!loaded.loaded) await new Promise((r) => setTimeout(r, 500)); }
  await new Promise((r) => setTimeout(r, 1500)); // the rest of the one-off start-up work
  await seeder.stop();
  record("throwaway database seeded", !!loaded.loaded, loaded.loaded ? loaded.orders + " sample orders" : "sample data did not load", secs(t0));
  const jobs = names.map((n) => ({ name: "check-" + n, argv: [path.join(dir, "check-" + n + ".mjs")] }));
  if (fixed.length && !only.length) jobs.push({ name: "fixed faults stay fixed (" + fixed.length + ")", argv: [path.join(dir, "repeat-findings.mjs"), ...fixed], extraApi: { AX_AUTO_SAMPLE: "0" } });
  let i = 0, k = 0;
  const worker = async () => {
    while (i < jobs.length) {
      const job = jobs[i++]; const db = tag + "_" + k++; const t = Date.now();
      let server_ = null;
      try {
        await createDb(db, base);
        server_ = await startApi(db, job.extraApi);
        const r = await run(process.execPath, job.argv, { env: { AX_API: server_.base, DATABASE_URL: urlFor(db), AX_THROWAWAY: "1" } });
        const bad = r.out.split("\n").filter((l) => /^(FAIL|STILL THERE|CANNOT SAY)/.test(l));
        const passed = r.out.split("\n").filter((l) => /^(ok|GONE)/.test(l)).length;
        const ok = r.code === 0 && !bad.length && passed > 0;
        record(job.name, ok, ok ? passed + " ok" : (bad.length ? bad.slice(0, 6).join(" | ") : "exit " + r.code + ": " + r.out.slice(-600)).slice(0, 900), secs(t));
      } catch (e) {
        record(job.name, false, String(e.message || e).slice(0, 900), secs(t));
      } finally {
        if (server_) await server_.stop();
        await dropDb(db);
      }
    }
  };
  // the speed check times things, so it waits for the others and runs alone
  const alone = jobs.splice(jobs.findIndex((j) => j.name === "check-volume"), jobs.some((j) => j.name === "check-volume") ? 1 : 0);
  await Promise.all([worker(), worker(), worker(), worker()]);
  if (alone.length) { jobs.push(...alone); await worker(); }
  await dropDb(base);
}

async function cleanUp() {
  for (const p of children) p.kill("SIGKILL");
  for (const d of [...databases]) await dropDb(d);
  rmSync(work, { recursive: true, force: true });
}
process.on("SIGINT", () => cleanUp().then(() => process.exit(130)));
process.on("SIGTERM", () => cleanUp().then(() => process.exit(143)));

try {
  if (!flags.has("--no-build") || !existsSync(path.join(dist, "index.mjs"))) {
    const t = Date.now();
    const libs = spawnSync(process.execPath, [path.join(root, "node_modules", "typescript", "lib", "tsc.js"), "--build"], { cwd: root, encoding: "utf8" });
    record("shared libraries compile", libs.status === 0, libs.status === 0 ? "" : libs.stdout.slice(0, 600), secs(t));
    const t2 = Date.now();
    const b = await run(process.execPath, ["build.mjs"], { cwd: api, env: { DIST_DIR: "dist-check" } });
    record("API builds", b.code === 0, b.code === 0 ? "" : b.out.slice(-800), secs(t2));
    if (b.code !== 0) throw new Error("build failed");
    // what a normal start reads: everything built except the product masters (only a first start reads them) and the log workers
    const read = [path.join(dist, "index.mjs"), ...readdirSync(path.join(dist, "chunks")).filter((f) => f.endsWith(".mjs") && !f.startsWith("seed-")).map((f) => path.join(dist, "chunks", f))].reduce((n, f) => n + statSync(f).size, 0);
    record("server stays under 2 MB", read < 2 * 1024 * 1024, Math.round(read / 1024) + " kB");
  }
  await Promise.all([apiChecks(), flags.has("--no-static") || only.length ? Promise.resolve() : staticChecks()]);
} catch (e) {
  record("check-all itself", false, String(e.message || e).slice(0, 900));
} finally {
  await cleanUp();
}
const failed = results.filter((r) => !r.ok);
console.log("\n" + (failed.length ? failed.length + " FAILED" : "all green") + " in " + secs(started) + "s (" + results.length + " gates)");
process.exit(failed.length ? 1 : 0);
