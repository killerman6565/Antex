// One home for each fact: every route that can change a fact is listed here, so a second editor cannot creep back in. And every change in Settings is written to the history.
// AX_API=http://127.0.0.1:PORT AX_THROWAWAY=1 node scripts/antex/check-homes.mjs   (a throwaway database)
import { readFileSync, readdirSync } from "node:fs";
const dir = new URL("../../artifacts/api-server/src/ax/", import.meta.url);
const check = (name, good, seen = "") => { console.log((good ? "ok   " : "FAIL ") + name + (seen ? " (" + seen + ")" : "")); };

// fact: the tables it lives in, and the only places that may write it. Loading start-up data and sample data is not editing.
const LOADERS = ["seed.ts", "sample.ts", "sampleExtra.ts", "sampleFactory.ts"];
const HOMES = {
  "Product figures (weight, speed, price, packaging, unit, made from)": { tables: ["ax_products"], home: "Settings, Products", writers: ["sage.ts (top)", "masters.ts post /products", "masters.ts post /products/:code/rate", "masters.ts post /products/bulk", "masters.ts put /products/:code", "imports.ts post /", "imports.ts post /:id/undo", "floor.ts post /jobs/:id/setup"] },
  "Recipe (yarn per 100 m)": { tables: ["ax_bom"], home: "Stores, Recipes", writers: ["materials.ts put /recipes/:code", "materials.ts post /recipes/import", "imports.ts setRecipe"] },
  "Yarn price": { tables: ["ax_material_prices"], home: "Costing, Prices", writers: ["costing.ts put /prices/:code", "imports.ts post /", "imports.ts post /:id/undo", "materials.ts receiveLot"] },
  "Reasons": { tables: ["ax_reasons", "ax_reason_tags"], home: "Settings, Reasons", writers: ["masters.ts post /reasons", "masters.ts put /reasons/:id"] },
  "Settings": { tables: ["ax_settings"], home: "Settings, General", writers: ["util.ts setSetting"] },
  "Targets": { tables: ["ax_targets"], home: "Settings, Targets", writers: ["targetsPage.ts put /"] },
};
const writes = []; // { table, at }
for (const file of readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".check.ts") && !LOADERS.includes(f))) {
  const s = readFileSync(new URL(file, dir), "utf8");
  const marks = [...s.matchAll(/router\.(get|post|put|delete)\("([^"]+)"|^(?:export )?(?:async )?function (\w+)|^(?:export )?const (\w+) = (?:async )?\(/gm)].map((m) => ({ i: m.index, at: m[1] ? m[1] + " " + m[2] : m[3] || m[4] }));
  for (const m of s.matchAll(/(?:INSERT INTO|UPDATE|DELETE FROM)\s+(ax_\w+)\b/g)) writes.push({ table: m[1], at: file + " " + (marks.filter((k) => k.i < m.index).pop()?.at || "(top)") });
}
for (const [fact, h] of Object.entries(HOMES)) {
  const found = [...new Set(writes.filter((w) => h.tables.includes(w.table)).map((w) => w.at))];
  const extra = found.filter((a) => !h.writers.includes(a));
  check(fact + " has one home: " + h.home, found.length > 0 && !extra.length, extra.length ? "also written by " + extra.join(", ") : found.length + " write routes");
}
const sage = [...readFileSync(new URL("sage.ts", dir), "utf8").matchAll(/UPDATE ax_\w+ SET ([^"]+?) WHERE/g)].map((m) => m[1]);
check("the Sage match writes nothing but the Sage code", sage.length === 2 && sage.every((x) => /^sage_code = \$2(, updated_at = now\(\))?$/.test(x)), sage.join(" | "));
// a setting is changed through one route, which logs it
const callers = readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".check.ts") && !LOADERS.includes(f) && f !== "util.ts").flatMap((f) => (/setSetting\(/.test(readFileSync(new URL(f, dir), "utf8")) ? [f] : []));
check("only Settings saves a setting", callers.join() === "masters.ts", callers.join());

const B = (process.env.AX_API || "http://127.0.0.1:8091") + "/api/ax";
if (!process.env.AX_THROWAWAY) { console.log("FAIL run this only against a throwaway database (AX_THROWAWAY=1)"); process.exit(1); }
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j }; };
const history = async () => JSON.stringify((await call("GET", "/admin/audit?kind=settings")).j.rows || []);
const lk = (await call("GET", "/lookups")).j;
const code = (await call("GET", "/products?limit=1")).j.rows[0].code, enc = encodeURIComponent;
await call("PUT", "/settings/packLeadDays", { value: 3 });
check("a changed setting is in the history with old and new", /Setting packLeadDays: 1 to 3/.test(await history()), "");
await call("PUT", "/products/" + enc(code), { pricePerM: 12.34 });
check("a changed price is in the history", (await history()).includes("price per m nothing to 12.34") || /price per m [^"]* to 12.34/.test(await history()));
await call("PUT", "/machines/" + enc(lk.machines[0].code), { heads: 7 });
check("a changed machine is in the history", /Machine [^:]*: heads \d+ to 7/.test(await history()));
const reason = (await call("GET", "/reasons")).j.find((r) => r.kind === "stop");
await call("PUT", "/reasons/" + reason.id, { planned: !reason.planned });
check("a stop can be marked planned in Settings, and it is logged", (await call("GET", "/reasons")).j.find((r) => r.id === reason.id).planned === !reason.planned && /Reason \d+: planned/.test(await history()));
check("the second reason editor is gone", (await call("PUT", "/care/reasons/" + reason.id, { planned: true })).s === 404);
check("the second recipe editor is gone", (await call("PUT", "/products/" + enc(code) + "/bom", { lines: [] })).s === 404);
