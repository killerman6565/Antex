import { Router, type IRouter, type Request, type Response } from "express";
import { createHash } from "node:crypto";
import { requirePerm } from "./perm";

// One request for the several reads a page makes. Each part runs its own route with the same sign-in, so a person gets exactly what they would get
// one at a time. A part the browser already holds (it sends the hash back) is answered 304 with no body.
const MAX = 24;
type Part = { s: number; h?: string; b?: unknown };

function run(ax: IRouter, req: Request, path: string): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve) => {
    let done = false; const finish = (status: number, body: unknown) => { if (!done) { done = true; resolve({ status, body }); } };
    const url = new URL(path, "http://part"); const headers: Record<string, unknown> = {};
    const sub = Object.create(req) as Request;
    for (const [k, v] of Object.entries({ url: url.pathname + url.search, originalUrl: req.baseUrl + url.pathname + url.search, params: {} })) Object.defineProperty(sub, k, { value: v, writable: true, configurable: true });
    const res = {
      locals: {} as Record<string, unknown>, statusCode: 200, headersSent: false,
      setHeader(k: string, v: unknown) { headers[k.toLowerCase()] = v; return this; }, getHeader(k: string) { return headers[k.toLowerCase()]; }, set(k: string, v: unknown) { return this.setHeader(k, v); }, type() { return this; },
      status(c: number) { this.statusCode = c; return this; }, sendStatus(c: number) { finish(c, null); return this; },
      json(b: unknown) { finish(this.statusCode, b); return this; },
      // files are not read this way
      send() { finish(400, { error: "That cannot be read together with other things." }); return this; }, end() { finish(400, { error: "That cannot be read together with other things." }); return this; },
    };
    (ax as unknown as (rq: Request, rs: Response, next: (e?: unknown) => void) => void)(sub, res as unknown as Response, (err?: unknown) => finish(err ? 500 : 404, { error: err ? "That could not be read." : "There is nothing at that address." }));
  });
}

const router: IRouter = Router();
/** The router whose reads can be asked for together: set once by index.ts, after every route is on it. */
let ax: IRouter;
export const readsFrom = (r: IRouter) => { ax = r; };
router.get("/", requirePerm("ax.view"), async (req, res) => {
  const paths = ([] as unknown[]).concat(req.query.p ?? []).map(String);
  const held = String(req.query.h ?? "").split(",");
  if (!paths.length || paths.length > MAX || paths.some((p) => !p.startsWith("/") || p.startsWith("//") || p.startsWith("/batch") || p.length > 600)) { res.status(400).json({ error: "That list of reads cannot be used." }); return; }
  const parts: Part[] = await Promise.all(paths.map(async (p, i) => {
    const r = await run(ax, req, p);
    if (r.status !== 200) return { s: r.status, b: r.body };
    const h = createHash("sha1").update(JSON.stringify(r.body) ?? "").digest("base64url").slice(0, 16);
    return held[i] === h ? { s: 304, h } : { s: 200, h, b: r.body };
  }));
  res.json(parts);
});

export default router;
