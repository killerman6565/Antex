#!/usr/bin/env node
/**
 * Runs every *.check.ts file in the repo (small checks that need no database) and fails if any of them fails.
 *
 *   node scripts/run-checks.mjs
 *
 * A check file prints PASS or FAIL lines and exits with a non-zero code when something failed. New ones are found by name, so adding
 * a file called something.check.ts is all it takes to put it in CI.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tsx = path.join(root, "artifacts", "api-server", "node_modules", "tsx", "dist", "cli.mjs");
if (!fs.existsSync(tsx)) { console.error("tsx is not installed (run pnpm install first): " + tsx); process.exit(2); }

const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === "dist" || e.name === ".git") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith(".check.ts")) files.push(p);
  }
})(path.join(root, "artifacts"));

let bad = 0;
for (const f of files.sort()) {
  const r = spawnSync(process.execPath, [tsx, f], { cwd: path.join(root, "artifacts", "api-server"), encoding: "utf8", timeout: 120000 });
  const out = (r.stdout || "") + (r.stderr || "");
  const pass = (out.match(/PASS/g) || []).length;
  const fail = (out.match(/FAIL/g) || []).length;
  const ok = r.status === 0 && fail === 0;
  console.log((ok ? "ok    " : "FAILED ") + path.relative(root, f) + "  (" + pass + " pass, " + fail + " fail)");
  if (!ok) { bad++; console.log(out.split(/\r?\n/).filter((l) => /FAIL|rror/.test(l)).slice(0, 12).join("\n")); }
}
console.log(files.length + " check files, " + bad + " failed");
process.exit(bad ? 1 : 0);
