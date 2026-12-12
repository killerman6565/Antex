import { accounts, AccountError } from "../src/lib/account-service.js";
import { withRoleLock, closeRoleLock } from "../src/lib/role-lock.js";

// Operator-only CLI, never an HTTP endpoint or sign-in hook.
const args = process.argv.slice(2);
const apply = args[0] === "--apply";
try {
  if (args.length && (!apply || args.length !== 2 || !args[1].startsWith("user_"))) {
    throw new AccountError(400, "Usage: bootstrap:admin [--apply user_CONFIRMED_CLERK_ID]");
  }
  const result = apply
    ? await withRoleLock(() => accounts.bootstrap(args[1]))
    : await accounts.bootstrap();
  console.log(JSON.stringify(result));
  if (!apply) console.log("Review this stable Clerk user ID in the external dashboard, then rerun with --apply and that exact ID.");
} catch (error) {
  console.error(error instanceof AccountError ? error.message : "Clerk setup lookup failed. Verify tenant access and retry; no confirmed privilege grant.");
  process.exitCode = 1;
} finally { await closeRoleLock(); }
