-- Round R12: daily management and improvement. One improvement register (every A3, project, idea and action in one list with an owner, a due date, a measure and a saving), standard work for
-- leaders (a daily, weekly and monthly checklist per role with a tick history), floor walks, and the level an action has been escalated to. Additive only.
CREATE TABLE IF NOT EXISTS improvements (
  id              BIGSERIAL PRIMARY KEY,
  kind            TEXT NOT NULL DEFAULT 'action',      -- action, a3, project, idea
  title           TEXT NOT NULL,
  detail          TEXT NOT NULL DEFAULT '',
  owner           TEXT NOT NULL DEFAULT '',
  due             TEXT NOT NULL DEFAULT '',
  status          TEXT NOT NULL DEFAULT 'open',        -- open, doing, done, dropped (ideas: new, trying, adopted, dropped)
  level           INTEGER NOT NULL DEFAULT 1,          -- 1 line, 2 department, 3 site
  line_id         TEXT NOT NULL DEFAULT '',
  source          TEXT NOT NULL DEFAULT 'manual',      -- manual, pareto, repeat, late, defect, floor_walk, idea
  source_ref      TEXT NOT NULL DEFAULT '',
  a3_id           TEXT NOT NULL DEFAULT '',
  metric          TEXT NOT NULL DEFAULT '',            -- a kpi_daily measure, so the register can show whether the number moved
  metric_scope    TEXT NOT NULL DEFAULT 'factory',
  metric_scope_id TEXT NOT NULL DEFAULT '',
  baseline        NUMERIC,
  target          NUMERIC,
  saving_rand     NUMERIC,
  submitted_by    TEXT NOT NULL DEFAULT '',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  responded_at    TIMESTAMPTZ,
  responded_by    TEXT NOT NULL DEFAULT '',
  closed_at       TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS improvements_status_idx ON improvements (status, kind);
CREATE INDEX IF NOT EXISTS improvements_source_idx ON improvements (source, source_ref);
CREATE TABLE IF NOT EXISTS leader_standard (
  id        BIGSERIAL PRIMARY KEY,
  role      TEXT NOT NULL,
  frequency TEXT NOT NULL,                              -- daily, weekly, monthly
  text      TEXT NOT NULL,
  position  INTEGER NOT NULL DEFAULT 0,
  active    BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE TABLE IF NOT EXISTS leader_checks (
  id          BIGSERIAL PRIMARY KEY,
  standard_id BIGINT NOT NULL,
  period      TEXT NOT NULL,                            -- the day (daily), the Monday (weekly) or the month (monthly)
  by_user     TEXT NOT NULL DEFAULT '',
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (standard_id, period)
);
CREATE TABLE IF NOT EXISTS floor_walks (
  id          BIGSERIAL PRIMARY KEY,
  day         TEXT NOT NULL,
  by_user     TEXT NOT NULL DEFAULT '',
  area        TEXT NOT NULL DEFAULT '',
  line_id     TEXT NOT NULL DEFAULT '',
  obs1        TEXT NOT NULL DEFAULT '',
  obs2        TEXT NOT NULL DEFAULT '',
  obs3        TEXT NOT NULL DEFAULT '',
  action_text TEXT NOT NULL DEFAULT '',
  photo_path  TEXT NOT NULL DEFAULT '',
  improvement_id BIGINT,
  at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS floor_walks_day_idx ON floor_walks (day DESC);
CREATE TABLE IF NOT EXISTS action_levels (
  action_key   TEXT PRIMARY KEY,                        -- action:<id> for a huddle action
  level        INTEGER NOT NULL DEFAULT 1,
  escalated_by TEXT NOT NULL DEFAULT '',
  at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO call_types (key, label, for_role, ack_minutes, resolve_minutes, escalate_role, source, chain, position) VALUES
  ('idea_unanswered', 'An idea has had no answer', 'supervisor', 2880, 10080, 'management', 'rule', '', 19)
ON CONFLICT (key) DO NOTHING;

-- A starting checklist for the main leader roles, only on a database that has none yet. Administrators edit it in Daily management, Standard work.
INSERT INTO leader_standard (role, frequency, text, position)
SELECT * FROM (VALUES
  ('supervisor', 'daily',   'Read yesterday''s line board before the shift starts', 1),
  ('supervisor', 'daily',   'Check the crew against the roll call and cover any gaps', 2),
  ('supervisor', 'daily',   'Walk the line once in the morning and once after lunch', 3),
  ('supervisor', 'daily',   'Answer every call for the line within its limit', 4),
  ('supervisor', 'daily',   'Enter the reason for any hour below target', 5),
  ('supervisor', 'weekly',  'Review the top three lost-time reasons with the crew', 6),
  ('supervisor', 'weekly',  'Check the skills matrix for the next style on the line', 7),
  ('supervisor', 'monthly', 'Update the line''s planning efficiency if the actual has moved', 8),
  ('planner',    'daily',   'Read the jobs at risk list and decide what to move', 1),
  ('planner',    'daily',   'Check tomorrow''s style changes are ready', 2),
  ('planner',    'weekly',  'Check the load against capacity for the next four weeks', 3),
  ('planner',    'weekly',  'Clear the work not yet on the board', 4),
  ('quality',    'daily',   'Review yesterday''s rejects and the top defect by line', 1),
  ('quality',    'daily',   'Check open non-conformances for overdue actions', 2),
  ('quality',    'weekly',  'Audit one finished job against its specification', 3),
  ('management', 'daily',   'Read the site board and the three biggest problems', 1),
  ('management', 'weekly',  'Walk the floor and record three observations', 2),
  ('management', 'weekly',  'Review calls not answered in time', 3),
  ('management', 'monthly', 'Review the improvement register for late and finished items', 4)
) AS v(role, frequency, text, position)
WHERE NOT EXISTS (SELECT 1 FROM leader_standard);
