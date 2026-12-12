import { sql, tx } from "./client.js";

export const settingsDb = {
  async get<T = any>(key: string): Promise<T> {
    const rows = await sql("SELECT data FROM stores_settings WHERE key = $1", [key]);
    const val = rows.length ? rows[0].data : null;
    if (val === undefined || val === null) return {} as unknown as T;
    return typeof val === "string" ? JSON.parse(val) : val;
  },

  async set<T = any>(key: string, value: T): Promise<void> {
    await sql(
      "INSERT INTO stores_settings (key, data, updated_at) VALUES ($1, $2::jsonb, now()) " +
        "ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()",
      [key, JSON.stringify(value === undefined ? null : value)],
    );
  },

  // Reads a setting, lets change() alter it and saves it, while holding the row so two people adding to the same list at the
  // same moment are queued and neither addition is lost. change() gets the current value ({} when nothing is saved) and
  // returns the new value.
  async modify<T = any>(key: string, change: (current: any) => T): Promise<T> {
    return tx(async (q) => {
      await q("INSERT INTO stores_settings (key, data, updated_at) VALUES ($1, '{}'::jsonb, now()) ON CONFLICT (key) DO NOTHING", [key]);
      const rows = await q("SELECT data FROM stores_settings WHERE key = $1 FOR UPDATE", [key]);
      let cur = rows.length ? rows[0].data : null;
      if (typeof cur === "string") cur = JSON.parse(cur);
      if (cur === undefined || cur === null) cur = {};
      const next = change(cur);
      await q("UPDATE stores_settings SET data = $2::jsonb, updated_at = now() WHERE key = $1", [key, JSON.stringify(next === undefined ? null : next)]);
      return next;
    });
  },
};
