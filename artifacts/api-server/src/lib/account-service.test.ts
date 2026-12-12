import "./testDemoOff.js";
import assert from "node:assert/strict";
import { test, mock } from "node:test";
import express from "express";
import { clerkClient } from "@clerk/express";
import { createAccountService, choosePassword, isEligibleAdmin, AccountError, type ClerkAccount } from "./account-service.js";
import { requireAdmin, accountFailure } from "./authorization.js";
import apiRouter from "../routes/index.js";
import { rollsDb, historyDb, discrepanciesDb, transfersDb, receivingsDb, pricingDb, settingsDb } from "./stores/index.js";
import { claimsDb } from "./claimsDb.js";
import { jobsDb } from "./jobsDb.js";
import { deliveriesDb } from "./deliveriesDb.js";

type MutableAccount = { -readonly [P in keyof ClerkAccount]: ClerkAccount[P] };
function account(id: string, role = "standard", email = true): MutableAccount {
  return {
    id, username: id === "user_wian" ? "wian" : id, publicMetadata: { role, unrelated: "keep" },
    unsafeMetadata: { role: "admin" }, emailAddresses: email ? [{ emailAddress: "test@example.invalid" }] : [],
    banned: false, locked: false,
  } as unknown as MutableAccount;
}
function fixture(initial = [account("user_admin", "admin"), account("user_staff", "standard", false)]) {
  const store = new Map(initial.map(u => [u.id, structuredClone(u)]));
  let failWrite = false;
  let failRead = false;
  let next = 0;
  const api = {
    async getUser(id: string) {
      if (failRead) throw new Error("upstream unavailable");
      if (!store.has(id)) throw { status: 404 };
      return structuredClone(store.get(id)!);
    },
    async getUserList(params: { username?: string[]; query?: string; offset?: number; limit?: number } = {}) {
      if (failRead) throw new Error("upstream unavailable");
      const rows = [...store.values()].filter(u => (!params.username || params.username.includes(u.username!)) && (!params.query || u.username?.includes(params.query)));
      return { data: structuredClone(rows.slice(params.offset ?? 0, (params.offset ?? 0) + (params.limit ?? 100))), totalCount: rows.length };
    },
    async createUser(input: { username: string; password: string; publicMetadata: object }) {
      if ([...store.values()].some(u => u.username === input.username)) throw { status: 422, errors: [{ code: "form_identifier_exists" }] };
      if (failWrite) throw { status: 422, errors: [{ code: "form_password_pwned" }] };
      const created = { ...account(`user_new${next++}`, "standard", false), username: input.username, publicMetadata: input.publicMetadata } as MutableAccount;
      store.set(created.id, created);
      return structuredClone(created);
    },
    async updateUserMetadata(id: string, input: { publicMetadata: object }) {
      if (failWrite) throw new Error("write failed");
      const user = store.get(id)!;
      user.publicMetadata = { ...user.publicMetadata, ...input.publicMetadata };
      return structuredClone(user);
    },
    async updateUser(id: string, input: { password: string; signOutOfOtherSessions?: boolean }) {
      assert.equal(input.signOutOfOtherSessions, true);
      assert.ok(input.password);
      if (failWrite) throw new Error("write failed");
      return structuredClone(store.get(id)!);
    },
  };
  const service = createAccountService(api as unknown as typeof clerkClient.users);
  return { service, api, store, setFailWrite: (v: boolean) => { failWrite = v; }, setFailRead: (v: boolean) => { failRead = v; } };
}

test("absent/forged roles and email-less admins are standard; external updates take effect immediately", async () => {
  const f = fixture();
  const staff = f.store.get("user_staff")!;
  staff.publicMetadata = {};
  assert.equal((await f.service.permissions(staff.id)).isAdmin, false);
  staff.publicMetadata = { role: "admin" };
  assert.equal((await f.service.permissions(staff.id)).isAdmin, false);
  await assert.rejects(f.service.requireAdmin(staff.id), (e: unknown) => e instanceof AccountError && e.status === 403);
  staff.emailAddresses = account("email").emailAddresses;
  assert.equal((await f.service.permissions(staff.id)).isAdmin, true);
  staff.publicMetadata.role = "standard";
  assert.equal((await f.service.permissions(staff.id)).isAdmin, false);
  f.setFailRead(true);
  await assert.rejects(f.service.requireAdmin("user_admin"));
});
test("banned and locked admins cannot authorize or count toward last-admin eligibility", () => {
  assert.equal(isEligibleAdmin({ ...account("x", "admin"), banned: true }), false);
  assert.equal(isEligibleAdmin({ ...account("x", "admin"), locked: true }), false);
});
test("create email-less standard account with generated password, never in list", async () => {
  const f = fixture();
  const created = await f.service.create({ username: "staff_new", generatePassword: true });
  assert.equal(created.user.role, "standard");
  assert.deepEqual(created.user.emails, []);
  assert.ok(created.generatedPassword && created.generatedPassword.length >= 30);
  const page = await f.service.list("staff_new", 0, 20);
  assert.equal(page.total, 1);
  assert.equal(JSON.stringify(page).includes(created.generatedPassword), false);
  assert.equal("generatedPassword" in page.users[0], false);
  assert.equal("password" in page.users[0], false);
  const manual = await f.service.create({ username: "staff_manual", password: "Long-unique-test-password!82" });
  assert.equal(manual.generatedPassword, undefined);
});
test("duplicate usernames, Clerk password policy and upstream failures do not report success", async () => {
  const f = fixture();
  await assert.rejects(f.service.create({ username: "user_staff", generatePassword: true }));
  f.setFailWrite(true);
  await assert.rejects(f.service.create({ username: "unique", generatePassword: true }));
  await assert.rejects(f.service.reset("user_admin", "user_staff", { generatePassword: true }));
  f.setFailWrite(false);
  f.setFailRead(true);
  await assert.rejects(f.service.create({ username: "uncertain", generatePassword: true }));
});
test("password choice validates mutually exclusive inputs and uses independent secure randomness", () => {
  assert.throws(() => choosePassword({}));
  assert.throws(() => choosePassword({ generatePassword: true, password: "unused" }));
  const values = new Set(Array.from({ length: 100 }, () => choosePassword({ generatePassword: true })));
  assert.equal(values.size, 100);
});
test("promotions and retained admin status require email; metadata survives valid role change", async () => {
  const f = fixture();
  await assert.rejects(f.service.changeRole("user_admin", "user_staff", "admin"), /email/);
  f.store.get("user_staff")!.emailAddresses = account("email").emailAddresses;
  const promoted = await f.service.changeRole("user_admin", "user_staff", "admin");
  assert.equal(promoted.isAdmin, true);
  assert.equal(f.store.get("user_staff")!.publicMetadata.unrelated, "keep");
  f.store.get("user_staff")!.emailAddresses = [];
  await assert.rejects(f.service.changeRole("user_admin", "user_staff", "admin"), /email/);
  assert.equal((await f.service.changeRole("user_admin", "user_staff", "standard")).role, "standard");
});
test("last eligible admin cannot be removed; actor is rechecked inside role change", async () => {
  const f = fixture();
  assert.equal((await f.service.list(undefined, 0, 20)).users.find(u => u.id === "user_admin")!.canDemote, false);
  await assert.rejects(f.service.changeRole("user_admin", "user_admin", "standard"), /last eligible/);
  await assert.rejects(f.service.changeRole("user_staff", "user_admin", "standard"), /Administrator/);
});
test("serialized competing demotions leave one eligible admin", async () => {
  const f = fixture([account("user_a", "admin"), account("user_b", "admin")]);
  // Same ordering imposed across processes by the advisory lock.
  let tail = Promise.resolve();
  const serial = (fn: () => Promise<unknown>) => {
    const result = tail.then(fn);
    tail = result.then(() => {}, () => {});
    return result;
  };
  const results = await Promise.allSettled([
    serial(() => f.service.changeRole("user_a", "user_a", "standard")),
    serial(() => f.service.changeRole("user_b", "user_b", "standard")),
  ]);
  assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
  assert.equal([...f.store.values()].filter(isEligibleAdmin).length, 1);
});
test("reset confirms write, re-fetches account, revokes other sessions, never lists secrets", async () => {
  const f = fixture();
  const reset = await f.service.reset("user_admin", "user_staff", { generatePassword: true });
  assert.ok(reset.generatedPassword);
  assert.equal(reset.user.username, "user_staff");
  assert.equal(JSON.stringify(await f.service.list(undefined, 0, 20)).includes(reset.generatedPassword), false);
  await assert.rejects(f.service.reset("user_staff", "user_admin", { generatePassword: true }));
});
test("bootstrap rejects absent/ambiguous/missing-email identity and requires stable ID confirmation", async () => {
  await assert.rejects(fixture().service.bootstrap(), /Setup blocked/);
  const missingEmail = fixture([account("user_wian", "standard", false)]);
  await assert.rejects(missingEmail.service.bootstrap("user_wian"), /email/);
  assert.equal(missingEmail.store.get("user_wian")!.publicMetadata.role, "standard");
  const f = fixture([account("user_wian")]);
  assert.deepEqual(await f.service.bootstrap(), { userId: "user_wian", ready: true, applied: false });
  assert.equal(f.store.get("user_wian")!.publicMetadata.role, "standard");
  await assert.rejects(f.service.bootstrap("user_other"), /does not match/);
  assert.equal((await f.service.bootstrap("user_wian")).applied, true);
  assert.equal((await f.service.bootstrap("user_wian")).applied, true);
  const ambiguous = fixture([account("user_wian"), { ...account("user_second"), username: "wian" }]);
  await assert.rejects(ambiguous.service.bootstrap("user_wian"), /Setup blocked/);
});
test("safe error responses do not echo password or upstream bodies", () => {
  let status = 0; let body: unknown;
  const res = { status(n: number) { status = n; return this; }, json(value: unknown) { body = value; } };
  accountFailure(res as never, { status: 422, errors: [{ code: "form_password_pwned", message: "SECRET_PASSWORD" }] });
  assert.equal(status, 422);
  assert.equal(JSON.stringify(body).includes("SECRET_PASSWORD"), false);
  accountFailure(res as never, { status: 422, errors: [{ code: "form_identifier_exists" }] });
  assert.equal(status, 409);
});

test("actual API router rejects unauthenticated and standard Insights/admin requests, permits operational reads; fresh Clerk demotion enforced", { skip: process.env.DATABASE_URL ? false : "needs DATABASE_URL: permissions now come from the user_roles table" }, async (t) => {
  // Replit's database client starts an hourly key-refresh interval at construction.
  // Fake only intervals so the offline repository mock cannot keep this test alive.
  t.mock.timers.enable({ apis: ["setInterval"] });
  const f = fixture();
  const mocks = [
    mock.method(clerkClient.users, "getUser", f.api.getUser),
    mock.method(clerkClient.users, "getUserList", f.api.getUserList),
    mock.method(rollsDb, "getAll", async () => []),
    mock.method(historyDb, "getAll", async () => []),
    mock.method(discrepanciesDb, "getAll", async () => []),
    mock.method(transfersDb, "getAll", async () => []),
    mock.method(receivingsDb, "getAll", async () => []),
    mock.method(pricingDb, "getAll", async () => ({})),
    mock.method(settingsDb, "get", async () => ({})),
    mock.method(jobsDb, "getAll", async () => []),
    mock.method(deliveriesDb, "getAll", async () => []),
    mock.method(claimsDb, "getAll", async () => []),
  ];
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    // Test-only authenticated identity injection. Production always uses clerkMiddleware.
    (req as unknown as { auth: () => object }).auth = Object.assign(() => ({
      userId: req.headers["x-test-user"] || null, sessionId: "test_session", tokenType: "session_token",
      sessionClaims: { metadata: { role: "admin" } },
    }), { [Symbol.for("@clerk/express.auth")]: true });
    next();
  });
  app.use("/api", apiRouter);
  app.get("/guard", requireAdmin, (_req, res) => { res.json({ ok: true }); });
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const port = (server.address() as { port: number }).port;
  const request = (path: string, id?: string, init: RequestInit = {}) => fetch(`http://127.0.0.1:${port}${path}`, {
    ...init, headers: { ...(id ? { "x-test-user": id } : {}), ...init.headers },
  });
  try {
    for (const path of ["/api/dashboard/metrics", "/api/dashboard/activity", "/api/dashboard/fabric-types", "/api/supplier-scorecard", "/api/history", "/api/admin/users", "/api/export/all"]) {
      assert.equal((await request(path)).status, 401, path);
      assert.equal((await request(path, "user_staff")).status, 403, path);
    }
    assert.equal((await request("/api/admin/users/user_admin/role", "user_staff", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: '{"role":"admin"}' })).status, 403);
    assert.equal((await request("/api/admin/users", "user_staff", { method: "POST" })).status, 403);
    assert.equal((await request("/api/admin/users/user_admin/password", "user_staff", { method: "POST" })).status, 403);
    for (const path of ["/api/rolls", "/api/reference/fabric-types", "/api/auth/permissions"]) {
      assert.equal((await request(path, "user_staff")).status, 200, path);
    }
    assert.equal((await request("/api/admin/users", "user_admin")).status, 200);
    assert.equal((await request("/api/dashboard/metrics", "user_admin")).status, 200);
    const exported = await request("/api/export/all", "user_admin");
    assert.equal(exported.status, 200);
    assert.equal(exported.headers.get("cache-control"), "no-store");
    const workbook = await exported.json() as { sheets: { name: string }[] };
    assert.ok(workbook.sheets.some(sheet => sheet.name === "History"));
    const response = await request("/api/auth/permissions", "user_admin");
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal((await response.json() as { isAdmin: boolean }).isAdmin, true);
    f.store.get("user_admin")!.publicMetadata.role = "standard";
    assert.equal((await request("/api/dashboard/metrics", "user_admin")).status, 403);
    assert.equal((await request("/api/export/all", "user_admin")).status, 403);
    assert.equal((await request("/api/auth/permissions", "user_admin").then(r => r.json()) as { isAdmin: boolean }).isAdmin, false);
    f.store.get("user_admin")!.publicMetadata.role = "admin";
    f.store.get("user_admin")!.emailAddresses = [];
    assert.equal((await request("/api/admin/users", "user_admin")).status, 403);
    f.setFailRead(true);
    assert.equal((await request("/api/admin/users", "user_admin")).status, 503);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve()));
    for (const m of mocks) m.mock.restore();
  }
});
