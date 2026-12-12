// This is the BMA demo build: there is no sign-in and every visitor is an administrator.
// Set DEMO_MODE=0 to switch the Clerk checks back on (the full app needs the Clerk keys in that case).
// Open (no sign-in) only when DEMO_MODE=1, or when it is not set and NODE_ENV is development (the dev script sets that). Anything else keeps sign-in on.
export const DEMO_MODE = process.env.DEMO_MODE ? process.env.DEMO_MODE === "1" : process.env.NODE_ENV === "development";
export const DEMO_USER = { id: "demo-user", username: "Demo user" };
