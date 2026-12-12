-- 0007 critical path at Sync level (ERP build, phase 4a): who owns a step, working-day calendars, templates per category, assignments.
-- Additive only. Safe to run twice. Needs the cp_* tables, which the migration runner makes sure exist first.
--
-- The plan called for changing the primary key of cp_steps to (template_id, key). That is the one change that is not additive, so it is not
-- done: cp_steps stays the one list of steps, and a template is a set of overrides over it (cp_template_steps): which steps it includes and
-- a different lead time for some. The Replit publish box therefore stays empty.

-- What each step is: who owns it and who manages it (role names, see lib/permissionMap), which calendar its lead time counts on, whether the
-- lead time is in working days, whether the date is fixed (a customer date that does not move), whether it is critical to the PPB, and the step
-- it follows when that is not simply the step before.
ALTER TABLE cp_steps ADD COLUMN IF NOT EXISTS owner_role     TEXT    NOT NULL DEFAULT '';
ALTER TABLE cp_steps ADD COLUMN IF NOT EXISTS manager_role   TEXT    NOT NULL DEFAULT '';
ALTER TABLE cp_steps ADD COLUMN IF NOT EXISTS calendar_id    TEXT    NOT NULL DEFAULT 'za';
ALTER TABLE cp_steps ADD COLUMN IF NOT EXISTS working_days   BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE cp_steps ADD COLUMN IF NOT EXISTS is_fixed       BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE cp_steps ADD COLUMN IF NOT EXISTS ppb_critical   BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE cp_steps ADD COLUMN IF NOT EXISTS depends_on_key TEXT    NOT NULL DEFAULT '';

-- A step on one job: who it is assigned to, who manages it, who completed it, a date set by hand, and comments.
ALTER TABLE cp_step_details ADD COLUMN IF NOT EXISTS assigned_to   TEXT;
ALTER TABLE cp_step_details ADD COLUMN IF NOT EXISTS manager       TEXT;
ALTER TABLE cp_step_details ADD COLUMN IF NOT EXISTS vendor_id     TEXT;
ALTER TABLE cp_step_details ADD COLUMN IF NOT EXISTS completed_by  TEXT;
ALTER TABLE cp_step_details ADD COLUMN IF NOT EXISTS target_date   TEXT;
ALTER TABLE cp_step_details ADD COLUMN IF NOT EXISTS comments      TEXT;

-- Working-day calendars (South Africa, China ...). workdays lists the weekdays worked, Monday = 1 to Sunday = 7.
CREATE TABLE IF NOT EXISTS cp_calendars (
  id       TEXT PRIMARY KEY,
  name     TEXT NOT NULL,
  country  TEXT NOT NULL DEFAULT '',
  workdays TEXT NOT NULL DEFAULT '12345'
);
CREATE TABLE IF NOT EXISTS cp_calendar_holidays (
  calendar_id TEXT NOT NULL,
  day         DATE NOT NULL,
  name        TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (calendar_id, day)
);
INSERT INTO cp_calendars (id, name, country, workdays) VALUES ('za', 'South Africa', 'ZA', '12345'), ('cn', 'China', 'CN', '12345') ON CONFLICT (id) DO NOTHING;

-- Templates per category: which steps a kind of job goes through. categories.cp_template_id (phase 2) says which one a category uses.
CREATE TABLE IF NOT EXISTS cp_templates (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  active      BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE TABLE IF NOT EXISTS cp_template_steps (
  template_id INTEGER NOT NULL,
  step_key    TEXT NOT NULL,
  included    BOOLEAN NOT NULL DEFAULT TRUE,
  lead_days   INTEGER,
  PRIMARY KEY (template_id, step_key)
);
INSERT INTO cp_templates (id, name, description) VALUES (1, 'Standard', 'Every step on the critical path') ON CONFLICT (id) DO NOTHING;
SELECT setval(pg_get_serial_sequence('cp_templates', 'id'), GREATEST((SELECT max(id) FROM cp_templates), 1));
