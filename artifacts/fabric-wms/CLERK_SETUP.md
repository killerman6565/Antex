# Clerk environment configuration

Argento MMS uses the existing external Clerk application referenced by the setup instructions.
Configure these values in Replit Secrets, not in source files or committed `.env` files:

- `CLERK_SECRET_KEY` — server-only Clerk secret key used by the Express API.
- `CLERK_PUBLISHABLE_KEY` — Clerk publishable key used by Express middleware.
- `VITE_CLERK_PUBLISHABLE_KEY` — the same publishable key exposed to the Vite client.

The `VITE_` key is intentionally public; the Clerk secret key must never be exposed to the browser.

## Required external tenant settings

Keep the existing external Clerk application. Do not provision another tenant to
work around configuration issues. In that application's Clerk dashboard, choose
the environment matching the installed keys, then open **Configure → User &
authentication**:

1. Enable **Username**, and enable username as a sign-in identifier. Set username
   requirements compatible with 4–64 letters, digits, underscores and hyphens (or
   communicate any stricter tenant policy; Clerk's response remains authoritative).
2. Keep **Password** authentication enabled.
3. Make **Email address optional**, not required for account creation. Keep email
   enabled so administrators can have email addresses. Also remove any session
   task, MFA or onboarding requirement that forces every username-only account to
   add an email before accessing the app. Do not disable password breach checks.
4. Confirm that a username/password account can finish sign-in without an email.
   Email-less users have no email recovery; an administrator must reset their
   password in User Management. Do not promise email invitations or recovery.

Read-only inspection:

```sh
pnpm --filter @workspace/api-server clerk:check
```

During implementation verification, the inspected tenant had usernames disabled, email required, password
enabled, and a 15-character minimum password policy. It contains no exact `wian`
username match. These are setup blockers, not reasons to guess another identity,
invent an email, replace the tenant, or claim username-only sign-in was verified.
Rerun the inspection after any dashboard change; it prints no emails or secrets.

## Controlled first administrator setup

Roles live in server-controlled Clerk **public metadata**: `{ "role": "admin" }`
or `{ "role": "standard" }`. Missing/unrecognized roles are standard. Never use
unsafe metadata or a client/session claim as authorization. An effective admin
must also have at least one nonempty Clerk email address and be neither banned
nor locked. Email verification is governed by Clerk's existing tenant policy;
the application does not fabricate or bypass it.

An operator must first find the existing intended `wian` account in this external
tenant. If it has no username, set the exact username after confirming its identity.
If absent or ambiguous, stop and resolve the identity with the account owner.
Add the account owner's real email through Clerk before continuing.

```sh
# Read-only: exact username lookup; no privileges granted.
pnpm --filter @workspace/api-server bootstrap:admin

# Compare the printed stable user ID with the intended dashboard account, then:
pnpm --filter @workspace/api-server bootstrap:admin --apply user_CONFIRMED_CLERK_ID
```

The CLI re-fetches the account, checks email and account status, requires a matching
stable ID, merges only the role key and confirms the result with Clerk. Applying
twice is safe. This is an operator command, not an HTTP endpoint, automatic seed,
environment-triggered startup job, or username sign-in privilege grant. Signing
in as `wian` never grants a role.

## Administrator safety and recovery

Create standard accounts with username plus an entered password or a generated
password. Clerk enforces uniqueness and password policy. Admin promotion requires
an email already attached in Clerk; email editing and account deletion remain
dashboard-only.

The app prevents demotion of the last eligible admin. All in-app role changes
(including CLI bootstrap) use a shared PostgreSQL advisory lock on the existing
`DATABASE_URL`, solely for coordination. No user, role or password data is stored
there. No schema migration is needed. If this connection is unavailable, role
changes fail closed rather than using an unsafe process-local fallback. All API
replicas must use the same database.

External dashboard changes cannot participate in that lock. A dashboard operator
can remove the final admin's role or email, lock/ban/delete the account, or make
conflicting edits while an in-app change is pending. Clerk remains authoritative:
the next protected server request denies access immediately. Restore a known
email-bearing account's role in Clerk to recover; for `wian`, the controlled CLI
can also be rerun after confirming the stable ID. The app must never auto-restore
a removed role. Keep a second eligible administrator where possible.

Permissions and admin lists are `no-store`; each protected API request reads live
Clerk state and denies access on lookup failure. The client refreshes permissions
on focus, reload, mutations and every minute, hides protected routes before the
initial check, clears private query data on role/identity change, and rechecks
after a forbidden response. Server enforcement does not depend on those refreshes
or signing out. Standard users retain Stores Report, stock, receiving, issuing
and settings. Fabric references use `/api/reference/fabric-types`, not Insights.
The full-data export includes protected history and financial records, so
`/api/export/all` and the Settings Data tab are admin-only. Other Settings tabs
remain available to standard users, including when visiting `/pricing#data`.

Generated passwords are returned only from the immediate create/reset response.
The UI uses imperative calls (not mutation caches), displays a copyable handoff,
and clears it on dismiss, another flow, navigation, hidden tab or two minutes.
No passwords enter account lists, browser storage, app tables or logs. Password
reset asks Clerk to sign out other sessions. If a request times out after Clerk
wrote the account, refresh before retrying; never treat an unconfirmed write as
success.

## Verification

```sh
pnpm run typecheck
pnpm --filter @workspace/api-server test:accounts
# Requires the existing shared database; only advisory locks, no table writes:
pnpm --filter @workspace/api-server test:role-lock
```

Account/API tests use injected fake Clerk accounts, not real credentials. They
cover standard/admin/unauthenticated access, forged claims, absent emails,
external role/email updates and demotion during a session, strict password
choices, safe error responses, duplicate usernames, failed writes/re-fetches,
metadata preservation, bootstrap identity confirmation and last-admin safety.
The lock test verifies actual cross-connection exclusion and release on error.

After tenant configuration is corrected, use explicitly named disposable test
accounts for the live lifecycle: create an email-less standard user, copy the
generated password and dismiss it, sign in with username/password, verify Stores
Report/stock/receiving/issuing/settings and mobile navigation, deny direct
`/dashboard`, `/scorecard`, `/history` and `/users`, reset its password and sign
in again, then add an email in Clerk and promote/demote it while signed in. Check
refresh and direct API denial after external role/email removal. Clean up only
these disposable accounts in Clerk. Until those settings are fixed, live
username-only lifecycle verification remains blocked; passing mocked tests is
not evidence that the configured tenant accepts email-less sign-in.

A live browser check using real, disposable Clerk accounts and sign-in tickets
verified the admin account list, generated-password reset, copy/dismiss handoff
without browser-storage persistence, and external admin demotion followed by
protected-page denial. Those test accounts were deleted. The broader
username-only lifecycle and standard-user responsive journeys were not verified
against the tenant; the configuration blockers above still apply.
