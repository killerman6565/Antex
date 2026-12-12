-- Round 5 tables and columns, created in the development database so Replit publish keeps them in production.
-- Cumulative: each chapter appends here. Safe to run more than once. Never drops anything.

-- Chapter 2: reference data only adds new keys to ref_data (machineTypes, operations, operators, skills,
-- skillSpeeds, absenceReasons), so no schema change is needed. The table is repeated here for safety.
CREATE TABLE IF NOT EXISTS ref_data (key TEXT PRIMARY KEY, data JSONB NOT NULL);
CREATE TABLE IF NOT EXISTS robot_takt (key TEXT PRIMARY KEY, data JSONB NOT NULL);

-- Chapter 4: attendance, saved balances and absence counts on the permanent daily record.
CREATE TABLE IF NOT EXISTS robot_dash_daily (day TEXT NOT NULL, line_id TEXT NOT NULL, total NUMERIC NOT NULL DEFAULT 0, hourly_target NUMERIC NOT NULL DEFAULT 0, slots_filled INTEGER NOT NULL DEFAULT 0, slots INTEGER NOT NULL DEFAULT 0, operators NUMERIC NOT NULL DEFAULT 0, minutes_worked NUMERIC NOT NULL DEFAULT 0, smv NUMERIC NOT NULL DEFAULT 0, earned_minutes NUMERIC NOT NULL DEFAULT 0, garment TEXT NOT NULL DEFAULT '', order_no TEXT NOT NULL DEFAULT '', customer TEXT NOT NULL DEFAULT '', PRIMARY KEY (day, line_id));
ALTER TABLE robot_dash_daily ADD COLUMN IF NOT EXISTS rostered INTEGER NOT NULL DEFAULT 0;
ALTER TABLE robot_dash_daily ADD COLUMN IF NOT EXISTS absent INTEGER NOT NULL DEFAULT 0;
ALTER TABLE robot_dash_daily ADD COLUMN IF NOT EXISTS on_leave INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS robot_attendance (day TEXT NOT NULL, operator_id TEXT NOT NULL, line_id TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'present', reason TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', updated TEXT NOT NULL DEFAULT '', PRIMARY KEY (day, operator_id));

CREATE TABLE IF NOT EXISTS robot_balance (day TEXT NOT NULL, line_id TEXT NOT NULL, data JSONB NOT NULL, updated TEXT NOT NULL DEFAULT '', PRIMARY KEY (day, line_id));

-- Chapter 5: order plan.
CREATE TABLE IF NOT EXISTS robot_order_plan (id TEXT PRIMARY KEY, order_id TEXT NOT NULL DEFAULT '', order_no TEXT NOT NULL DEFAULT '', customer TEXT NOT NULL DEFAULT '', style TEXT NOT NULL DEFAULT '', garment TEXT NOT NULL DEFAULT '', line_id TEXT NOT NULL DEFAULT '', start_day TEXT NOT NULL DEFAULT '', qty NUMERIC NOT NULL DEFAULT 0, smv NUMERIC NOT NULL DEFAULT 0, daily_goal NUMERIC NOT NULL DEFAULT 0, planned_days NUMERIC NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'planned', actual_start TEXT NOT NULL DEFAULT '', actual_end TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', created TEXT NOT NULL DEFAULT '', updated TEXT NOT NULL DEFAULT '');

-- Chapter 8: actions and ideas.
CREATE TABLE IF NOT EXISTS actions (id TEXT PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'action', source TEXT NOT NULL DEFAULT '', line_id TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT '', owner TEXT NOT NULL DEFAULT '', due TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', created TEXT NOT NULL DEFAULT '', closed TEXT NOT NULL DEFAULT '');

-- A3 problem-solving reports (Production Robot > A3).
CREATE TABLE IF NOT EXISTS a3_reports (id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', owner TEXT NOT NULL DEFAULT '', data JSONB NOT NULL, created TEXT NOT NULL DEFAULT '', updated TEXT NOT NULL DEFAULT '');

-- 5S audits (Production Robot > 5S audit).
CREATE TABLE IF NOT EXISTS s5_audits (id TEXT PRIMARY KEY, area TEXT NOT NULL DEFAULT '', day TEXT NOT NULL DEFAULT '', auditor TEXT NOT NULL DEFAULT '', total INTEGER NOT NULL DEFAULT 0, complete BOOLEAN NOT NULL DEFAULT false, data JSONB NOT NULL, created TEXT NOT NULL DEFAULT '', updated TEXT NOT NULL DEFAULT '');

-- Order Management: delivery date change log (created at run time too).
CREATE TABLE IF NOT EXISTS order_date_changes (id SERIAL PRIMARY KEY, order_id TEXT NOT NULL, old_date TEXT NOT NULL DEFAULT '', new_date TEXT NOT NULL DEFAULT '', reason TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', changed_by TEXT NOT NULL DEFAULT '', changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW());

-- Order Management: OTIF cause on delivery date changes, and the weekly quality meeting (created at run time too).
ALTER TABLE order_date_changes ADD COLUMN IF NOT EXISTS internal BOOLEAN NOT NULL DEFAULT FALSE;
CREATE TABLE IF NOT EXISTS quality_actions (id SERIAL PRIMARY KEY, order_id TEXT NOT NULL DEFAULT '', order_no TEXT NOT NULL DEFAULT '', client TEXT NOT NULL DEFAULT '', stage TEXT NOT NULL DEFAULT 'Other', step_key TEXT NOT NULL DEFAULT '', source_date TEXT NOT NULL DEFAULT '', problem TEXT NOT NULL DEFAULT '', value_text TEXT NOT NULL DEFAULT '', whys TEXT NOT NULL DEFAULT '[]', root_cause TEXT NOT NULL DEFAULT '', solution TEXT NOT NULL DEFAULT '', owner TEXT NOT NULL DEFAULT '', due TEXT NOT NULL DEFAULT '', signed_by TEXT NOT NULL DEFAULT '', signed_on TEXT NOT NULL DEFAULT '', result TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', created_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS dc_rejects (id SERIAL PRIMARY KEY, order_id TEXT NOT NULL, order_no TEXT NOT NULL DEFAULT '', client TEXT NOT NULL DEFAULT '', day TEXT NOT NULL, qty INTEGER NOT NULL DEFAULT 0, reason TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());

-- QMS and job card quality tables (created at run time too).
CREATE TABLE IF NOT EXISTS qms_records (id SERIAL PRIMARY KEY, kind TEXT NOT NULL, data JSONB NOT NULL DEFAULT '{}'::jsonb, updated_by TEXT NOT NULL DEFAULT '', updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE INDEX IF NOT EXISTS qms_records_kind_idx ON qms_records (kind);
CREATE TABLE IF NOT EXISTS qms_seeded (kind TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS qms_inspections (id SERIAL PRIMARY KEY, form TEXT NOT NULL, cp TEXT NOT NULL DEFAULT '', order_id TEXT NOT NULL DEFAULT '', order_no TEXT NOT NULL DEFAULT '', day TEXT NOT NULL, result TEXT NOT NULL DEFAULT 'Pass', data JSONB NOT NULL DEFAULT '{}'::jsonb, created_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE INDEX IF NOT EXISTS qms_inspections_day_idx ON qms_inspections (day);
CREATE TABLE IF NOT EXISTS job_card_results (order_id TEXT NOT NULL, phase TEXT NOT NULL, units_in INTEGER, units_out INTEGER, rejects INTEGER, reworks INTEGER, started TEXT NOT NULL DEFAULT '', finished TEXT NOT NULL DEFAULT '', comments TEXT NOT NULL DEFAULT '', signed_by TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL DEFAULT '', updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY (order_id, phase));
CREATE TABLE IF NOT EXISTS audit_findings (id SERIAL PRIMARY KEY, day TEXT NOT NULL, source TEXT NOT NULL DEFAULT '', order_id TEXT NOT NULL DEFAULT '', order_no TEXT NOT NULL DEFAULT '', client TEXT NOT NULL DEFAULT '', defect TEXT NOT NULL, qty INTEGER NOT NULL DEFAULT 1, notes TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
ALTER TABLE audit_findings ADD COLUMN IF NOT EXISTS severity TEXT NOT NULL DEFAULT '';

-- Indexes for the columns the screens filter on (also created at start-up by lib/indexes.ts; each is safe to run twice).
CREATE INDEX IF NOT EXISTS orders_status_idx ON orders (status);
CREATE INDEX IF NOT EXISTS orders_client_idx ON orders (client);
CREATE INDEX IF NOT EXISTS orders_order_no_idx ON orders (order_no);
CREATE INDEX IF NOT EXISTS order_date_changes_order_idx ON order_date_changes (order_id);
CREATE INDEX IF NOT EXISTS cp_attachments_order_idx ON cp_attachments (order_id);
CREATE INDEX IF NOT EXISTS quality_actions_status_idx ON quality_actions (status, updated_at);
CREATE INDEX IF NOT EXISTS dc_rejects_order_idx ON dc_rejects (order_id);
CREATE INDEX IF NOT EXISTS audit_findings_day_idx ON audit_findings (day);
CREATE INDEX IF NOT EXISTS qms_inspections_order_idx ON qms_inspections (order_id);
CREATE INDEX IF NOT EXISTS robot_attendance_operator_idx ON robot_attendance (operator_id, day);
CREATE INDEX IF NOT EXISTS robot_order_plan_line_idx ON robot_order_plan (line_id);
CREATE INDEX IF NOT EXISTS robot_order_plan_order_idx ON robot_order_plan (order_id);
CREATE INDEX IF NOT EXISTS robot_run_order_idx ON robot_run (order_id);

-- End of shift and quality (5 November 2026): rejects and reworks per line per day, lost time and the quality check per line per day,
-- and the reason given for an hour under target. These tables are created by the server when first used, so they must exist here too or
-- the next publish offers to drop them in production.
CREATE TABLE IF NOT EXISTS robot_quality (day TEXT NOT NULL, line_id TEXT NOT NULL, rejects INTEGER NOT NULL DEFAULT 0, reworks INTEGER NOT NULL DEFAULT 0, shortage INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, line_id));
CREATE TABLE IF NOT EXISTS robot_losses (day TEXT NOT NULL, line_id TEXT NOT NULL, lost JSONB NOT NULL DEFAULT '{}'::jsonb, quality JSONB, notes TEXT NOT NULL DEFAULT '', updated TEXT NOT NULL DEFAULT '', PRIMARY KEY (day, line_id));
ALTER TABLE robot_losses ADD COLUMN IF NOT EXISTS detail JSONB NOT NULL DEFAULT '{}'::jsonb;
CREATE TABLE IF NOT EXISTS robot_hour_reasons (day TEXT NOT NULL, line_id TEXT NOT NULL, slot_id TEXT NOT NULL, reason TEXT NOT NULL, PRIMARY KEY (day, line_id, slot_id));