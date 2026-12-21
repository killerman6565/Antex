import { lazy, type ComponentType } from "react";

// React.lazy that survives a failed module download. In the development preview a screen is compiled the first time it is
// asked for, and on a cold start the request can fail; without this the whole app blanks. Try again, then reload the page
// once (a browser remembers a failed module for the life of the page, so a reload is what really retries it).
export function lazyRetry<T extends ComponentType<any>>(factory: () => Promise<{ default: T }>) {
  return lazy(async () => {
    let last: unknown;
    for (let i = 0; i < 3; i++) {
      // When a file cannot be downloaded, Vite hands back undefined instead of an error (main.tsx stops its preload error event), so that counts as a failure too.
      try { const m = await factory(); if (m) return m; throw new Error("Failed to fetch dynamically imported module"); } catch (e) { last = e; await new Promise((r) => setTimeout(r, 500 * (i + 1))); }
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) throw last;
    try {
      const at = Number(sessionStorage.getItem("lazyReloadAt") || 0);
      if (Date.now() - at > 20_000) {
        sessionStorage.setItem("lazyReloadAt", String(Date.now()));
        window.location.reload();
        return await new Promise<{ default: T }>(() => undefined); // wait for the reload instead of showing an error
      }
    } catch { /* storage unavailable: fall through to the error */ }
    throw last;
  });
}
