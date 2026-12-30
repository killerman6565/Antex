import type { NextFunction, Request, Response } from "express";
import { query } from "../lib/pg";
import { actor, event } from "./util";

// Every change to a list or a number in Settings is written to the history with what it was and what it became, because a
// target, a rate or a speed changed today moves every report behind it.

const SKIP = new Set(["id", "created_at", "updated_at", "pin_hash", "badge", "pin_salt", "pin_set_at", "pin_fails", "pin_locked_until", "search", "est"]);
const show = (v: unknown): string => {
  const s = v === null || v === undefined || v === "" ? "nothing" : v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === "object" ? JSON.stringify("v" in (v as object) ? (v as any).v : v) : String(v);
  return s.length > 60 ? s.slice(0, 57) + "..." : s;
};
const row = async (table: string, col: string, key: unknown): Promise<Record<string, unknown> | undefined> =>
  (await query("SELECT * FROM " + table + " WHERE " + col + "::text = $1", [String(key)]))[0] as Record<string, unknown> | undefined;

/** "speed 2 to 3; status up to down" for two copies of a row. */
function changes(before: Record<string, unknown> | undefined, after: Record<string, unknown>): string {
  const out: string[] = [];
  for (const k of Object.keys(after)) {
    if (SKIP.has(k)) continue;
    const a = JSON.stringify(before?.[k] ?? null), b = JSON.stringify(after[k] ?? null);
    if (a !== b) out.push((k === "value" ? "" : k.replace(/_/g, " ") + " ") + show(before?.[k]) + " to " + show(after[k]));
  }
  return out.join("; ");
}

/**
 * Put in front of a route that changes one row. After a successful change, one line in the history says what moved.
 * table and col are written in the code, never taken from a request.
 */
export const tracked = (what: string, table: string, col: string, key: (req: Request) => unknown) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    const before = await row(table, col, key(req));
    const send = res.json.bind(res);
    res.json = (body: unknown) => {
      if (res.statusCode >= 300) return send(body);
      void row(table, col, key(req))
        .then(async (after) => { const said = after ? changes(before, after) : ""; if (said) await event("settings", actor(req), what + " " + String(key(req)) + ": " + said); })
        .catch(() => {})
        .finally(() => send(body));
      return res;
    };
    next();
  } catch (e) { next(e); }
};

/** Something new on a list. */
export const added = (req: Request, what: string, name: unknown) => event("settings", actor(req), what + " added: " + String(name).slice(0, 120));
