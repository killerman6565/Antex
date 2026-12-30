-- Working time the office can set: shifts for each department, days that are closed, short or extra, and when each department's plan was last worked out.
ALTER TABLE ax_departments ADD COLUMN IF NOT EXISTS shifts JSONB;          -- [{start, end, breakMin, days}], null = the single shift in minutes_per_day, day_start and work_days
ALTER TABLE ax_calendar ADD COLUMN IF NOT EXISTS minutes INTEGER;          -- for a short (or extra) day: how many minutes are worked
CREATE TABLE IF NOT EXISTS ax_plan_runs (
  dept TEXT PRIMARY KEY,
  at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- South African public holidays in 2027 (a holiday that falls on a Sunday is taken on the Monday). The office can change any of them to worked.
INSERT INTO ax_calendar (day, kind, note, by) VALUES
  ('2027-01-01', 'closed', 'New Year''s Day', 'system'),
  ('2027-03-22', 'closed', 'Human Rights Day (observed)', 'system'),
  ('2027-03-26', 'closed', 'Good Friday', 'system'),
  ('2027-03-29', 'closed', 'Family Day', 'system'),
  ('2027-04-27', 'closed', 'Freedom Day', 'system'),
  ('2027-05-01', 'closed', 'Workers'' Day', 'system'),
  ('2027-06-16', 'closed', 'Youth Day', 'system'),
  ('2027-08-09', 'closed', 'National Women''s Day', 'system'),
  ('2027-09-24', 'closed', 'Heritage Day', 'system'),
  ('2027-12-16', 'closed', 'Day of Reconciliation', 'system'),
  ('2027-12-25', 'closed', 'Christmas Day', 'system'),
  ('2027-12-27', 'closed', 'Day of Goodwill (observed)', 'system')
ON CONFLICT (day) DO NOTHING;
