// Shared helpers for the demo seed. No dependencies: Node 18+ fetch only.
export const API = (process.env.API || "http://localhost:8080").replace(/\/$/, "");

export async function api(method, path, body, opts = {}) {
  const res = await fetch(API + "/api" + path, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok && !opts.allowFail) {
    const msg = data && typeof data === "object" ? (data.error || data.message || JSON.stringify(data)) : String(data || res.status);
    throw new Error(`${method} ${path} -> ${res.status}: ${String(msg).slice(0, 300)}`);
  }
  return opts.allowFail ? { ok: res.ok, status: res.status, data } : data;
}
export const get = (p, o) => api("GET", p, undefined, o);
export const post = (p, b, o) => api("POST", p, b ?? {}, o);
export const put = (p, b, o) => api("PUT", p, b ?? {}, o);
export const patch = (p, b, o) => api("PATCH", p, b ?? {}, o);

// Deterministic pseudo-random, so a re-run on a fresh database gives the same demo.
let s = 20261101;
export const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
export const between = (lo, hi) => Math.round(lo + rnd() * (hi - lo));
export const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

// Dates are relative to the day the seed runs, so the demo always looks current.
export const dayOffset = (n, from = new Date()) => { const d = new Date(from); d.setDate(d.getDate() + n); return d; };
export const iso = (d) => d.toISOString().slice(0, 10);                       // 2026-11-02
export const dmy = (d) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`; // 02/11/2026
export const isoOffset = (n) => iso(dayOffset(n));
// Nearest working day (Mon to Fri) on or before the date.
export function workday(n) { const d = dayOffset(n); while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1); return d; }

export const log = (section, msg) => console.log(`[${section}] ${msg}`);
export async function step(section, name, fn) {
  try { const r = await fn(); log(section, `ok   ${name}`); return r; }
  catch (e) { log(section, `FAIL ${name}: ${e.message}`); return undefined; }
}
