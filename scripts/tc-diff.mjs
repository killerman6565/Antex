#!/usr/bin/env node
/**
 * Type check that reports only NEW errors.
 *
 * The code base already has type errors that the Replit build tolerates (the API and web typechecks do not pass clean), so
 * "pnpm typecheck" cannot be used as a gate. This runs tsc for the API and the web app, drops line and column numbers (they move
 * when a file is edited), and compares with scripts/typecheck-baseline.json.
 *
 *   node scripts/tc-diff.mjs            compare with the baseline; exit 1 if there are new errors
 *   node scripts/tc-diff.mjs --update   rewrite the baseline (do this only when errors were fixed, never to hide new ones)
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tsc = path.join(root, "node_modules", "typescript", "lib", "tsc.js");
const projects = { api: "artifacts/api-server/tsconfig.json", web: "artifacts/fabric-wms/tsconfig.json" };
const baselineFile = path.join(root, "scripts", "typecheck-baseline.json");

// TypeScript prints the members of an object type in an order that can change when an unrelated file changes, which made the same old error look new.
// Sorting the members (innermost braces first) gives one form for one type.
function normalise(msg) {
  const held = [];
  let out = msg, m;
  while ((m = out.match(/\{([^{}]*)\}/))) {
    const parts = m[1].split(";").map((x) => x.trim()).filter(Boolean).sort();
    held.push("{ " + parts.join("; ") + " }");
    out = out.slice(0, m.index) + "\u0001" + (held.length - 1) + "\u0002" + out.slice(m.index + m[0].length);
  }
  while (/\u0001\d+\u0002/.test(out)) out = out.replace(/\u0001(\d+)\u0002/g, (_, i) => held[Number(i)]);
  return out;
}

function errorsFor(tsconfig) {
  const r = spawnSync(process.execPath, [tsc, "-p", path.join(root, tsconfig), "--noEmit", "--pretty", "false", "--noErrorTruncation"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const out = (r.stdout || "") + (r.stderr || "");
  const counts = {};
  for (const line of out.split(/\r?\n/)) {
    const m = line.match(/^(.+?)\(\d+,\d+\): error (TS\d+): (.*)$/);
    if (!m) continue;
    const key = m[1].split(String.fromCharCode(92)).join("/") + " | " + m[2] + " | " + normalise(m[3].trim());
    counts[key] = (counts[key] || 0) + 1;
  }
  return counts;
}

// The shared libraries (lib/*) have to be compiled first or the API and web checks cannot see their types. tsc --build does only what is out of date.
spawnSync(process.execPath, [tsc, "--build"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

const now = {};
for (const [name, cfg] of Object.entries(projects)) now[name] = errorsFor(cfg);

if (process.argv.includes("--update")) {
  fs.writeFileSync(baselineFile, JSON.stringify(now, null, 1) + "\n");
  for (const n of Object.keys(now)) console.log(n + ": " + Object.values(now[n]).reduce((a, b) => a + b, 0) + " errors recorded");
  process.exit(0);
}

const base = JSON.parse(fs.readFileSync(baselineFile, "utf8"));
let bad = 0;
for (const name of Object.keys(projects)) {
  const total = Object.values(now[name]).reduce((a, b) => a + b, 0);
  const before = Object.values(base[name] || {}).reduce((a, b) => a + b, 0);
  console.log(name + ": " + total + " errors (baseline " + before + ")");
  for (const [k, c] of Object.entries(now[name])) {
    const extra = c - ((base[name] || {})[k] || 0);
    if (extra > 0) { bad += extra; console.log("  NEW x" + extra + "  " + k); }
  }
  for (const [k, c] of Object.entries(base[name] || {})) {
    const gone = c - (now[name][k] || 0);
    if (gone > 0) console.log("  fixed x" + gone + "  " + k);
  }
}
console.log(bad ? bad + " new error(s)." : "No new errors.");
process.exit(bad ? 1 : 0);
