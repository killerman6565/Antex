import type { RequestHandler } from "express";
import { requirePerm as check } from "../lib/authorization";

/**
 * The permission gate for Antex routes. A read may stay in the browser as long as it asks first every time: the server checks who is asking, then
 * answers 304 with no body when nothing has changed. Downloads set no-store themselves.
 */
export function requirePerm(perm: string): RequestHandler {
  const gate = check(perm);
  return (req, res, next) => gate(req, res, (err?: unknown) => { if (req.method === "GET") res.setHeader("Cache-Control", "private, no-cache"); next(err as never); });
}
