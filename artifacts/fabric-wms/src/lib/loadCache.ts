// A small shared cache for useLoad (components/erp.tsx), so going back to a page shows what it showed at once and refreshes in the background, and two components that ask for the same thing
// at the same time make one request. A save of any kind (see makeApi in lib/erpApi.ts) bumps the epoch, which makes every cached answer stale: it is still shown while the fresh one loads.
type Entry = { at: number; epoch: number; data: unknown };
const cache = new Map<string, Entry>();
const inflight = new Map<string, Promise<unknown>>();
let epoch = 0;
export const bumpLoads = () => { epoch++; };
export const clearLoads = () => { cache.clear(); epoch++; };
const FRESH_MS = 15_000;
const MAX_ENTRIES = 300;

export const loadKey = (fn: () => unknown, deps: unknown[]) => {
  let d = "";
  try { d = JSON.stringify(deps); } catch { d = String(deps.length); }
  return (typeof window !== "undefined" ? window.location.pathname : "") + "|" + String(fn) + "|" + d;
};
export function peek<T>(key: string): { data: T; fresh: boolean } | null {
  const e = cache.get(key);
  return e ? { data: e.data as T, fresh: e.epoch === epoch && Date.now() - e.at < FRESH_MS } : null;
}
export function fetchOnce<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const running = inflight.get(key) as Promise<T> | undefined;
  if (running) return running;
  const startEpoch = epoch;
  const p = fn().then((d) => {
    if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
    cache.set(key, { at: Date.now(), epoch: startEpoch, data: d });
    return d;
  }).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}
