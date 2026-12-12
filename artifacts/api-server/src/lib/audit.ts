import type { Request } from "express";
import { getAuth } from "@clerk/express";
import { getPool } from "./pg";
import { logger } from "./logger";
import { DEMO_MODE, DEMO_USER } from "./demo";
import { accounts } from "./account-service";

// Writes one line to audit_log: who did what to which record, with the record as it was and as it became.
// It never throws and never slows the request: if the log cannot be written the work still goes through and the failure is logged.
const names = new Map<string, { name: string; at: number }>();

async function who(req: Request | null): Promise<{ id: string; name: string }> {
  if (!req) return { id: "", name: "system" };
  if (DEMO_MODE) return { id: DEMO_USER.id, name: DEMO_USER.username };
  const id = getAuth(req).userId || "";
  if (!id) return { id: "", name: "" };
  const hit = names.get(id);
  if (hit && Date.now() - hit.at < 300_000) return { id, name: hit.name };
  try {
    const p = (await accounts.permissions(id)) as { username?: string };
    const name = String(p.username || "");
    names.set(id, { name, at: Date.now() });
    return { id, name };
  } catch {
    return { id, name: "" };
  }
}

export async function audit(req: Request | null, action: string, entity: string, entityId: string | number, before?: unknown, after?: unknown): Promise<void> {
  if (!process.env.DATABASE_URL) return;
  try {
    const u = await who(req);
    // always the normal pool: an AI read runs on the read-only pool but its audit line must still be written
    await getPool().query(
      "INSERT INTO audit_log (user_id, user_name, action, entity, entity_id, before, after) VALUES ($1,$2,$3,$4,$5,$6,$7)",
      [u.id, u.name, action, entity, String(entityId), before === undefined ? null : JSON.stringify(before), after === undefined ? null : JSON.stringify(after)],
    );
  } catch (err) {
    logger.warn({ err, action, entity }, "Audit line could not be written");
  }
}
