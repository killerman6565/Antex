import { randomBytes } from "node:crypto";
import { clerkClient } from "@clerk/express";
import { DEMO_MODE } from "./demo.js";

// Never authorize from session claims or unsafeMetadata. Fetch Clerk on each request.
export type ClerkAccount = Awaited<ReturnType<typeof clerkClient.users.getUser>>;
export type Role = "admin" | "standard";
export class AccountError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export function hasEmail(user: Pick<ClerkAccount, "emailAddresses">): boolean {
  return user.emailAddresses.some(e => Boolean(e.emailAddress.trim()));
}
export function isEligibleAdmin(user: Pick<ClerkAccount, "publicMetadata" | "emailAddresses" | "banned" | "locked">): boolean {
  return user.publicMetadata.role === "admin" && hasEmail(user) && !user.banned && !user.locked;
}
export function accountView(user: ClerkAccount, eligibleAdmins = 0) {
  return {
    id: user.id, username: user.username,
    emails: user.emailAddresses.map(e => e.emailAddress),
    role: user.publicMetadata.role === "admin" ? "admin" as const : "standard" as const,
    isAdmin: isEligibleAdmin(user),
    canDemote: !isEligibleAdmin(user) || eligibleAdmins > 1,
    // Only whether a tablet PIN is set; the hash itself (privateMetadata.pinHash) never leaves the server.
    hasPin: typeof user.privateMetadata?.pinHash === "string",
  };
}
export function choosePassword(input: { password?: string; generatePassword?: boolean }) {
  if (input.generatePassword && input.password !== undefined) {
    throw new AccountError(400, "Choose either a generated password or an entered password, not both.");
  }
  if (!input.generatePassword && !input.password) {
    throw new AccountError(400, "Enter a password or select Generate password.");
  }
  // 192 bits of entropy, with mandatory character classes; Clerk still enforces its policy.
  return input.generatePassword ? `Aa1!${randomBytes(24).toString("base64url")}` : input.password!;
}

export function createAccountService(users = clerkClient.users) {
  async function allAccounts() {
    const accounts: ClerkAccount[] = [];
    let offset = 0;
    while (true) {
      const page = await users.getUserList({ limit: 100, offset, orderBy: "+created_at" });
      accounts.push(...page.data);
      offset += page.data.length;
      if (offset >= page.totalCount) return accounts;
      if (!page.data.length) throw new AccountError(503, "Clerk account listing changed. Refresh and retry.");
    }
  }
  // A page that makes several requests at once (the dashboard makes six) asks Clerk about the same person six times.
  // Requests that overlap share one lookup. The answer is never kept afterwards, so a demotion still applies to the very
  // next request.
  const inFlight = new Map<string, Promise<ClerkAccount>>();
  function lookupOnce(userId: string): Promise<ClerkAccount> {
    let p = inFlight.get(userId);
    if (!p) {
      p = Promise.resolve(users.getUser(userId)).finally(() => inFlight.delete(userId));
      inFlight.set(userId, p);
    }
    return p;
  }
  async function requireAdmin(userId: string) {
    const user = await lookupOnce(userId);
    if (!isEligibleAdmin(user)) throw new AccountError(403, "Administrator access with an email address is required.");
    return user;
  }
  return {
    requireAdmin,
    async permissions(userId: string) {
      const user = await lookupOnce(userId);
      if (user.banned || user.locked) throw new AccountError(403, "Account access is disabled.");
      const admin = isEligibleAdmin(user);
      return { userId: user.id, username: user.username, role: admin ? "admin" as const : "standard" as const, isAdmin: admin };
    },
    async list(search: string | undefined, offset: number, limit: number) {
      const [page, accounts] = await Promise.all([
        users.getUserList({ query: search || undefined, offset, limit, orderBy: "+created_at" }),
        allAccounts(),
      ]);
      const count = accounts.filter(isEligibleAdmin).length;
      return { users: page.data.map(u => accountView(u, count)), total: page.totalCount, offset, limit };
    },
    async create(input: { username: string; password?: string; generatePassword?: boolean }) {
      const password = choosePassword(input);
      const created = await users.createUser({
        username: input.username, password, publicMetadata: { role: "standard" },
        // Do not skip Clerk password checks or invent an email.
      });
      const confirmed = await users.getUser(created.id);
      return { user: accountView(confirmed), ...(input.generatePassword ? { generatedPassword: password } : {}) };
    },
    // Caller MUST hold the shared role lock, including the actor recheck.
    async changeRole(actorId: string, userId: string, role: Role) {
      await requireAdmin(actorId);
      const user = await users.getUser(userId);
      if (role === "admin" && !hasEmail(user)) throw new AccountError(400, "Add an email in Clerk before granting or retaining administrator status.");
      const accounts = await allAccounts();
      const count = accounts.filter(isEligibleAdmin).length;
      if (role !== "admin" && isEligibleAdmin(user) && count <= 1) {
        throw new AccountError(409, "The last eligible administrator cannot be demoted. Add an email-bearing administrator first.");
      }
      // Clerk deep-merges metadata; unrelated keys remain untouched.
      await users.updateUserMetadata(userId, { publicMetadata: { role } });
      const confirmed = await users.getUser(userId);
      if (confirmed.publicMetadata.role !== role || (role === "admin" && !isEligibleAdmin(confirmed))) {
        throw new AccountError(409, "Clerk account changed during this operation. Refresh before retrying.");
      }
      return accountView(confirmed, role === "admin" ? count + (isEligibleAdmin(user) ? 0 : 1) : count - (isEligibleAdmin(user) ? 1 : 0));
    },
    async reset(actorId: string, userId: string, input: { password?: string; generatePassword?: boolean }) {
      await requireAdmin(actorId);
      const password = choosePassword(input);
      await users.updateUser(userId, { password, signOutOfOtherSessions: true });
      const confirmed = await users.getUser(userId);
      const count = (await allAccounts()).filter(isEligibleAdmin).length;
      return { user: accountView(confirmed, count), ...(input.generatePassword ? { generatedPassword: password } : {}) };
    },
    // Tablet PINs (lib/tabletPin.ts): the hash lives in Clerk privateMetadata. Clerk deep-merges metadata and a null removes the key.
    async setPinHash(userId: string, hash: string | null) {
      await users.updateUserMetadata(userId, { privateMetadata: { pinHash: hash } });
    },
    async pinOf(userId: string): Promise<{ hash: string; name: string; usable: boolean }> {
      const u = await users.getUser(userId);
      const v = u.privateMetadata?.pinHash;
      return { hash: typeof v === "string" ? v : "", name: u.username || `${u.firstName || ""} ${u.lastName || ""}`.trim(), usable: !u.banned && !u.locked };
    },
    /** The people with these Clerk ids, as the tablet picker needs them: a name (never an email) and whether a PIN is set. Banned or locked accounts are left out. */
    async people(ids: string[]) {
      if (!ids.length) return [];
      const page = await users.getUserList({ userId: ids.slice(0, 100), limit: 100 });
      return page.data.filter(u => !u.banned && !u.locked).map(u => ({
        userId: u.id,
        name: u.username || `${u.firstName || ""} ${u.lastName || ""}`.trim(),
        hasPin: typeof u.privateMetadata?.pinHash === "string",
      })).filter(p => p.name).sort((a, b) => a.name.localeCompare(b.name));
    },
    async bootstrap(expectedId?: string) {
      const matches = await users.getUserList({ username: ["wian"], limit: 100 });
      if (matches.totalCount !== 1 || matches.data.length !== 1 || matches.data[0].username !== "wian") {
        throw new AccountError(409, "Setup blocked: find the existing wian account in the correct Clerk tenant and set its exact username to wian. No account was granted access.");
      }
      const user = await users.getUser(matches.data[0].id);
      if (!hasEmail(user)) throw new AccountError(409, "Setup blocked: add a real email address to wian in Clerk, then rerun setup.");
      if (user.banned || user.locked) throw new AccountError(409, "Setup blocked: unlock and unban the intended account in Clerk.");
      if (!expectedId) return { userId: user.id, ready: true, applied: false };
      if (user.id !== expectedId) throw new AccountError(409, "Setup blocked: the confirmed Clerk user ID does not match wian.");
      await users.updateUserMetadata(user.id, { publicMetadata: { role: "admin" } });
      if (!isEligibleAdmin(await users.getUser(user.id))) throw new AccountError(409, "Clerk did not confirm eligible administrator access.");
      return { userId: user.id, ready: true, applied: true };
    },
  };
}
export const accounts = createAccountService(DEMO_MODE ? ({} as any) : undefined);
