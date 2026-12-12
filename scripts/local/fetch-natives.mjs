#!/usr/bin/env node
/**
 * Adds the three native packages the web build needs on this computer, when the workspace overrides have removed them.
 *
 * Why: pnpm-workspace.yaml removes every non-Linux native package (to keep the Replit install small). On Windows or a Mac the web build then
 * stops with "Cannot find module @rollup/rollup-<platform>". This installs the right ones for this machine into node_modules (never
 * into package.json or the lockfile, and node_modules is not committed), at the same versions as the packages already installed.
 *
 *   node scripts/local/fetch-natives.mjs        run once after "pnpm install"; safe to run again, it skips what is there
 *
 * Covers: rollup, lightningcss and @tailwindcss/oxide. esbuild fetches its own binary the first time it runs.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const store = path.join(root, "node_modules", ".pnpm");
if (!fs.existsSync(store)) { console.error("Run pnpm install first (npx -y pnpm@10 install --frozen-lockfile)."); process.exit(1); }

const SUFFIX = {
  "win32-x64": "win32-x64-msvc", "win32-arm64": "win32-arm64-msvc",
  "darwin-arm64": "darwin-arm64", "darwin-x64": "darwin-x64",
  "linux-x64": "linux-x64-gnu", "linux-arm64": "linux-arm64-gnu",
};
const suffix = SUFFIX[process.platform + "-" + process.arch];
if (!suffix) { console.error("No native package mapping for " + process.platform + "-" + process.arch + ". Add it to SUFFIX in this file."); process.exit(1); }

// [folder prefix in node_modules/.pnpm, name of the native package for this machine]
const TARGETS = [
  ["rollup@", "@rollup/rollup-" + suffix],
  ["lightningcss@", "lightningcss-" + suffix],
  ["@tailwindcss+oxide@", "@tailwindcss/oxide-" + suffix],
];

let failed = false;
for (const [prefix, native] of TARGETS) {
  const dir = fs.readdirSync(store).find((d) => d.startsWith(prefix) && /^\d/.test(d.slice(prefix.length)));
  if (!dir) { console.log("skip  " + native + " (no " + prefix + " in the store)"); continue; }
  const version = dir.slice(prefix.length).split("_")[0];
  const dest = path.join(store, dir, "node_modules", ...native.split("/"));
  if (fs.existsSync(path.join(dest, "package.json"))) { console.log("have  " + native + "@" + version); continue; }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bma-native-"));
  const r = spawnSync("npm", ["install", native + "@" + version, "--prefix", tmp, "--no-save", "--ignore-scripts", "--no-audit", "--no-fund", "--loglevel=error"], { shell: process.platform === "win32", encoding: "utf8" });
  const from = path.join(tmp, "node_modules", ...native.split("/"));
  if (r.status !== 0 || !fs.existsSync(from)) { console.error("FAIL  " + native + "@" + version + "\n" + (r.stderr || r.stdout || "")); failed = true; continue; }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(from, dest, { recursive: true });
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log("added " + native + "@" + version);
}
process.exit(failed ? 1 : 0);
