import { cachedFetch, forgetCached } from "@/lib/dataCache";
import { queueingFetch } from "@/lib/offlineQueue";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await queueingFetch("/api/robot" + path, {
    ...init,
    headers: { "Content-Type": "application/json", ...((init && init.headers) || {}) },
  });
  if (!r.ok) {
    let m = r.statusText;
    try {
      const j = await r.json();
      m = j.message || j.error || m;
    } catch (_e) {
      /* ignore */
    }
    throw new Error(m);
  }
  return r.json();
}

// The robot settings and the time studies are asked for by almost every page and change rarely, so they are kept for a
// minute. Any save (every call that is not a GET) clears them, along with the shared reference lists.
const KEPT = ["/config", "/takt"];

export async function api<T = any>(path: string, init?: RequestInit): Promise<T> {
  const method = ((init && init.method) || "GET").toUpperCase();
  if (method === "GET") {
    return KEPT.indexOf(path) >= 0 ? cachedFetch<T>("robot" + path, 60_000, () => request<T>(path, init)) : request<T>(path, init);
  }
  forgetCached();
  try {
    return await request<T>(path, init);
  } finally {
    forgetCached();
  }
}

// Read-only calls for the factory TV, authorised by the secret key in the link.
export async function tvApi<T = any>(path: string, key: string): Promise<T> {
  const url = "/api/robot-public" + path + (path.indexOf("?") >= 0 ? "&" : "?") + "key=" + encodeURIComponent(key);
  const r = await fetch(url);
  if (!r.ok) throw new Error(r.status === 404 ? "This TV link is not valid" : r.statusText);
  return r.json();
}
