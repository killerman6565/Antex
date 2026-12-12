export async function api<T = any>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch("/api/costing" + path, {
    ...init,
    headers: { "Content-Type": "application/json", ...((init && init.headers) || {}) },
  });
  if (!r.ok) {
    let m = r.statusText;
    try {
      const j = await r.json();
      m = j.message || m;
    } catch (_e) {
      /* ignore */
    }
    throw new Error(m);
  }
  return r.json();
}
