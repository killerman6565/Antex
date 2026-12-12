import { clerkClient } from "@clerk/express";

// Read-only capability inspection. Never print keys, account emails or passwords.
try {
  const key = process.env.CLERK_PUBLISHABLE_KEY;
  if (!key) throw new Error("Missing publishable key");
  const host = Buffer.from(key.split("_").slice(2).join("_"), "base64").toString().replace(/\$$/, "");
  if (!/^[a-z0-9.-]+$/i.test(host)) throw new Error("Invalid publishable key host");
  const response = await fetch(`https://${host}/v1/environment`);
  if (!response.ok) throw new Error("Clerk environment lookup failed");
  const environment = await response.json() as {
    user_settings?: {
      attributes?: Record<string, { enabled?: boolean; required?: boolean; used_for_first_factor?: boolean }>;
      password_settings?: { min_length?: number };
    };
  };
  const settings = environment.user_settings;
  const attributes = settings?.attributes;
  const ready = attributes?.username?.enabled === true &&
    attributes.username.used_for_first_factor === true &&
    attributes.password?.enabled === true && attributes.email_address?.required === false;
  const matches = await clerkClient.users.getUserList({ username: ["wian"], limit: 2 });
  console.log(JSON.stringify({
    usernameEnabled: attributes?.username?.enabled,
    usernameSignInEnabled: attributes?.username?.used_for_first_factor,
    passwordEnabled: attributes?.password?.enabled,
    emailRequired: attributes?.email_address?.required,
    minimumPasswordLength: settings?.password_settings?.min_length,
    usernameOnlyConfigurationReady: ready,
    exactWianMatches: matches.totalCount,
    wianHasEmail: matches.totalCount === 1 && matches.data[0]?.emailAddresses.some(e => Boolean(e.emailAddress)),
  }, null, 2));
  if (!ready || matches.totalCount !== 1) process.exitCode = 1;
} catch {
  console.error("Could not inspect the configured external Clerk tenant. Check access and settings in its dashboard.");
  process.exitCode = 1;
}
