-- 0038 Antex production system. Tables are prefixed ax_. Additive only. Safe to run twice.
-- The whole module is described in docs/ANTEX_APP.md. Masters (departments, machines, routes, products) are loaded once at start-up by src/ax/seed.ts.

CREATE TABLE IF NOT EXISTS ax_settings (
  key        TEXT PRIMARY KEY,
  value      JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A department is a small business of its own: it has a shift calendar, a lane switch and its own board.
CREATE TABLE IF NOT EXISTS ax_departments (
  key             TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  lanes           BOOLEAN NOT NULL DEFAULT FALSE,          -- plan per head (lane) as well as per machine
  minutes_per_day NUMERIC NOT NULL DEFAULT 552,            -- planned minutes per machine per working day (one shift)
  work_days       INTEGER NOT NULL DEFAULT 5,              -- Monday to Friday
  day_start       TEXT NOT NULL DEFAULT '07:00',
  target_eff      NUMERIC NOT NULL DEFAULT 85,             -- uptime target, percent
  changeover_min  NUMERIC NOT NULL DEFAULT 30,
  default_rate    NUMERIC NOT NULL DEFAULT 4,              -- metres per minute per head when nothing else is known
  colour          TEXT NOT NULL DEFAULT '#006600',
  sort            INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS ax_machines (
  code    TEXT PRIMARY KEY,
  name    TEXT NOT NULL DEFAULT '',
  dept    TEXT NOT NULL,
  grp     TEXT NOT NULL DEFAULT '',                         -- machine group that routes ask for (knit, weave, braid, warp, wind ...)
  kind    TEXT NOT NULL DEFAULT 'production',               -- production | prep | packing
  make    TEXT NOT NULL DEFAULT '',
  heads   INTEGER NOT NULL DEFAULT 1,                       -- lanes: one head makes one tape
  active  BOOLEAN NOT NULL DEFAULT TRUE,
  status  TEXT NOT NULL DEFAULT 'ok',                       -- ok | down
  sort    INTEGER NOT NULL DEFAULT 0,
  notes   TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ax_machines_dept_idx ON ax_machines (dept, kind);

-- A route is a list of steps with the machine group that does each. Nine routes cover the 2,554 products (see docs/ANTEX_APP.md).
CREATE TABLE IF NOT EXISTS ax_routes (
  key   TEXT PRIMARY KEY,
  name  TEXT NOT NULL,
  steps JSONB NOT NULL DEFAULT '[]'::jsonb                  -- [{key,name,group,kind:'prep'|'main'|'post'|'pack',optional}]
);

CREATE TABLE IF NOT EXISTS ax_packaging (
  key       TEXT PRIMARY KEY,
  name      TEXT NOT NULL,
  tare_g    NUMERIC NOT NULL DEFAULT 0,
  default_m NUMERIC NOT NULL DEFAULT 0,
  can_hold  BOOLEAN NOT NULL DEFAULT FALSE,                 -- a box can hold smaller units
  sort      INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS ax_products (
  code             TEXT PRIMARY KEY,
  name             TEXT NOT NULL DEFAULT '',
  dept             TEXT NOT NULL DEFAULT '',
  route            TEXT NOT NULL DEFAULT '',
  family           TEXT NOT NULL DEFAULT '',                -- code prefix: SH, WT, BC ...
  width_mm         NUMERIC,
  unit             TEXT NOT NULL DEFAULT 'm',               -- m | each
  packaging        TEXT NOT NULL DEFAULT '',
  piece_weight_gpm NUMERIC,                                 -- grams per metre, the default; each run can override
  run_rate_mpm     NUMERIC,                                 -- metres per minute per head
  rate_source      TEXT NOT NULL DEFAULT '',                -- stopwatch | measured | default
  box_qty          NUMERIC,
  min_stock_m      NUMERIC,
  max_stock_m      NUMERIC,
  price_per_m      NUMERIC,                                 -- selling price per metre (or each), to value finished stock
  setup            JSONB NOT NULL DEFAULT '{}'::jsonb,      -- the top half of the set-up sheet, stored once per product
  parent_code      TEXT NOT NULL DEFAULT '',                -- two-level products: tipped lace made from braided cord
  make_to_stock    BOOLEAN NOT NULL DEFAULT FALSE,
  live             BOOLEAN NOT NULL DEFAULT TRUE,
  notes            TEXT NOT NULL DEFAULT '',
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ax_products_dept_idx ON ax_products (dept, route);
CREATE INDEX IF NOT EXISTS ax_products_family_idx ON ax_products (family);
CREATE INDEX IF NOT EXISTS ax_products_name_idx ON ax_products (lower(name));

CREATE TABLE IF NOT EXISTS ax_customers (
  id     SERIAL PRIMARY KEY,
  name   TEXT NOT NULL UNIQUE,
  codes  JSONB NOT NULL DEFAULT '{}'::jsonb,                -- the customer's own product codes, remembered
  active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS ax_people (
  clock    TEXT PRIMARY KEY,
  name     TEXT NOT NULL,
  dept     TEXT NOT NULL DEFAULT '',
  shift    TEXT NOT NULL DEFAULT '',
  role     TEXT NOT NULL DEFAULT 'operator',                -- operator | supervisor | packer | stores | back_office
  pin_hash TEXT NOT NULL DEFAULT '',
  lang     TEXT NOT NULL DEFAULT 'en',
  active   BOOLEAN NOT NULL DEFAULT TRUE,
  on_fusion BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS ax_reasons (
  id           SERIAL PRIMARY KEY,
  kind         TEXT NOT NULL,                               -- stop | reject | waste
  dept         TEXT NOT NULL DEFAULT '',                    -- blank = every department
  name         TEXT NOT NULL,
  off_standard BOOLEAN NOT NULL DEFAULT FALSE,              -- outside the department's control (management stop): left out of the uptime figure
  sort         INTEGER NOT NULL DEFAULT 0,
  active       BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (kind, dept, name)
);

CREATE TABLE IF NOT EXISTS ax_checklist_defs (
  code       TEXT PRIMARY KEY,
  text       TEXT NOT NULL DEFAULT '',
  dept       TEXT NOT NULL DEFAULT '',
  scope      TEXT NOT NULL DEFAULT 'job',                   -- job | machine
  trigger    TEXT NOT NULL DEFAULT 'manual',                -- setup | end | timed | manual
  times      JSONB NOT NULL DEFAULT '[]'::jsonb,            -- ['09:00','12:00','15:00']
  parameters JSONB NOT NULL DEFAULT '[]'::jsonb
);

-- Orders: a customer order with lines in metres. A line goes to a department from the product's route.
CREATE TABLE IF NOT EXISTS ax_orders (
  id          SERIAL PRIMARY KEY,
  no          TEXT NOT NULL UNIQUE,
  customer_id INTEGER,
  customer    TEXT NOT NULL DEFAULT '',
  po          TEXT NOT NULL DEFAULT '',
  due         DATE,
  status      TEXT NOT NULL DEFAULT 'open',                  -- open | cancelled (the real status is worked out from the lines)
  source      TEXT NOT NULL DEFAULT 'back_office',           -- back_office | department | pasted
  stock_order BOOLEAN NOT NULL DEFAULT FALSE,                -- make to stock, for Antex itself
  notes       TEXT NOT NULL DEFAULT '',
  created_by  TEXT NOT NULL DEFAULT '',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ax_orders_customer_idx ON ax_orders (customer);
CREATE INDEX IF NOT EXISTS ax_orders_due_idx ON ax_orders (due);

CREATE TABLE IF NOT EXISTS ax_order_lines (
  id               SERIAL PRIMARY KEY,
  order_id         INTEGER NOT NULL REFERENCES ax_orders(id) ON DELETE CASCADE,
  line_no          INTEGER NOT NULL DEFAULT 1,
  product_code     TEXT NOT NULL,
  product_name     TEXT NOT NULL DEFAULT '',
  dept             TEXT NOT NULL DEFAULT '',
  qty              NUMERIC NOT NULL DEFAULT 0,               -- metres, or each
  unit             TEXT NOT NULL DEFAULT 'm',
  due              DATE,
  piece_weight_gpm NUMERIC,                                   -- set when the run starts; blank = the product's default
  packaging        TEXT NOT NULL DEFAULT '',
  notes            TEXT NOT NULL DEFAULT '',
  cancelled        BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS ax_order_lines_order_idx ON ax_order_lines (order_id);
CREATE INDEX IF NOT EXISTS ax_order_lines_dept_idx ON ax_order_lines (dept);

-- Jobs: what a machine is asked to do. A main job makes the product, a prep job (warping, winding) feeds it.
CREATE TABLE IF NOT EXISTS ax_jobs (
  id            SERIAL PRIMARY KEY,
  no            TEXT NOT NULL UNIQUE,                         -- JC-00001, the job card number
  kind          TEXT NOT NULL DEFAULT 'main',                 -- main | prep
  prep_type     TEXT NOT NULL DEFAULT '',                     -- warping | winding | spandex | yarn ...
  order_id      INTEGER,
  line_id       INTEGER,
  product_code  TEXT NOT NULL DEFAULT '',
  product_name  TEXT NOT NULL DEFAULT '',
  customer      TEXT NOT NULL DEFAULT '',
  dept          TEXT NOT NULL DEFAULT '',
  machine       TEXT NOT NULL DEFAULT '',                     -- blank = in the department queue, not on a machine yet
  lane          INTEGER NOT NULL DEFAULT 1,                   -- first head used
  heads         INTEGER NOT NULL DEFAULT 1,                   -- heads used (tapes made at once)
  metres        NUMERIC NOT NULL DEFAULT 0,
  produced_m    NUMERIC NOT NULL DEFAULT 0,
  rate_mpm      NUMERIC,                                      -- planned rate per head
  rate_source   TEXT NOT NULL DEFAULT '',                     -- measured | product | default
  status        TEXT NOT NULL DEFAULT 'planned',              -- draft | queued | planned | ready | running | stopped | done | cancelled
  seq           NUMERIC NOT NULL DEFAULT 0,
  planned_start TIMESTAMPTZ,
  planned_end   TIMESTAMPTZ,
  actual_start  TIMESTAMPTZ,
  actual_end    TIMESTAMPTZ,
  due           DATE,
  parent_job    INTEGER,                                      -- a split part points at the first part
  feeds_job     INTEGER,                                      -- a prep job points at the main job it feeds
  piece_weight_gpm NUMERIC,
  colour        TEXT NOT NULL DEFAULT '',
  setup         JSONB NOT NULL DEFAULT '{}'::jsonb,           -- the set-up sheet for this run (product parameters plus what the setter recorded)
  setup_by      TEXT NOT NULL DEFAULT '',
  setup_at      TIMESTAMPTZ,
  beams         JSONB NOT NULL DEFAULT '{}'::jsonb,           -- prep jobs: beams made and their metres
  notes         TEXT NOT NULL DEFAULT '',
  created_by    TEXT NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ax_jobs_machine_idx ON ax_jobs (machine, status);
CREATE INDEX IF NOT EXISTS ax_jobs_dept_idx ON ax_jobs (dept, status);
CREATE INDEX IF NOT EXISTS ax_jobs_order_idx ON ax_jobs (order_id);
CREATE INDEX IF NOT EXISTS ax_jobs_line_idx ON ax_jobs (line_id);

-- Every period a job ran on a machine. Starting the next job closes the previous one (the cutting-table pattern).
CREATE TABLE IF NOT EXISTS ax_runs (
  id         SERIAL PRIMARY KEY,
  job_id     INTEGER NOT NULL,
  machine    TEXT NOT NULL,
  lane       INTEGER NOT NULL DEFAULT 1,
  heads      INTEGER NOT NULL DEFAULT 1,
  operator   TEXT NOT NULL DEFAULT '',
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at   TIMESTAMPTZ,
  metres     NUMERIC NOT NULL DEFAULT 0,
  end_kind   TEXT NOT NULL DEFAULT '',                         -- finished | replaced | paused
  note       TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ax_runs_job_idx ON ax_runs (job_id);
CREATE INDEX IF NOT EXISTS ax_runs_machine_idx ON ax_runs (machine, started_at);

CREATE TABLE IF NOT EXISTS ax_stops (
  id         SERIAL PRIMARY KEY,
  machine    TEXT NOT NULL,
  job_id     INTEGER,
  scope      TEXT NOT NULL DEFAULT 'machine',                  -- machine | head
  lane       INTEGER,
  dept       TEXT NOT NULL DEFAULT '',
  reason_id  INTEGER,
  reason     TEXT NOT NULL DEFAULT '',
  off_standard BOOLEAN NOT NULL DEFAULT FALSE,
  operator   TEXT NOT NULL DEFAULT '',
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at   TIMESTAMPTZ,
  note       TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ax_stops_machine_idx ON ax_stops (machine, started_at);
CREATE INDEX IF NOT EXISTS ax_stops_open_idx ON ax_stops (machine) WHERE ended_at IS NULL;

CREATE TABLE IF NOT EXISTS ax_output (
  id       SERIAL PRIMARY KEY,
  job_id   INTEGER NOT NULL,
  machine  TEXT NOT NULL DEFAULT '',
  lane     INTEGER,
  kind     TEXT NOT NULL DEFAULT 'metres',                      -- metres | beam | bobbin
  metres   NUMERIC NOT NULL DEFAULT 0,
  units    NUMERIC NOT NULL DEFAULT 0,                          -- beams or bobbins made
  operator TEXT NOT NULL DEFAULT '',
  at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  note     TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ax_output_job_idx ON ax_output (job_id);

CREATE TABLE IF NOT EXISTS ax_rejects (
  id           SERIAL PRIMARY KEY,
  job_id       INTEGER,
  order_id     INTEGER,
  line_id      INTEGER,
  product_code TEXT NOT NULL DEFAULT '',
  machine      TEXT NOT NULL DEFAULT '',
  dept         TEXT NOT NULL DEFAULT '',
  stage        TEXT NOT NULL DEFAULT 'machine',                 -- machine | packing
  head         INTEGER,
  kg           NUMERIC NOT NULL DEFAULT 0,
  metres       NUMERIC NOT NULL DEFAULT 0,                      -- worked out from the run's piece weight
  reason       TEXT NOT NULL DEFAULT '',
  rework       BOOLEAN NOT NULL DEFAULT FALSE,                  -- reworked and put back, not scrapped
  operator     TEXT NOT NULL DEFAULT '',
  at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  note         TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ax_rejects_at_idx ON ax_rejects (at);
CREATE INDEX IF NOT EXISTS ax_rejects_job_idx ON ax_rejects (job_id);

CREATE TABLE IF NOT EXISTS ax_waste (
  id       SERIAL PRIMARY KEY,
  dept     TEXT NOT NULL DEFAULT '',
  machine  TEXT NOT NULL DEFAULT '',
  job_id   INTEGER,
  category TEXT NOT NULL DEFAULT '',                            -- beam row, weft, warping, bobbins ...
  kg       NUMERIC NOT NULL DEFAULT 0,
  operator TEXT NOT NULL DEFAULT '',
  at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  note     TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ax_waste_at_idx ON ax_waste (at);

CREATE TABLE IF NOT EXISTS ax_checklist_entries (
  id       SERIAL PRIMARY KEY,
  def_code TEXT NOT NULL,
  job_id   INTEGER,
  machine  TEXT NOT NULL DEFAULT '',
  slot     TEXT NOT NULL DEFAULT '',                             -- the due time this answers: 09:00
  operator TEXT NOT NULL DEFAULT '',
  values   JSONB NOT NULL DEFAULT '{}'::jsonb,
  at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ax_checklist_entries_idx ON ax_checklist_entries (def_code, machine, at);

-- Raw materials: yarn, spandex, rubber, thread. By lot, in kg.
CREATE TABLE IF NOT EXISTS ax_materials (
  code     TEXT PRIMARY KEY,
  name     TEXT NOT NULL DEFAULT '',
  kind     TEXT NOT NULL DEFAULT 'yarn',
  unit     TEXT NOT NULL DEFAULT 'kg',
  min_qty  NUMERIC,
  max_qty  NUMERIC,
  supplier TEXT NOT NULL DEFAULT '',
  active   BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE INDEX IF NOT EXISTS ax_materials_kind_idx ON ax_materials (kind);

CREATE TABLE IF NOT EXISTS ax_mat_lots (
  id            SERIAL PRIMARY KEY,
  material_code TEXT NOT NULL,
  lot           TEXT NOT NULL DEFAULT '',
  label         TEXT NOT NULL UNIQUE,
  qty_in        NUMERIC NOT NULL DEFAULT 0,
  qty           NUMERIC NOT NULL DEFAULT 0,                     -- on hand
  location      TEXT NOT NULL DEFAULT '',
  supplier      TEXT NOT NULL DEFAULT '',
  po            TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'in_stock',               -- in_stock | empty | quarantine
  received_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  received_by   TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ax_mat_lots_code_idx ON ax_mat_lots (material_code, status);

CREATE TABLE IF NOT EXISTS ax_mat_txns (
  id            SERIAL PRIMARY KEY,
  material_code TEXT NOT NULL,
  lot_id        INTEGER,
  kind          TEXT NOT NULL,                                   -- receive | issue | return | adjust | count
  qty           NUMERIC NOT NULL,                                -- signed: issue is negative
  job_id        INTEGER,
  order_id      INTEGER,
  machine       TEXT NOT NULL DEFAULT '',
  by            TEXT NOT NULL DEFAULT '',
  at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  note          TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ax_mat_txns_code_idx ON ax_mat_txns (material_code, at);
CREATE INDEX IF NOT EXISTS ax_mat_txns_job_idx ON ax_mat_txns (job_id);

-- Which raw materials a product uses, so a plan can be checked against stock and "how much can I make" can be answered. Optional, filled in as Antex learns it.
CREATE TABLE IF NOT EXISTS ax_bom (
  product_code  TEXT NOT NULL,
  material_code TEXT NOT NULL,
  kg_per_100m   NUMERIC NOT NULL DEFAULT 0,
  PRIMARY KEY (product_code, material_code)
);

-- Finished stock: one row per labelled unit (spool, roll, box). A box holds smaller units through parent_id.
CREATE TABLE IF NOT EXISTS ax_units (
  id               SERIAL PRIMARY KEY,
  label            TEXT NOT NULL UNIQUE,                         -- the unique barcode
  kind             TEXT NOT NULL DEFAULT 'unit',                 -- unit | box
  product_code     TEXT NOT NULL DEFAULT '',
  product_name     TEXT NOT NULL DEFAULT '',
  packaging        TEXT NOT NULL DEFAULT '',
  metres           NUMERIC NOT NULL DEFAULT 0,
  gross_g          NUMERIC,
  tare_g           NUMERIC,
  net_g            NUMERIC,
  piece_weight_gpm NUMERIC,
  job_id           INTEGER,
  job_no           TEXT NOT NULL DEFAULT '',
  order_id         INTEGER,
  line_id          INTEGER,
  order_no         TEXT NOT NULL DEFAULT '',                      -- the order, or STOCK
  customer         TEXT NOT NULL DEFAULT '',
  machine          TEXT NOT NULL DEFAULT '',
  operator         TEXT NOT NULL DEFAULT '',
  packer           TEXT NOT NULL DEFAULT '',
  location         TEXT NOT NULL DEFAULT '',
  status           TEXT NOT NULL DEFAULT 'stock',                 -- stock | allocated | dispatched | void
  parent_id        INTEGER,
  dispatch_id      INTEGER,
  packed_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  note             TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ax_units_product_idx ON ax_units (product_code, status);
CREATE INDEX IF NOT EXISTS ax_units_order_idx ON ax_units (order_id);
CREATE INDEX IF NOT EXISTS ax_units_job_idx ON ax_units (job_id);
CREATE INDEX IF NOT EXISTS ax_units_parent_idx ON ax_units (parent_id);

CREATE TABLE IF NOT EXISTS ax_dispatches (
  id         SERIAL PRIMARY KEY,
  no         TEXT NOT NULL UNIQUE,                                -- DN-00001
  customer   TEXT NOT NULL DEFAULT '',
  order_id   INTEGER,
  courier    TEXT NOT NULL DEFAULT '',
  waybill    TEXT NOT NULL DEFAULT '',
  note       TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A supervisor sees and plans only their own department. Blank = every department (back office).
CREATE TABLE IF NOT EXISTS ax_user_scope (
  user_id TEXT PRIMARY KEY,
  depts   TEXT[] NOT NULL DEFAULT '{}'
);

-- Anything that happened, in plain words, for the order history and the audit trail of the planning board.
CREATE TABLE IF NOT EXISTS ax_events (
  id       SERIAL PRIMARY KEY,
  at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  kind     TEXT NOT NULL,
  order_id INTEGER,
  job_id   INTEGER,
  who      TEXT NOT NULL DEFAULT '',
  text     TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ax_events_order_idx ON ax_events (order_id, at);
CREATE INDEX IF NOT EXISTS ax_events_job_idx ON ax_events (job_id, at);
