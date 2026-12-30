#!/usr/bin/env node
// Who can reach what, with sign-in switched on. Starts its own copy of the API with DEMO_MODE=0 against a throwaway database, stands in for the sign-in
// service (Clerk) with its own signing key and account list, and tries every Antex route signed out and as each role.
//
//   AX_THROWAWAY=1 DATABASE_URL=... node scripts/antex/check-access.mjs           check, and compare docs/ROLE_ACCESS.md
//   AX_THROWAWAY=1 DATABASE_URL=... node scripts/antex/check-access.mjs --write   also write docs/ROLE_ACCESS.md again
//
// What this does not prove: the sign-in screens themselves, which need real Clerk keys.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { generateKeyPairSync, sign } from "node:crypto";
import http from "node:http";
import { existsSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { axRoutes } from "./lib-routes.mjs";

if (process.env.AX_THROWAWAY !== "1" || !process.env.DATABASE_URL) { console.log("CANNOT SAY  run this against a throwaway database (AX_THROWAWAY=1 and DATABASE_URL), check-all.mjs does"); process.exit(1); }
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const api = path.join(root, "artifacts", "api-server");
const pg = createRequire(path.join(api, "package.json"))("pg");
const dist = ["dist-check", "dist"].map((d) => path.join(api, d, "index.mjs")).find(existsSync);

let failed = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "ok    " : "FAIL  ") + name + (ok || !detail ? "" : "  " + detail)); if (!ok) failed++; };
const some = (list) => list.slice(0, 6).join("; ") + (list.length > 6 ? " and " + (list.length - 6) + " more" : "");

// ---- the stand-in sign-in service
const ROLES = [["admin", "Administrator"], ["management", "Management"], ["planner", "Planner"], ["supervisor", "Supervisor"], ["back_office", "Back office"], ["stores", "Stores"],
  ["warehouse", "Despatch"], ["packer", "Packing"], ["operator", "Tablet"], ["viewer", "Look only"]];
const ISSUER = "https://clerk.example.test";
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const b64 = (x) => Buffer.from(typeof x === "string" ? x : JSON.stringify(x)).toString("base64url");
const token = (sub) => {
  const now = Math.floor(Date.now() / 1000);
  const body = b64({ alg: "RS256", typ: "JWT", kid: "stand-in" }) + "." + b64({ iss: ISSUER, sub, sid: "sess_" + sub, iat: now - 5, nbf: now - 5, exp: now + 3600 });
  return body + "." + sign("RSA-SHA256", Buffer.from(body), privateKey).toString("base64url");
};
const stand = http.createServer((req, res) => {
  const id = /^\/v1\/users\/([^/?]+)/.exec(req.url)?.[1];
  res.setHeader("Content-Type", "application/json");
  if (!id) { res.statusCode = 404; res.end(JSON.stringify({ errors: [{ code: "resource_not_found", message: "not here" }] })); return; }
  res.end(JSON.stringify({ object: "user", id, username: id, public_metadata: { role: id === "user_admin" ? "admin" : "standard" }, private_metadata: {}, unsafe_metadata: {},
    email_addresses: [{ object: "email_address", id: "idn_" + id, email_address: id + "@example.test", verification: { status: "verified" }, linked_to: [] }], primary_email_address_id: "idn_" + id,
    phone_numbers: [], web3_wallets: [], external_accounts: [], saml_accounts: [], enterprise_accounts: [], passkeys: [], banned: false, locked: false }));
});
await new Promise((r) => stand.listen(0, "127.0.0.1", r));

// ---- the API with sign-in on
const work = mkdtempSync(path.join(tmpdir(), "ax-access-"));
const port = 9100 + (process.pid % 700);
const child = spawn(process.execPath, [dist], { cwd: api, env: { ...process.env, PORT: String(port), DEMO_MODE: "0", AX_BACKUP_DIR: work, AX_BACKUP_OFF: "1",
  CLERK_SECRET_KEY: "sk_test_" + "0".repeat(40), CLERK_PUBLISHABLE_KEY: "pk_test_" + Buffer.from("clerk.example.test$").toString("base64"),
  CLERK_JWT_KEY: publicKey.export({ type: "spki", format: "pem" }), CLERK_API_URL: "http://127.0.0.1:" + stand.address().port, CLERK_TELEMETRY_DISABLED: "1" } });
let log = ""; for (const s of [child.stdout, child.stderr]) s.on("data", (d) => (log = (log + d).slice(-20000)));
const stop = () => { child.kill("SIGKILL"); stand.close(); rmSync(work, { recursive: true, force: true }); };
process.on("exit", stop);
const base = "http://127.0.0.1:" + port + "/api";
let ready = false;
for (let i = 0; i < 120 && !ready && child.exitCode === null; i++) { try { ready = (await (await fetch(base + "/healthz")).json()).ready; } catch { /* not yet */ } if (!ready) await new Promise((r) => setTimeout(r, 500)); }
if (!ready) { console.log("FAIL  the API did not start with sign-in on  " + log.slice(-600)); process.exit(1); }

const db = new pg.Client({ connectionString: process.env.DATABASE_URL }); await db.connect();
for (const [role] of ROLES) if (role !== "admin") await db.query("INSERT INTO user_roles (clerk_user_id, roles, station_id, updated_by) VALUES ($1,$2,'','check') ON CONFLICT (clerk_user_id) DO UPDATE SET roles = EXCLUDED.roles", ["user_" + role, [role]]);
await db.query("DELETE FROM ax_user_scope WHERE user_id LIKE 'user\\_%'");

const call = async (who, method, p, body) => {
  const r = await fetch(base + p, { method, headers: { ...(who ? { Authorization: "Bearer " + token("user_" + who) } : {}), ...(method === "GET" ? {} : { "Content-Type": "application/json" }) }, body: method === "GET" ? undefined : JSON.stringify(body || {}) });
  const type = r.headers.get("content-type") || "";
  return { status: r.status, body: type.includes("json") ? await r.json().catch(() => null) : await r.arrayBuffer().then(() => null) };
};

// ---- what each role holds, as the API itself says
const perms = {};
for (const [role] of ROLES) { const r = await call(role, "GET", "/auth/permissions"); if (r.status !== 200) { console.log("FAIL  " + role + " could not sign in  " + r.status + " " + JSON.stringify(r.body) + " " + log.slice(-400)); process.exit(1); } perms[role] = r.body.perms; }
check("every role signs in and gets its permissions", perms.admin.includes("*") && perms.operator.includes("ax.floor"));
const holds = (role, perm) => perms[role].includes("*") || perms[role].includes(perm);

const routes = axRoutes();
routes.push({ method: "GET", path: "/tv", perm: "ax.view", file: "reports.ts" }, { method: "GET", path: "/home", perm: "ax.view", file: "reports.ts" });
const filled = (p) => p.replace(":table.csv", "orders.csv").replace(/:\w+/g, "1");
const KEYED = "/inbox/ingest";                               // posts from the mail rule carry a key of their own instead of a sign-in
const guarded = routes.filter((r) => r.path !== KEYED);
check("every Antex route names the permission it needs", guarded.every((r) => r.perm), some(guarded.filter((r) => !r.perm).map((r) => r.method + " " + r.path)));

const open = [], stranger = [], leak = [], barred = [];
for (const r of guarded) {
  const p = "/ax" + filled(r.path), name = r.method + " " + r.path;
  const out = await call(null, r.method, p); if (out.status !== 401) open.push(name + " " + out.status);
  const none = await call("nobody", r.method, p); if (none.status !== 403) stranger.push(name + " " + none.status);
  for (const [role] of ROLES) {
    const may = r.perm.split("+").every((x) => holds(role, x));
    if (!may) { const got = await call(role, r.method, p); if (got.status !== 403) leak.push(role + " " + name + " " + got.status); }
    else if (r.method === "GET") { const got = await call(role, "GET", p); if (got.status === 401 || got.status === 403) barred.push(role + " " + name); }
  }
}
check("signed out, all " + guarded.length + " Antex routes answer 401", !open.length, some(open));
check("an account with no role is refused everywhere", !stranger.length, some(stranger));
check("no role reaches a route it does not hold the permission for", !leak.length, some(leak));
check("every role can open the pages it does hold", !barred.length, some(barred));
const ingest = await call(null, "POST", "/ax" + KEYED, { from: "x@example.test", subject: "s", text: "t" });
check("the mail-in address refuses a post without its key", ingest.status === 401 || ingest.status === 403 || ingest.status === 404, String(ingest.status));
const shared = await call(null, "GET", "/ax/public/status/" + "x".repeat(43));
check("the customer status address works signed out and refuses an unknown link", shared.status === 404, String(shared.status));

// ---- the older routes of the base system, until they are removed
const index = readFileSync(path.join(api, "src", "routes", "index.ts"), "utf8");
const PRE = ["/robot-public", "/ai"];                        // read-only feeds with keys of their own, before the sign-in gate
const prefixes = [...new Set([...index.matchAll(/router\.use\(\s*"(\/[\w-]+)"/g)].map((m) => m[1]).concat([...index.matchAll(/"(\/[\w-]+)"(?=[,\]])/g)].map((m) => m[1])))].filter((x) => x !== "/ax");
const oldOpen = [];
for (const x of prefixes) for (const method of ["GET", "POST"]) { const got = await call(null, method, x + "/x"); if (PRE.includes(x) ? got.status < 300 : got.status !== 401) oldOpen.push(method + " " + x + " " + got.status); }
check("the older routes of the base system refuse a signed-out caller (" + prefixes.length + " areas)", prefixes.length > 5 && !oldOpen.length, some(oldOpen));
const adminOnly = [];
for (const x of ["/admin/users", "/admin/user-roles", "/dashboard", "/export", "/history", "/supplier-scorecard"]) { const got = await call("packer", "GET", x); if (got.status !== 403) adminOnly.push(x + " " + got.status); }
check("the packing station cannot open accounts, exports or old dashboards", !adminOnly.length, some(adminOnly));

// ---- money
const MONEY = /^(price|pricePerM|pricePerKg|price_per_kg|price_per_m|priceSource|listPrice|unitCost|unit_cost|partsCost|cost|costPerM|yarnCost|machineCost|totalCost|lostCost|stopCost|plannedCost|unplannedCost|annualCost|quotedTotal|marginPct|gapCostWeek|gapCostYear|pointValue|pointWeek|yearlyCost|yearlyRunningCost|minuteRate)$/;
const found = (x, at, out) => { if (Array.isArray(x)) x.forEach((v) => found(v, at, out)); else if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) { if (MONEY.test(k) && v !== null) out.add(at + " " + k); else found(v, at, out); } return out; };
const one = async (sql) => (await db.query(sql)).rows[0]?.v;
const ids = { order: await one("SELECT id AS v FROM ax_orders ORDER BY id LIMIT 1"), product: await one("SELECT product_code AS v FROM ax_bom ORDER BY 1 LIMIT 1"),
  material: await one("SELECT material_code AS v FROM ax_mat_lots ORDER BY 1 LIMIT 1"), job: await one("SELECT id AS v FROM ax_jobs WHERE status = 'done' ORDER BY id LIMIT 1"),
  po: await one("SELECT id AS v FROM ax_purchase_orders ORDER BY id LIMIT 1"), note: await one("SELECT id AS v FROM ax_dispatches ORDER BY id LIMIT 1") };
const real = (p) => p.replace(/^\/orders\/:id/, "/orders/" + ids.order).replace(/^\/(products|materials\/recipes)\/:code/, "/$1/" + encodeURIComponent(ids.product)).replace(/^\/materials\/:code/, "/materials/" + encodeURIComponent(ids.material))
  .replace(/^\/(materials\/job|plan\/jobs)\/:id/, "/$1/" + ids.job).replace(/^\/purchasing\/pos\/:id/, "/purchasing/pos/" + ids.po).replace(/^\/dispatch\/:id/, "/dispatch/" + ids.note);
const reads = guarded.filter((r) => r.method === "GET" && !r.path.startsWith("/admin")).map((r) => ({ ...r, url: "/ax" + filled(real(r.path)) }));
const shown = new Set(), seenBySupervisor = new Set();
for (const role of ["packer", "operator", "stores", "warehouse", "viewer"]) for (const r of reads) { if (!holds(role, r.perm)) continue; const got = await call(role, "GET", r.url); found(got.body, role + " " + r.path, shown); }
for (const r of reads) { const got = await call("supervisor", "GET", r.url); found(got.body, r.path, seenBySupervisor); }
check("packing, tablet, stores, despatch and look-only are never sent a price or a cost", !shown.size, some([...shown]));
check("a supervisor still sees them (so the check above is looking in the right places)", seenBySupervisor.size >= 10, "only " + seenBySupervisor.size);

// ---- several reads asked in one request go through the same gates
const together = ["/admin/audit", ...reads.filter((r) => holds("packer", r.perm) && !r.path.startsWith("/batch")).slice(0, 22).map((r) => r.url.slice(3))];
const joined = await call("packer", "GET", "/ax/batch?" + together.map((p) => "p=" + encodeURIComponent(p)).join("&"));
check("asked together, a read the role does not hold is still refused", joined.status === 200 && joined.body.length === together.length && joined.body[0].s === 403 && !joined.body[0].h, joined.status + " " + JSON.stringify(joined.body?.[0]));
const inside = new Set(); found(joined.body, "together", inside);
check("and no price or cost comes with the others", joined.status === 200 && joined.body.filter((x) => x.s === 200).length > 10 && !inside.size, some([...inside]));

// ---- a supervisor of one department
await db.query("INSERT INTO ax_user_scope (user_id, depts) VALUES ('user_supervisor', '{knitting}')");
const weaving = await one("SELECT id AS v FROM ax_jobs WHERE dept = 'weaving' ORDER BY (status IN ('queued','planned','ready')) DESC, id LIMIT 1");
const loom = await one("SELECT code AS v FROM ax_machines WHERE dept = 'weaving' AND kind = 'production' ORDER BY sort LIMIT 1");
const tries = [["draft weaving", "/ax/plan/draft", { dept: "weaving" }], ["approve weaving", "/ax/plan/approve", { dept: "weaving" }], ["move a weaving job", "/ax/plan/jobs/" + weaving + "/move", { dir: "up" }],
  ["take a weaving job off its loom", "/ax/plan/jobs/" + weaving + "/unassign", {}], ["mark a loom down", "/ax/floor/machines/" + encodeURIComponent(loom) + "/status", { status: "down" }]];
const through = [];
for (const [what, p, body] of tries) { const got = await call("supervisor", "POST", p, body); if (got.status !== 403) through.push(what + " " + got.status); }
check("a knitting supervisor cannot plan weaving", weaving && loom && !through.length, some(through));
const own = await call("supervisor", "POST", "/ax/plan/recalc", { dept: "knitting" });
check("and can still plan knitting", own.status === 200, own.status + " " + JSON.stringify(own.body));
const set = await call("management", "PUT", "/ax/admin/scopes/user_supervisor", { depts: [] });
const freed = await call("supervisor", "POST", "/ax/plan/recalc", { dept: "weaving" });
check("management can lift the limit on the sign-ins screen", set.status === 200 && freed.status === 200, set.status + " " + freed.status);

// ---- the table in docs/
const table = ["# Who can reach what", "", "Written by `scripts/antex/check-access.mjs --write`, which tries every route with sign-in on. Do not edit by hand.", "",
  "An account with no role can open nothing. \"x\" means that role is let in. Administrator is set in the sign-in service; the other roles on the Sign-ins screen.",
  "A planner or supervisor can also be limited to departments: they can look everywhere and change only their own.",
  "Prices and costs are sent only to roles with `ax.money`: " + ROLES.filter(([k]) => holds(k, "ax.money")).map(([, l]) => l).join(", ") + ".", "",
  "| Route | Needs | " + ROLES.map(([, l]) => l).join(" | ") + " |", "|---|---|" + ROLES.map(() => ":-:").join("|") + "|",
  ...guarded.filter((r) => !["/tv", "/home"].includes(r.path)).sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method))
    .map((r) => "| " + r.method + " " + r.path + " | " + r.perm.replace(/ax\./g, "") + " | " + ROLES.map(([k]) => (r.perm.split("+").every((x) => holds(k, x)) ? "x" : "")).join(" | ") + " |"), "",
  "Not behind a sign-in, each with its own key: `POST /api/ax/inbox/ingest` (mail rule, off unless `AX_INBOX_KEY` is set) and `GET /api/ax/public/status/:token` (a customer's own link)."].join("\n") + "\n";
const file = path.join(root, "docs", "ROLE_ACCESS.md");
if (process.argv.includes("--write")) writeFileSync(file, table);
check("docs/ROLE_ACCESS.md matches what the API does", existsSync(file) && readFileSync(file, "utf8").replace(/\r\n/g, "\n") === table, "run check-access.mjs --write");

await db.end();
process.exit(failed ? 1 : 0);
