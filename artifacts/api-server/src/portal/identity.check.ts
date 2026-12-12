// Run with: cd artifacts/api-server && node_modules/.bin/tsx src/portal/identity.check.ts
import { portalEmails, isClerkAdmin, decidePortalOnly } from "./identity";
let failed = 0;
const check = (n: string, ok: boolean) => { if (!ok) failed++; console.log((ok ? "PASS " : "FAIL ") + n); };
const v = (a: string) => ({ emailAddress: a, verification: { status: "verified" } });
const u = (a: string) => ({ emailAddress: a, verification: { status: "unverified" } });

check("username-only account has no emails", portalEmails({ emailAddresses: [] }, false).length === 0);
check("missing list is safe", portalEmails({}, true).length === 0 && portalEmails({ emailAddresses: null }, false).length === 0);
check("lower-cased and trimmed", portalEmails({ emailAddresses: [v("  Bob@Shop.CO.za ")] }, true)[0] === "bob@shop.co.za");
check("repeats and blanks dropped", portalEmails({ emailAddresses: [v("a@b.c"), v("A@B.C"), v(""), { emailAddress: null }] }, false).length === 1);
check("grant uses verified only", portalEmails({ emailAddresses: [u("x@y.z"), v("ok@y.z")] }, true).join() === "ok@y.z");
check("lock looks at every address", portalEmails({ emailAddresses: [u("x@y.z"), v("ok@y.z")] }, false).length === 2);
check("no verification record counts as unverified", portalEmails({ emailAddresses: [{ emailAddress: "a@b.c" }] }, true).length === 0);
check("admin by public metadata", isClerkAdmin({ publicMetadata: { role: "admin" } }) && !isClerkAdmin({ publicMetadata: { role: "standard" } }) && !isClerkAdmin({}));
check("on list, no roles, not admin = portal only", decidePortalOnly(true, false, 0));
check("a team role means staff", !decidePortalOnly(true, false, 1));
check("an administrator is never portal only", !decidePortalOnly(true, true, 0));
check("not on the list = not portal only", !decidePortalOnly(false, false, 0));
process.exit(failed ? 1 : 0);
