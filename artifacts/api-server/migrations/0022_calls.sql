-- Round R6: the call and alert spine. Something happens in one department that another must act on: raise a call, the right role sees it, acknowledges it, closes it. The times to
-- acknowledge and to resolve are measured by type and department without anyone filling in a form.
--   call_types  what can be raised, who it is for, how long before it is late (and who it then goes to)
--   calls       one row per call: what, where (line, machine, job), who raised it and when, for whom, state and times, and the record closing it wrote
CREATE TABLE IF NOT EXISTS call_types (
  key           TEXT PRIMARY KEY,
  label         TEXT NOT NULL,
  for_role      TEXT NOT NULL,
  ack_minutes   INTEGER NOT NULL DEFAULT 15,
  resolve_minutes INTEGER NOT NULL DEFAULT 120,
  escalate_role TEXT NOT NULL DEFAULT 'management',
  source        TEXT NOT NULL DEFAULT 'person',   -- person: raised from a screen; rule: raised from data
  chain         TEXT NOT NULL DEFAULT '',          -- what closing it writes (shortage, non_conformance, breakdown) or ''
  position      INTEGER NOT NULL DEFAULT 0,
  active        BOOLEAN NOT NULL DEFAULT true
);
INSERT INTO call_types (key, label, for_role, ack_minutes, resolve_minutes, escalate_role, source, chain, position) VALUES
  ('machine_down',      'Machine down',                    'mechanic',     10,   60, 'supervisor', 'person', 'breakdown',       1),
  ('no_work',           'No work, waiting for cut work',   'cutting',      15,  120, 'supervisor', 'person', '',                2),
  ('short_trims',       'Short of trims',                  'trims',        15,  240, 'buyer',      'person', 'shortage',        3),
  ('quality_hold',      'Quality hold',                    'quality',      10,  120, 'management', 'person', 'non_conformance', 4),
  ('need_supervisor',   'Need the supervisor',             'supervisor',    5,   30, 'management', 'person', '',                5),
  ('materials_late',    'Materials not arrived',           'buyer',        30,  480, 'management', 'person', 'shortage',        6),
  ('approval_waiting',  'Sample or approval waiting',      'merchandiser', 60, 1440, 'management', 'person', '',                7),
  ('job_late',          'Job predicted late',              'planner',     240, 2880, 'management', 'rule',   '',               10),
  ('step_overdue',      'Critical path step overdue',      'planner',     240, 2880, 'management', 'rule',   '',               11),
  ('aql_failed',        'AQL audit failed, shipment held', 'quality',      60,  480, 'management', 'rule',   'non_conformance',12),
  ('stock_low',         'Stock below minimum',             'buyer',       240, 2880, 'management', 'rule',   '',               13),
  ('bill_disputed',     'Supplier bill held',              'finance',     480, 4320, 'management', 'rule',   '',               14),
  ('machine_repeat',    'Machine with a third breakdown this month', 'mechanic', 240, 4320, 'management', 'rule', '',        15),
  ('line_under',        'Line two hours under target, no reason', 'supervisor', 30, 240, 'management', 'rule', '',          16)
ON CONFLICT (key) DO NOTHING;
CREATE TABLE IF NOT EXISTS calls (
  id            BIGSERIAL PRIMARY KEY,
  call_no       TEXT NOT NULL DEFAULT '',
  type          TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'raised',   -- raised, acknowledged, done
  raised_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  raised_by     TEXT NOT NULL DEFAULT '',
  for_role      TEXT NOT NULL DEFAULT '',
  for_person    TEXT NOT NULL DEFAULT '',
  line_id       TEXT NOT NULL DEFAULT '',
  station_id    TEXT NOT NULL DEFAULT '',
  machine_id    TEXT NOT NULL DEFAULT '',
  order_id      INTEGER,
  doc_type      TEXT NOT NULL DEFAULT '',
  doc_id        TEXT NOT NULL DEFAULT '',
  note          TEXT NOT NULL DEFAULT '',
  link          TEXT NOT NULL DEFAULT '',
  source        TEXT NOT NULL DEFAULT 'person',
  rule_key      TEXT NOT NULL DEFAULT '',
  ack_at        TIMESTAMPTZ,
  ack_by        TEXT NOT NULL DEFAULT '',
  done_at       TIMESTAMPTZ,
  done_by       TEXT NOT NULL DEFAULT '',
  resolution    TEXT NOT NULL DEFAULT '',
  chain_ref     TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS calls_open_idx ON calls (status, for_role, raised_at);
CREATE INDEX IF NOT EXISTS calls_rule_idx ON calls (rule_key) WHERE rule_key <> '';
CREATE INDEX IF NOT EXISTS calls_raised_idx ON calls (raised_at DESC);
