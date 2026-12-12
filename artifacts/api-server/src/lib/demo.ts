// This is the BMA demo build: there is no sign-in and every visitor is an administrator.
// Set DEMO_MODE=0 to switch the Clerk checks back on (the full app needs the Clerk keys in that case).
export const DEMO_MODE = process.env.DEMO_MODE !== "0";
export const DEMO_USER = { id: "demo-user", username: "Demo user" };
