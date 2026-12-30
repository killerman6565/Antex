import { bumpLoads } from "@/lib/loadCache";
// A small fetch helper for the ERP modules (Styles, Sales and the job size matrix). One per API area; errors carry the server's message.
function makeApi(base: string) {
  return async function api<T = any>(path: string, init?: RequestInit): Promise<T> {
    if (init && init.method && init.method !== "GET") bumpLoads();
    const r = await fetch(base + path, {
      ...init,
      headers: { "Content-Type": "application/json", ...((init && init.headers) || {}) },
    });
    if (!r.ok) {
      let m = r.statusText || "Something went wrong";
      let body: unknown = null;
      try {
        const j = await r.json();
        body = j;
        m = j.error || j.message || m;
      } catch {
        /* keep the status text */
      }
      throw Object.assign(new Error(m), { body });
    }
    return r.status === 204 ? (null as T) : r.json();
  };
}

/**
 * Reads asked for in the same moment go as one request, and a part that has not changed since last time comes back empty (the server compares
 * the hash sent with it). A read on its own is an ordinary request, which the browser checks with its ETag. Writes are never held back.
 */
function together(one: ReturnType<typeof makeApi>, url: string) {
  type Waiting = { path: string; resolve: (v: unknown) => void; reject: (e: unknown) => void };
  const held = new Map<string, { h: string; text: string }>(); // kept as text, so a screen that sorts or edits its copy cannot spoil the next one
  let queue: Waiting[] = [];
  const flush = async () => {
    const waiting = queue; queue = [];
    const paths = [...new Set(waiting.map((w) => w.path))];
    const alone = (w: Waiting) => one(w.path).then(w.resolve, w.reject);
    for (let at = 0; at < paths.length; at += 24) {
      const some = paths.slice(at, at + 24), mine = waiting.filter((w) => some.includes(w.path));
      if (some.length === 1) { void one(some[0]).then((v) => mine.forEach((w) => w.resolve(v)), (e) => mine.forEach((w) => w.reject(e))); continue; }
      try {
        const sent = some.map((p) => held.get(p));
        const r = await fetch(url + "?" + some.map((p) => "p=" + encodeURIComponent(p)).join("&") + "&h=" + sent.map((x) => x?.h || "").join(","));
        if (!r.ok) { mine.forEach((w) => void alone(w)); continue; } // the server could not take them together: ask one at a time, each with its own answer
        const parts = (await r.json()) as { s: number; h?: string; b?: any }[];
        some.forEach((path, i) => {
          const part = parts[i], these = mine.filter((w) => w.path === path);
          if (part.s === 304 && sent[i]) these.forEach((w) => w.resolve(JSON.parse(sent[i]!.text)));
          else if (part.s === 200) { const text = JSON.stringify(part.b); held.set(path, { h: part.h!, text }); these.forEach((w) => w.resolve(JSON.parse(text))); }
          else these.forEach((w) => w.reject(Object.assign(new Error(part.b?.error || part.b?.message || "Something went wrong"), { body: part.b })));
        });
      } catch (e) { mine.forEach((w) => w.reject(e)); }
    }
  };
  return function api<T = any>(path: string, init?: RequestInit): Promise<T> {
    if (init) return one<T>(path, init);
    return new Promise<T>((resolve, reject) => { queue.push({ path, resolve: resolve as (v: unknown) => void, reject }); if (queue.length === 1) setTimeout(() => void flush(), 0); });
  };
}

export const plmApi = makeApi("/api/plm");
export const salesApi = makeApi("/api/sales");
export const omApi = makeApi("/api/om");
export const rootApi = makeApi("/api");
export const purchasingApi = makeApi("/api/purchasing");
export const stockApi = makeApi("/api/stock");
export const trimsApi = makeApi("/api/trims");
export const cuttingApi = makeApi("/api/cutting");
export const qualityApi = makeApi("/api/quality");
export const maintenanceApi = makeApi("/api/maintenance");
export const fgApi = makeApi("/api/fg");
export const financeApi = makeApi("/api/finance");
export const reportsApi = makeApi("/api/reports");
export const mgmtApi = makeApi("/api/mgmt");
export const kioskApi = makeApi("/api/kiosk");
export const axApi = together(makeApi("/api/ax"), "/api/ax/batch");

export const send = (method: "POST" | "PUT" | "DELETE", body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });
