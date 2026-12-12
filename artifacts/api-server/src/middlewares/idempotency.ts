import type { Request, Response, NextFunction } from "express";
import { gunzipSync } from "node:zlib";
import { query } from "../lib/pg";

// A write that carries an Idempotency-Key header is done once. The first answer (status and body) is kept for a week; the same key again gets that answer back with Idempotent-Replay: true.
// Used by the offline queue on tablets (lib/offlineQueue.ts in the web app): an entry that reached the server before the signal dropped is not entered twice when the tablet sends it again.
const KEY = /^[A-Za-z0-9._-]{8,80}$/;
let sweepAt = 0;
export async function idempotency(req: Request, res: Response, next: NextFunction) {
  const key = req.header("idempotency-key");
  if (!key || req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") { next(); return; }
  if (!KEY.test(key)) { res.status(400).json({ error: "The Idempotency-Key is not valid." }); return; }
  try {
    const hit = (await query("SELECT status, body, content_type FROM idempotency_keys WHERE key = $1", [key]))[0];
    if (hit) { res.setHeader("Idempotent-Replay", "true"); res.status(hit.status).type(hit.content_type).send(hit.body); return; }
  } catch { next(); return; }
  // The answer is held back until it has been stored, so a repeat that arrives straight away (a tablet whose signal flickers) already finds it.
  const chunks: Buffer[] = []; const write = res.write.bind(res); const end = res.end.bind(res);
  (res as any).write = (c: any, ...a: any[]) => { if (c) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)); const cb = a.find((x) => typeof x === "function"); if (cb) cb(); return true; };
  (res as any).end = (c: any, ...a: any[]) => {
    if (c && typeof c !== "function") chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
    const release = () => { const body = Buffer.concat(chunks); if (body.length) (write as any)(body); (end as any)(); };
    // Only an answer the client can rely on is kept: a server error is not, so a retry gets a fresh try.
    if (res.statusCode >= 500) { release(); return res; }
    let raw = Buffer.concat(chunks); if (String(res.getHeader("content-encoding") || "") === "gzip") { try { raw = gunzipSync(raw); } catch { release(); return res; } }
    const ct = String(res.getHeader("content-type") || "application/json").split(";")[0];
    query("INSERT INTO idempotency_keys (key, method, path, status, body, content_type) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING", [key, req.method, req.originalUrl.slice(0, 200), res.statusCode, raw.toString("utf8").slice(0, 200_000), ct]).catch(() => undefined).finally(release);
    if (Date.now() > sweepAt) { sweepAt = Date.now() + 3600_000; query("DELETE FROM idempotency_keys WHERE created_at < now() - interval '7 days'").catch(() => undefined); }
    return res;
  };
  next();
}
