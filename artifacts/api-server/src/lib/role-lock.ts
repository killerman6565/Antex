import { getPool } from "./pg";
import pg from "pg";
import { AccountError } from "./account-service.js";

// Coordination only: no account/role/credential tables. Across all app instances,
// serialize count/check/write so simultaneous demotions cannot remove both admins.
const pool = getPool();
export async function withRoleLock<T>(operation: () => Promise<T>): Promise<T> {
  if (!process.env.DATABASE_URL) throw new AccountError(503, "Role changes need the shared database connection for safe administrator coordination.");
  const client = await pool.connect();
  let destroy = false;
  try {
    // Non-blocking lock: reject competing changes instead of holding a DB transaction
    // open while waiting on Clerk. A session lock survives network latency.
    const result = await client.query("SELECT pg_try_advisory_lock(718204, 7) AS acquired");
    if (!result.rows[0].acquired) throw new AccountError(409, "Another administrator change is in progress. Refresh and retry.");
    try { return await operation(); }
    finally {
      try { await client.query("SELECT pg_advisory_unlock(718204, 7)"); }
      catch { destroy = true; }
    }
  } finally { client.release(destroy); }
}
export async function closeRoleLock() { await pool.end(); }
