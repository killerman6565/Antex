import { sql } from "drizzle-orm";
import { db } from "./db";

// Tables the standalone app created outside its own code (via drizzle-kit push or by hand).
// The control panel tables are created by controlPanel.ts.
export async function ensureSchema(): Promise<void> {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS orders (
      id SERIAL PRIMARY KEY,
      client TEXT NOT NULL DEFAULT '',
      delivery_date TEXT NOT NULL DEFAULT '',
      order_no TEXT NOT NULL DEFAULT '',
      style_name TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      colour TEXT NOT NULL DEFAULT '',
      ordered_quantity INTEGER NOT NULL DEFAULT 0,
      material_delivery_date TEXT NOT NULL DEFAULT '',
      cut_quantity INTEGER NOT NULL DEFAULT 0,
      dispatched_quantity INTEGER NOT NULL DEFAULT 0,
      balance INTEGER NOT NULL DEFAULT 0,
      variances INTEGER NOT NULL DEFAULT 0,
      garment_type TEXT NOT NULL DEFAULT 'Other',
      order_type TEXT NOT NULL DEFAULT 'CMT',
      status TEXT NOT NULL DEFAULT '',
      comments TEXT,
      dispatched_date TEXT,
      is_on_time_full BOOLEAN NOT NULL DEFAULT FALSE,
      late_reason TEXT,
      no_delivery_date BOOLEAN NOT NULL DEFAULT FALSE,
      trims_on_time BOOLEAN,
      production_start_date TEXT,
      production_end_date TEXT,
      production_lines TEXT,
      priority TEXT
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS capacity_settings (
      id SERIAL PRIMARY KEY,
      weekly_capacity INTEGER NOT NULL DEFAULT 24000,
      guaranteed_units INTEGER NOT NULL DEFAULT 80000
    )
  `);
  // Older databases made this table before the column existed. Done once here at start-up so the settings page does not have to do it on every load.
  await db.execute(sql`ALTER TABLE capacity_settings ADD COLUMN IF NOT EXISTS guaranteed_units INTEGER NOT NULL DEFAULT 80000`);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS capacity_history (
      month_key VARCHAR(7) PRIMARY KEY,
      month VARCHAR(20) NOT NULL,
      working_days INTEGER NOT NULL,
      capacity INTEGER NOT NULL,
      other INTEGER NOT NULL DEFAULT 0,
      key_customer INTEGER NOT NULL DEFAULT 0,
      buffer INTEGER NOT NULL DEFAULT 0,
      saved_at BIGINT NOT NULL
    )
  `);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS factory_capacity_settings (
      id INTEGER PRIMARY KEY DEFAULT 1,
      monthly_capacity INTEGER NOT NULL DEFAULT 0,
      allocations TEXT NOT NULL DEFAULT '{}',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}
