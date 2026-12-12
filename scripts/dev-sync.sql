-- Creates the Argento tables in the development database so Replit publish does not drop them in production.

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
    );

CREATE TABLE IF NOT EXISTS capacity_settings (
      id SERIAL PRIMARY KEY,
      weekly_capacity INTEGER NOT NULL DEFAULT 24000,
      guaranteed_units INTEGER NOT NULL DEFAULT 80000
    );

CREATE TABLE IF NOT EXISTS capacity_history (
      month_key VARCHAR(7) PRIMARY KEY,
      month VARCHAR(20) NOT NULL,
      working_days INTEGER NOT NULL,
      capacity INTEGER NOT NULL,
      other INTEGER NOT NULL DEFAULT 0,
      key_customer INTEGER NOT NULL DEFAULT 0,
      buffer INTEGER NOT NULL DEFAULT 0,
      saved_at BIGINT NOT NULL
    );

CREATE TABLE IF NOT EXISTS factory_capacity_settings (
      id INTEGER PRIMARY KEY DEFAULT 1,
      monthly_capacity INTEGER NOT NULL DEFAULT 0,
      allocations TEXT NOT NULL DEFAULT '{}',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

CREATE TABLE IF NOT EXISTS costing_proposals (id TEXT PRIMARY KEY, data JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS costing_settings (key TEXT PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS robot_config (key TEXT PRIMARY KEY, data JSONB NOT NULL);
CREATE TABLE IF NOT EXISTS robot_takt (key TEXT PRIMARY KEY, data JSONB NOT NULL);
CREATE TABLE IF NOT EXISTS robot_scores (day TEXT NOT NULL, line_id TEXT NOT NULL, slot_id TEXT NOT NULL, value NUMERIC NOT NULL, PRIMARY KEY (day, line_id, slot_id));
CREATE TABLE IF NOT EXISTS robot_targets (day TEXT NOT NULL, line_id TEXT NOT NULL, target NUMERIC NOT NULL, garment TEXT NOT NULL DEFAULT '', PRIMARY KEY (day, line_id));
CREATE TABLE IF NOT EXISTS robot_daily (day TEXT NOT NULL, line_id TEXT NOT NULL, total NUMERIC NOT NULL, hourly NUMERIC NOT NULL, target NUMERIC NOT NULL, slots_filled INTEGER NOT NULL, PRIMARY KEY (day, line_id));
