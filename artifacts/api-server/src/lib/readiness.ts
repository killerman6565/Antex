// Start-up readiness. The server listens at once (so the host's health check passes on a cold start), but the tables and one-off fixes are made in the background. A request that
// arrives before that has finished used to run against half-made tables and fail or come back empty, which looked like a page that only half loaded. Now such a request waits
// (up to READY_WAIT_MS) for start-up to finish, then runs; if start-up has failed or is still going after the wait, it gets a clear 503 with Retry-After, which the browser retries.
let ready = false;
let failed: string | null = null;
let resolveReady: () => void = () => undefined;
const readyPromise = new Promise<void>((r) => { resolveReady = r; });
export const startedAt = Date.now();

export function markReady() { ready = true; resolveReady(); }
export function markFailed(message: string) { failed = message; }
export const isReady = () => ready;
export const startupFailure = () => failed;

/** Resolves true when start-up is done, false when it is still not done after `ms`. */
export async function waitUntilReady(ms: number): Promise<boolean> {
  if (ready) return true;
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<boolean>((r) => { timer = setTimeout(() => r(false), ms); });
  try { return await Promise.race([readyPromise.then(() => true), timeout]); } finally { if (timer) clearTimeout(timer); }
}
