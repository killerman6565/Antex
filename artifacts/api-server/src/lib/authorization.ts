import type { Request, RequestHandler, Response } from "express";
import { getAuth } from "@clerk/express";
import { accounts, AccountError } from "./account-service.js";
import { DEMO_MODE } from "./demo.js";
import { hasPerm } from "./permissionMap.js";
import { permsFor } from "./userRoles.js";

export function accountFailure(res: Response, error: unknown) {
  if (error instanceof AccountError) { res.status(error.status).json({ error: error.message }); return; }
  // Never forward Clerk error text: it can echo submitted credentials/identifiers.
  const upstream = error as { status?: number; errors?: { code?: string }[] };
  const codes = upstream.errors?.map(e => e.code ?? "") ?? [];
  if (codes.some(c => c.includes("identifier_exists") || c.includes("username_exists"))) {
    res.status(409).json({ error: "That username is already in use." }); return;
  }
  if (codes.some(c => c.includes("password"))) {
    res.status(422).json({ error: "Clerk rejected the password. Use a longer, unique password that meets the tenant's password policy." }); return;
  }
  if (upstream.status === 404) { res.status(404).json({ error: "Clerk account not found. Refresh the account list." }); return; }
  if (upstream.status === 422 || upstream.status === 400) {
    res.status(422).json({ error: "Clerk rejected this account change. Check username requirements and that username/password sign-in is enabled with email optional." }); return;
  }
  res.status(503).json({ error: "Clerk could not confirm this request. Access is denied until account state can be verified. Refresh before retrying a change." });
}
export const requireAdmin: RequestHandler = async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (DEMO_MODE) { next(); return; }
  const { userId } = getAuth(req);
  if (!userId) { res.status(401).json({ error: "Unauthorized" }); return; }
  try { await accounts.requireAdmin(userId); next(); }
  catch (error) { accountFailure(res, error); }
};

// Lets a person through when they are an administrator or hold the permission through a role (user_roles, see permissionMap.ts).
// In the demo everyone passes, as with requireAdmin.
/** The same question asked inside a route, for the parts of an action that need more than the route itself. */
export async function can(req: Request, perm: string): Promise<boolean> {
  if (DEMO_MODE) return true;
  const { userId } = getAuth(req);
  if (!userId) return false;
  const p = await accounts.permissions(userId);
  return hasPerm(await permsFor(userId, p.isAdmin), perm);
}

export function requirePerm(perm: string): RequestHandler {
  return async (req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    if (DEMO_MODE) { next(); return; }
    const { userId } = getAuth(req);
    if (!userId) { res.status(401).json({ error: "Unauthorized" }); return; }
    try {
      const p = await accounts.permissions(userId);
      const perms = await permsFor(userId, p.isAdmin);
      res.locals.perms = perms;
      if (hasPerm(perms, perm)) { next(); return; }
      res.status(403).json({ error: "You do not have permission to do that." });
    } catch (error) { accountFailure(res, error); }
  };
}
