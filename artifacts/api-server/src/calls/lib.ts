import { query, withTx } from "../lib/pg";
import { nextDocNo } from "../lib/docNumbers";

// Raising and closing calls from other modules (a breakdown, a failed audit). Never throws: the caller's own work must not fail because a call could not be written.
export type NewCall = { type: string; lineId?: string; stationId?: string; machineId?: string; orderId?: number | string | null; docType?: string; docId?: string; note?: string; link?: string; by?: string;
  forRole?: string; forPerson?: string; source?: "person" | "rule"; ruleKey?: string; chainRef?: string };

export async function raiseCall(c: NewCall): Promise<number | null> {
  try {
    const t = (await query("SELECT for_role, source, chain FROM call_types WHERE key = $1 AND active", [c.type]))[0];
    if (!t) return null;
    const orderId = c.orderId === undefined || c.orderId === null || c.orderId === "" ? null : Number(c.orderId);
    const insert = async (q: (text: string, params?: unknown[]) => Promise<any[]>) => {
      const no = await nextDocNo("CALL");
      const r = await q(
        "INSERT INTO calls (call_no, type, raised_by, for_role, for_person, line_id, station_id, machine_id, order_id, doc_type, doc_id, note, link, source, rule_key, chain_ref) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id",
        [no, c.type, (c.by || "").slice(0, 80), c.forRole || t.for_role, (c.forPerson || "").slice(0, 80), c.lineId || "", c.stationId || "", c.machineId || "", Number.isFinite(orderId as number) ? orderId : null, c.docType || "", c.docId || "", (c.note || "").slice(0, 400),
          c.link || "", c.source || t.source, c.ruleKey || "", c.chainRef || ""]);
      return Number(r[0].id);
    };
    if (!c.ruleKey) return await insert(query);
    // A call raised by a rule is never open twice: the check and the insert happen under a lock on the rule key, so two runs at once cannot both pass the check.
    return await withTx(async (q) => {
      await q("SELECT pg_advisory_xact_lock(hashtext($1))", ["call-rule-key:" + c.ruleKey]);
      const ex = await q("SELECT id FROM calls WHERE rule_key = $1 AND status <> 'done' LIMIT 1", [c.ruleKey]);
      if (ex.length) return Number(ex[0].id);
      return await insert(q);
    });
  } catch (e: any) { console.error("[calls] could not raise a call:", e.message); return null; }
}

/** Close every open call carrying this chain reference (for example "breakdown:12"), with what closed it. */
export async function closeCallsByRef(chainRef: string, by: string, resolution: string): Promise<number> {
  try {
    const r = await query("UPDATE calls SET status = 'done', done_at = now(), done_by = $2, resolution = $3, ack_at = COALESCE(ack_at, now()), ack_by = CASE WHEN ack_by = '' THEN $2 ELSE ack_by END WHERE chain_ref = $1 AND status <> 'done' RETURNING id", [chainRef, by.slice(0, 80), resolution.slice(0, 400)]);
    return r.length;
  } catch (e: any) { console.error("[calls] could not close calls:", e.message); return 0; }
}

/** Close a rule-raised call when the condition has cleared. */
export async function closeRuleCalls(keep: Set<string>, type: string): Promise<number> {
  try {
    const open = await query("SELECT id, rule_key FROM calls WHERE type = $1 AND status <> 'done' AND rule_key <> ''", [type]);
    const gone = open.filter((o: any) => !keep.has(o.rule_key)).map((o: any) => o.id);
    if (!gone.length) return 0;
    await query("UPDATE calls SET status = 'done', done_at = now(), done_by = 'System', resolution = 'The condition has cleared', ack_at = COALESCE(ack_at, now()) WHERE id = ANY($1::bigint[])", [gone]);
    return gone.length;
  } catch (e: any) { console.error("[calls] could not clear rule calls:", e.message); return 0; }
}
