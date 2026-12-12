import { query } from "../lib/pg";
import type { Q } from "./util";

// Quality holds are written by ax/quality.ts. Everything that moves stock (issue a lot, dispatch a unit, start a job) asks here first.
export type HoldKind = "unit" | "lot" | "job" | "order";
export async function activeHold(kind: HoldKind, id: number, q: Q = (s, p) => query(s, p as unknown[])): Promise<{ id: number; reason: string; heldAt: string } | null> {
  const r = (await q("SELECT id, reason, held_at AS \"heldAt\" FROM ax_holds WHERE target_kind = $1 AND target_id = $2 AND status = 'held' ORDER BY id DESC LIMIT 1", [kind, id]))[0];
  return r || null;
}
/** The ids among `ids` that are on hold (one query), with the reason. */
export async function heldAmong(kind: HoldKind, ids: number[], q: Q = (s, p) => query(s, p as unknown[])): Promise<Map<number, string>> {
  if (!ids.length) return new Map();
  const rows = await q("SELECT DISTINCT ON (target_id) target_id, reason FROM ax_holds WHERE target_kind = $1 AND target_id = ANY($2::int[]) AND status = 'held' ORDER BY target_id, id DESC", [kind, ids]);
  return new Map(rows.map((r: any) => [Number(r.target_id), String(r.reason)]));
}
/** Throws a plain-English 409 when the target is on hold. */
export async function assertNotHeld(kind: HoldKind, id: number, what: string, q?: Q) {
  const h = await activeHold(kind, id, q);
  if (h) throw Object.assign(new Error(what + " is on quality hold: " + h.reason + ". A supervisor must release it first."), { status: 409 });
}
