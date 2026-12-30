// Targets: one table, one rule for which applies (lib/production-calc pickTarget). Screens and reports ask here; none carries a number of its own.
import { query } from "../lib/pg";
import { pickTarget, TARGET_KINDS, type Target, type TargetKind, type TargetRow } from "@workspace/production-calc/antex";

export const loadTargets = async (): Promise<TargetRow[]> =>
  (await query("SELECT kind, scope, scope_key AS key, value::float AS value, warn::float AS warn, basis, est, from_day::text AS \"from\" FROM ax_targets ORDER BY kind, scope, scope_key, from_day")) as TargetRow[];

export type Targets = Record<string, Partial<Record<TargetKind, Target>>>;
/** What applies on `day` for the factory ("") and for each department. */
export function targetsFor(rows: TargetRow[], day: string, depts: string[]): Targets {
  const out: Targets = {};
  for (const d of ["", ...depts]) {
    out[d] = {};
    for (const k of Object.keys(TARGET_KINDS) as TargetKind[]) { const t = pickTarget(rows, k, d ? { dept: d } : {}, day); if (t) out[d][k] = t; }
  }
  return out;
}
