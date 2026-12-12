// This is the BMA demo build: no sign-in, every visitor is an administrator.
// Build with VITE_DEMO_MODE=0 to switch Clerk sign-in back on (the server needs DEMO_MODE=0 as well).
export const DEMO_MODE = import.meta.env.VITE_DEMO_MODE !== "0";
export const DEMO_USER = { name: "Demo user", email: "demo@example.com" };
