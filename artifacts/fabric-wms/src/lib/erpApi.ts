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
export const axApi = makeApi("/api/ax");

export const send = (method: "POST" | "PUT" | "DELETE", body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });
