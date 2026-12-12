-- Antex care: breakdowns, services, spares, planned stops (blocks), calls for help, machine assignment per shift. Additive only.

-- A stop is planned (changeover, cleaning, service, management) or unplanned (breakdown, no yarn, power cut). A trigger tags reasons added later by the seed or Masters.
ALTER TABLE ax_reasons ADD COLUMN IF NOT EXISTS planned BOOLEAN NOT NULL DEFAULT FALSE;
CREATE OR REPLACE FUNCTION ax_reason_planned() RETURNS trigger AS $$
BEGIN
  IF NEW.kind = 'stop' AND NEW.planned = FALSE AND NEW.name ~* '(changeover|cleaning|set-?up|planned|service|training|meeting|meal|management stop)' THEN NEW.planned := TRUE; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS ax_reason_planned_trg ON ax_reasons;
CREATE TRIGGER ax_reason_planned_trg BEFORE INSERT ON ax_reasons FOR EACH ROW EXECUTE FUNCTION ax_reason_planned();
UPDATE ax_reasons SET planned = TRUE WHERE kind = 'stop' AND planned = FALSE AND name ~* '(changeover|cleaning|set-?up|planned|service|training|meeting|meal|management stop)';
INSERT INTO ax_reasons (kind, dept, name, off_standard, planned, sort) VALUES ('stop', '', 'Planned maintenance', FALSE, TRUE, 900) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS ax_failure_modes (
  id     SERIAL PRIMARY KEY,
  grp    TEXT NOT NULL DEFAULT '',              -- knit | weave | braid | warp | wind | blank = any machine
  name   TEXT NOT NULL,
  sort   INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (grp, name)
);
INSERT INTO ax_failure_modes (grp, name, sort) VALUES
  ('weave','Broken warp thread',1),('weave','Broken weft',2),('weave','Needle or hook broken',3),('weave','Reed or heddle damage',4),('weave','Weft carrier fault',5),('weave','Gear or chain fault',6),
  ('knit','Needle broken',1),('knit','Latch or hook worn',2),('knit','Yarn feed fault',3),('knit','Rubber or spandex feed fault',4),('knit','Bar or cam fault',5),
  ('braid','Spindle fault',1),('braid','Horn gear or carrier worn',2),('braid','Bobbin brake or spring',3),('braid','Stop motion fault',4),
  ('warp','Creel fault',1),('warp','Tension fault',2),('warp','Brake or clutch',3),('warp','Counter fault',4),('warp','Beam fault',5),
  ('wind','Winding head fault',1),('wind','Traverse fault',2),('wind','Tension fault',3),('wind','Brake fault',4),
  ('','Motor or drive fault',90),('','Electrical fault',91),('','Lubrication or wear',92),('','Air or pneumatic',93),('','Safety guard or sensor',94),('','Other',99)
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS ax_breakdowns (
  id           SERIAL PRIMARY KEY,
  machine      TEXT NOT NULL,
  dept         TEXT NOT NULL DEFAULT '',
  stop_id      INTEGER,                          -- the tablet stop this belongs to, when raised from the tablet
  failure_mode TEXT NOT NULL DEFAULT '',
  description  TEXT NOT NULL DEFAULT '',
  reported_by  TEXT NOT NULL DEFAULT '',
  fixed_by     TEXT NOT NULL DEFAULT '',
  started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at     TIMESTAMPTZ,
  root_cause   TEXT NOT NULL DEFAULT '',
  action       TEXT NOT NULL DEFAULT '',
  cost         NUMERIC,                          -- optional: labour and outside costs (parts are added from the spares)
  marked_down  BOOLEAN NOT NULL DEFAULT FALSE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ax_breakdowns_machine_idx ON ax_breakdowns (machine, started_at);
CREATE INDEX IF NOT EXISTS ax_breakdowns_open_idx ON ax_breakdowns (machine) WHERE ended_at IS NULL;

CREATE TABLE IF NOT EXISTS ax_spares (
  id         SERIAL PRIMARY KEY,
  code       TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  grp        TEXT NOT NULL DEFAULT '',
  on_hand    NUMERIC NOT NULL DEFAULT 0,
  min_qty    NUMERIC NOT NULL DEFAULT 0,
  unit_cost  NUMERIC,
  location   TEXT NOT NULL DEFAULT '',
  active     BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ax_breakdown_parts (
  id           SERIAL PRIMARY KEY,
  breakdown_id INTEGER NOT NULL,
  spare_id     INTEGER,
  name         TEXT NOT NULL,
  qty          NUMERIC NOT NULL DEFAULT 1,
  unit_cost    NUMERIC,
  at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ax_breakdown_parts_idx ON ax_breakdown_parts (breakdown_id);

-- A planned service: every N calendar days, or every N running hours (counted from ax_runs since the last time it was done).
CREATE TABLE IF NOT EXISTS ax_services (
  id           SERIAL PRIMARY KEY,
  machine      TEXT NOT NULL,
  name         TEXT NOT NULL,
  basis        TEXT NOT NULL DEFAULT 'days',     -- days | hours
  every        NUMERIC NOT NULL,
  last_done_at TIMESTAMPTZ,
  active       BOOLEAN NOT NULL DEFAULT TRUE,
  note         TEXT NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ax_services_machine_idx ON ax_services (machine);
CREATE TABLE IF NOT EXISTS ax_service_log (
  id         SERIAL PRIMARY KEY,
  service_id INTEGER NOT NULL,
  machine    TEXT NOT NULL,
  name       TEXT NOT NULL,
  done_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  done_by    TEXT NOT NULL DEFAULT '',
  hours_run  NUMERIC,
  note       TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ax_service_log_machine_idx ON ax_service_log (machine, done_at);

-- Planned stops: the planner treats the machine as unavailable between starts_at and ends_at.
CREATE TABLE IF NOT EXISTS ax_blocks (
  id         SERIAL PRIMARY KEY,
  machine    TEXT NOT NULL,
  starts_at  TIMESTAMPTZ NOT NULL,
  ends_at    TIMESTAMPTZ NOT NULL,
  kind       TEXT NOT NULL DEFAULT 'service',    -- service | shutdown | other
  note       TEXT NOT NULL DEFAULT '',
  service_id INTEGER,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ax_blocks_machine_idx ON ax_blocks (machine, ends_at);

-- Calls for help (andon). The level a call is at is worked out from how long it has gone unanswered.
CREATE TABLE IF NOT EXISTS ax_calls (
  id         SERIAL PRIMARY KEY,
  kind       TEXT NOT NULL,                      -- supervisor | maintenance | stores | quality | yarn
  machine    TEXT NOT NULL DEFAULT '',
  dept       TEXT NOT NULL DEFAULT '',
  note       TEXT NOT NULL DEFAULT '',
  raised_by  TEXT NOT NULL DEFAULT '',
  raised_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  ack_by     TEXT NOT NULL DEFAULT '',
  ack_at     TIMESTAMPTZ,
  closed_by  TEXT NOT NULL DEFAULT '',
  closed_at  TIMESTAMPTZ,
  close_note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ax_calls_open_idx ON ax_calls (raised_at) WHERE closed_at IS NULL;

-- Which operator runs which machines on a shift.
CREATE TABLE IF NOT EXISTS ax_assignments (
  id       SERIAL PRIMARY KEY,
  day      DATE NOT NULL,
  shift    TEXT NOT NULL DEFAULT 'day',
  machine  TEXT NOT NULL,
  operator TEXT NOT NULL,                        -- clock number
  by       TEXT NOT NULL DEFAULT '',
  UNIQUE (day, shift, machine)
);
CREATE INDEX IF NOT EXISTS ax_assignments_op_idx ON ax_assignments (day, operator);
