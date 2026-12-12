#!/usr/bin/env node
/**
 * Fails when a page has no help entry of its own. Reads the routes from each module's *Module.tsx and the keys from lib/help.ts and lib/help2.ts.
 *   node scripts/check-help.mjs
 * A page for one record (/orders/:id) needs an entry for /orders/:id. Pages listed in SKIP have none on purpose.
 */
import fs from "node:fs";
import path from "node:path";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "artifacts", "fabric-wms", "src");
const helpText = fs.readFileSync(path.join(root, "lib/help.ts"), "utf8") + fs.readFileSync(path.join(root, "lib/help2.ts"), "utf8");
const keys = new Set([...helpText.matchAll(/^\s*"([a-z]+:[^"]*)":/gm)].map((m) => m[1]));
const SKIP = new Set(["kiosk", "costing", "portal"]); // portal: the customer-facing shell, no factory help
const missing = [];
let routes = 0;
for (const mod of fs.readdirSync(path.join(root, "modules"))) {
  if (SKIP.has(mod)) continue;
  const dir = path.join(root, "modules", mod);
  const file = fs.readdirSync(dir).find((f) => /Module\.tsx$/.test(f));
  if (!file) continue;
  const src = fs.readFileSync(path.join(dir, file), "utf8");
  const key = (src.match(/Layout moduleKey="([a-z]+)"/) || [])[1] || mod;
  for (const m of src.matchAll(/Route path="([^"]*)"(?!><Redirect)/g)) {
    const p = m[1].replace(/:[A-Za-z]+/g, ":id");
    if (p === "/admin/control-panel") continue;
    routes++;
    const k = key + ":" + p;
    // an entry for the page itself, or (for a page of one record) the generic /:id entry written for the list above it
    if (!keys.has(k)) missing.push(k);
  }
  if (!keys.has(key + ":*")) missing.push(key + ":* (the module's general entry)");
}
if (missing.length) { console.log("Pages with no help entry:"); for (const k of missing) console.log("  " + k); process.exit(1); }
console.log("Every one of " + routes + " routes has a help entry.");
