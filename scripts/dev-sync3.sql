-- Shared reference data and robot dashboard tables, created in the development database so Replit publish keeps them in production.

CREATE TABLE IF NOT EXISTS ref_data (key TEXT PRIMARY KEY, data JSONB NOT NULL);

CREATE TABLE IF NOT EXISTS robot_run (day TEXT NOT NULL, line_id TEXT NOT NULL, order_id TEXT NOT NULL DEFAULT '', order_no TEXT NOT NULL DEFAULT '', customer TEXT NOT NULL DEFAULT '', style TEXT NOT NULL DEFAULT '', garment_id TEXT NOT NULL DEFAULT '', garment TEXT NOT NULL DEFAULT '', smv NUMERIC NOT NULL DEFAULT 0, operators NUMERIC NOT NULL DEFAULT 0, minutes NUMERIC NOT NULL DEFAULT 0, efficiency NUMERIC NOT NULL DEFAULT 100, PRIMARY KEY (day, line_id));

CREATE TABLE IF NOT EXISTS robot_dash_daily (day TEXT NOT NULL, line_id TEXT NOT NULL, total NUMERIC NOT NULL DEFAULT 0, hourly_target NUMERIC NOT NULL DEFAULT 0, slots_filled INTEGER NOT NULL DEFAULT 0, slots INTEGER NOT NULL DEFAULT 0, operators NUMERIC NOT NULL DEFAULT 0, minutes_worked NUMERIC NOT NULL DEFAULT 0, smv NUMERIC NOT NULL DEFAULT 0, earned_minutes NUMERIC NOT NULL DEFAULT 0, garment TEXT NOT NULL DEFAULT '', order_no TEXT NOT NULL DEFAULT '', customer TEXT NOT NULL DEFAULT '', PRIMARY KEY (day, line_id));
