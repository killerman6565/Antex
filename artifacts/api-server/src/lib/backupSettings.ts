import { query } from "./pg";

/** The two settings of the whole-database backup, kept one row each in app_settings. With no row, a weekly backup is made and eight are kept. */
export async function backupSettings(): Promise<{ weekly: boolean; keep: number }> {
  const rows = await query("SELECT key, value FROM app_settings WHERE key IN ('backup.weekly','backup.keep')").catch(() => [] as any[]);
  const stored = new Map<string, unknown>(rows.map((r: any) => [r.key, r.value]));
  const keep = Number(stored.get("backup.keep"));
  return { weekly: stored.get("backup.weekly") !== "off", keep: Number.isInteger(keep) && keep >= 2 && keep <= 60 ? keep : 8 };
}
