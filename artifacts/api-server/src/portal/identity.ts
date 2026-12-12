// Pure rules for turning a Clerk user record into portal facts. No database, no network: easy to check on its own.
export type PortalClerkUser = {
  publicMetadata?: Record<string, unknown> | null;
  banned?: boolean; locked?: boolean;
  emailAddresses?: Array<{ emailAddress?: string | null; verification?: { status?: string | null } | null }> | null;
};

// The addresses on the account, lower case, no blanks, no repeats. A portal login is granted only on a verified address
// (a customer must not gain access by typing someone else's address in); the staff lock looks at every address, so it errs on the side of holding.
export function portalEmails(user: PortalClerkUser, verifiedOnly: boolean): string[] {
  const out: string[] = [];
  for (const e of user.emailAddresses || []) {
    const a = String((e && e.emailAddress) || "").trim().toLowerCase();
    if (!a || out.includes(a)) continue;
    if (verifiedOnly && !(e.verification && e.verification.status === "verified")) continue;
    out.push(a);
  }
  return out;
}

export const isClerkAdmin = (user: PortalClerkUser): boolean => !!user.publicMetadata && user.publicMetadata.role === "admin";

// Portal only = on the portal list, and no staff standing at all (not an administrator, no team role).
export function decidePortalOnly(onPortalList: boolean, isAdmin: boolean, roleCount: number): boolean {
  return onPortalList && !isAdmin && roleCount === 0;
}
