import { clerkClient } from "@clerk/express";
import { query } from "../lib/pg";
import { rolesFor } from "../lib/userRoles";
import { portalEmails, isClerkAdmin, decidePortalOnly, type PortalClerkUser } from "./identity";

// Who is this signed-in account? The email comes from Clerk itself, never from a token claim (a sign-in made with a username has no email claim).
// Requests that overlap share one Clerk call; the answer is not kept. Any failure throws, and the caller must treat a throw as "cannot tell": hold the request.
const inFlight = new Map<string, Promise<PortalClerkUser>>();
function lookupOnce(userId: string): Promise<PortalClerkUser> {
  let p = inFlight.get(userId);
  if (!p) {
    p = Promise.resolve(clerkClient.users.getUser(userId)).finally(() => inFlight.delete(userId));
    inFlight.set(userId, p);
  }
  return p;
}

// The portal account for a signed-in user, by a verified email on the Clerk account; null when there is none.
export async function portalUserFor(userId: string): Promise<{ customerId: string; email: string } | null> {
  const emails = portalEmails(await lookupOnce(userId), true);
  if (!emails.length) return null;
  const pu = (await query("SELECT customer_id, lower(email) AS email FROM portal_users WHERE lower(email) = ANY($1::text[]) AND active ORDER BY id LIMIT 1", [emails]))[0];
  return pu ? { customerId: pu.customer_id, email: pu.email } : null;
}

// Is this signed-in account a customer of the portal and nothing else? Kept for a minute. Throws when Clerk or the database cannot answer (nothing is cached then).
const seen = new Map<string, { at: number; only: boolean }>();
export async function isPortalOnly(userId: string): Promise<boolean> {
  const hit = seen.get(userId);
  if (hit && Date.now() - hit.at < 60_000) return hit.only;
  const user = await lookupOnce(userId);
  const emails = portalEmails(user, false);
  let only = false;
  if (emails.length) {
    const pu = (await query("SELECT 1 FROM portal_users WHERE lower(email) = ANY($1::text[]) AND active", [emails]))[0];
    if (pu) only = decidePortalOnly(true, isClerkAdmin(user), (await rolesFor(userId)).roles.length);
  }
  if (seen.size > 5000) seen.clear();
  seen.set(userId, { at: Date.now(), only });
  return only;
}
