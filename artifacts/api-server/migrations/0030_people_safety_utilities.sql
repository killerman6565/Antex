-- Round R16: people (training plan, induction), safety (incidents, near misses, needle log) and utilities (meters, readings, emission factors, waste). Additive only.
CREATE TABLE IF NOT EXISTS training_plans (
  id           BIGSERIAL PRIMARY KEY,
  operator_id  TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  from_level   INTEGER NOT NULL DEFAULT 0,
  target_level INTEGER NOT NULL DEFAULT 3,
  due          TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'open',          -- open, done, cancelled
  source       TEXT NOT NULL DEFAULT 'manual',        -- manual, gap
  note         TEXT NOT NULL DEFAULT '',
  created_by   TEXT NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  done_at      TIMESTAMPTZ,
  new_level    INTEGER
);
CREATE INDEX IF NOT EXISTS training_plans_operator_idx ON training_plans (operator_id, status);
CREATE TABLE IF NOT EXISTS induction_template (
  id         SERIAL PRIMARY KEY,
  label      TEXT NOT NULL,
  day_offset INTEGER NOT NULL DEFAULT 0,              -- days after the start date
  position   INTEGER NOT NULL DEFAULT 0,
  active     BOOLEAN NOT NULL DEFAULT TRUE
);
INSERT INTO induction_template (label, day_offset, position)
SELECT x.label, x.d, x.p FROM (VALUES
  ('Safety induction and fire exits shown', 0, 1), ('Introduced to the supervisor and the line', 0, 2), ('Contract, hours and rules explained', 1, 3),
  ('Machine safety and needle control explained', 2, 4), ('First operation taught and checked', 7, 5), ('First week check-in with the supervisor', 7, 6),
  ('Reached 50% of the target on one operation', 30, 7), ('First month review', 30, 8), ('Second operation started', 45, 9), ('Probation mid-point review', 60, 10), ('Probation review and decision', 90, 11)
) AS x(label, d, p) WHERE NOT EXISTS (SELECT 1 FROM induction_template);
CREATE TABLE IF NOT EXISTS induction_items (
  operator_id TEXT NOT NULL,
  template_id INTEGER NOT NULL,
  label       TEXT NOT NULL,
  due_day     TEXT NOT NULL,
  done_at     TIMESTAMPTZ,
  done_by     TEXT NOT NULL DEFAULT '',
  note        TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (operator_id, template_id)
);
CREATE TABLE IF NOT EXISTS incidents (
  id           BIGSERIAL PRIMARY KEY,
  incident_no  TEXT NOT NULL,
  kind         TEXT NOT NULL DEFAULT 'near_miss',     -- incident, near_miss
  severity     TEXT NOT NULL DEFAULT 'none',          -- none, first_aid, medical, lost_time
  occurred_on  TEXT NOT NULL,
  occurred_at  TEXT NOT NULL DEFAULT '',
  line_id      TEXT NOT NULL DEFAULT '',
  area         TEXT NOT NULL DEFAULT '',
  description  TEXT NOT NULL,
  people       TEXT NOT NULL DEFAULT '',
  injury       TEXT NOT NULL DEFAULT '',
  lost_days    INTEGER NOT NULL DEFAULT 0,
  status       TEXT NOT NULL DEFAULT 'reported',      -- reported, investigating, actioned, closed
  root_cause   TEXT NOT NULL DEFAULT '',
  action       TEXT NOT NULL DEFAULT '',
  owner        TEXT NOT NULL DEFAULT '',
  due          TEXT NOT NULL DEFAULT '',
  improvement_id BIGINT,
  source       TEXT NOT NULL DEFAULT 'person',        -- person, needle_log
  reported_by  TEXT NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS incidents_day_idx ON incidents (occurred_on DESC);
CREATE TABLE IF NOT EXISTS needle_log (
  id            BIGSERIAL PRIMARY KEY,
  day           TEXT NOT NULL,
  line_id       TEXT NOT NULL DEFAULT '',
  operator_name TEXT NOT NULL DEFAULT '',
  item          TEXT NOT NULL DEFAULT 'needle',        -- needle, blade, other
  action        TEXT NOT NULL,                         -- issued, returned_whole, broken_found, broken_missing
  qty           INTEGER NOT NULL DEFAULT 1,
  note          TEXT NOT NULL DEFAULT '',
  by_user       TEXT NOT NULL DEFAULT '',
  incident_id   BIGINT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS needle_log_day_idx ON needle_log (day DESC);
CREATE TABLE IF NOT EXISTS meters (
  id        BIGSERIAL PRIMARY KEY,
  name      TEXT NOT NULL,
  utility   TEXT NOT NULL,                              -- electricity, water, gas, diesel, coal, steam, other
  unit      TEXT NOT NULL,
  area      TEXT NOT NULL DEFAULT '',
  parent_id BIGINT,                                     -- a sub-meter sits under a main meter
  active    BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS meter_readings (
  id           BIGSERIAL PRIMARY KEY,
  meter_id     BIGINT NOT NULL,
  period_start TEXT NOT NULL,
  period_end   TEXT NOT NULL,
  reading      NUMERIC,
  usage        NUMERIC NOT NULL,
  cost         NUMERIC,
  replaced     BOOLEAN NOT NULL DEFAULT FALSE,
  note         TEXT NOT NULL DEFAULT '',
  entered_by   TEXT NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS meter_readings_meter_idx ON meter_readings (meter_id, period_end);
CREATE TABLE IF NOT EXISTS emission_factors (
  utility     TEXT PRIMARY KEY,
  kg_per_unit NUMERIC NOT NULL,
  unit        TEXT NOT NULL DEFAULT '',
  source      TEXT NOT NULL DEFAULT '',
  as_of       TEXT NOT NULL DEFAULT '',
  checked     BOOLEAN NOT NULL DEFAULT FALSE
);
INSERT INTO emission_factors (utility, kg_per_unit, unit, source, as_of, checked) VALUES
  ('electricity', 1.0, 'kWh', 'Placeholder for South African grid electricity. Replace with the current published figure before quoting it.', '', FALSE),
  ('diesel', 2.7, 'litres', 'Placeholder for diesel. Replace with the current published figure before quoting it.', '', FALSE),
  ('gas', 3.0, 'kg', 'Placeholder for LPG. Replace with the current published figure before quoting it.', '', FALSE),
  ('coal', 2.4, 'kg', 'Placeholder for coal. Replace with the current published figure before quoting it.', '', FALSE),
  ('water', 0.3, 'kl', 'Placeholder for municipal water. Replace with the current published figure before quoting it.', '', FALSE)
ON CONFLICT (utility) DO NOTHING;
CREATE TABLE IF NOT EXISTS waste_entries (
  id         BIGSERIAL PRIMARY KEY,
  month      TEXT NOT NULL,
  stream     TEXT NOT NULL,                             -- fabric off-cuts, cardboard, plastic, general, other
  kg         NUMERIC NOT NULL,
  disposal   TEXT NOT NULL DEFAULT 'dumped',            -- sold, recycled, dumped
  amount     NUMERIC NOT NULL DEFAULT 0,                -- rand: income positive, cost negative
  note       TEXT NOT NULL DEFAULT '',
  entered_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS waste_month_idx ON waste_entries (month);
INSERT INTO call_types (key, label, for_role, ack_minutes, resolve_minutes, escalate_role, source, chain, position) VALUES
  ('safety_report', 'Safety problem on the floor', 'management', 60, 480, 'management', 'person', '', 24)
ON CONFLICT (key) DO NOTHING;
