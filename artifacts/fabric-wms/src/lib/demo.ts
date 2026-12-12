// This is the BMA demo build: no sign-in, every visitor is an administrator.
// Build with VITE_DEMO_MODE=0 to switch Clerk sign-in back on (the server needs DEMO_MODE=0 as well).
// Open (no sign-in) for dev runs and when VITE_DEMO_MODE=1. A production build with no setting keeps sign-in on.
export const DEMO_MODE = import.meta.env.VITE_DEMO_MODE ? import.meta.env.VITE_DEMO_MODE === "1" : import.meta.env.DEV;
export const DEMO_USER = { name: "Demo user", email: "demo@example.com" };
