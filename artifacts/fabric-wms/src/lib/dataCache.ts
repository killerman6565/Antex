// A short memory for data that every page asks for and that rarely changes: the reference lists, the robot settings and
// the time studies. Without it each page change downloads them again. Every save clears it, so a page never shows the
// old list after the new one was saved. Each caller gets its own copy, so a page that changes what it was given cannot
// change what the next page is given.

const store = new Map<string, { at: number; p: Promise<unknown> }>();

const copy = <T>(v: T): T => (typeof structuredClone === "function" ? structuredClone(v) : JSON.parse(JSON.stringify(v)));

export function cachedFetch<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = store.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return (hit.p as Promise<T>).then(copy);
  const p = load();
  store.set(key, { at: Date.now(), p });
  // A failed load is not kept, so the next page tries again.
  p.catch(() => {
    const cur = store.get(key);
    if (cur && cur.p === p) store.delete(key);
  });
  return p.then(copy);
}

export function forgetCached(): void {
  store.clear();
}
