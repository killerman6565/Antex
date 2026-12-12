-- 0003 masters (ERP build, phase 2): organisation lists, customers, vendors, styles, sales price lists.
-- Additive only. Safe to run twice. Nothing here touches an older table; the job columns are in 0004.
--
-- Ids are TEXT so the ids already in ref_data (customers, garments, lines) can be kept. Documents use BIGSERIAL.

-- Organisation lists (Settings, Organisation).
CREATE TABLE IF NOT EXISTS seasons (
  id     TEXT PRIMARY KEY,
  code   TEXT NOT NULL UNIQUE,
  name   TEXT NOT NULL,
  starts DATE,
  ends   DATE,
  active BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE TABLE IF NOT EXISTS divisions (
  id     TEXT PRIMARY KEY,
  code   TEXT NOT NULL UNIQUE,
  name   TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE TABLE IF NOT EXISTS departments (
  id          TEXT PRIMARY KEY,
  code        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  division_id TEXT NOT NULL DEFAULT '',
  active      BOOLEAN NOT NULL DEFAULT TRUE
);
-- cp_template_id is the critical path template this category uses (templates arrive in phase 4a).
CREATE TABLE IF NOT EXISTS categories (
  id             TEXT PRIMARY KEY,
  code           TEXT NOT NULL UNIQUE,
  name           TEXT NOT NULL,
  cp_template_id INTEGER,
  active         BOOLEAN NOT NULL DEFAULT TRUE
);

-- Customers. The name is unique ignoring case, so "Karoo Outfitters" and "karoo outfitters" are one customer.
-- ship_to is a list of {code, name, address, dc}; contacts is a list of {name, email, phone, role}.
CREATE TABLE IF NOT EXISTS customers (
  id                  TEXT PRIMARY KEY,
  code                TEXT NOT NULL UNIQUE,
  name                TEXT NOT NULL,
  vat_no              TEXT NOT NULL DEFAULT '',
  currency            TEXT NOT NULL DEFAULT 'ZAR',
  payment_terms_days  INTEGER NOT NULL DEFAULT 30,
  vat_treatment       TEXT NOT NULL DEFAULT 'STANDARD',
  ship_to             JSONB NOT NULL DEFAULT '[]'::jsonb,
  contacts            JSONB NOT NULL DEFAULT '[]'::jsonb,
  active              BOOLEAN NOT NULL DEFAULT TRUE,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS customers_name_lower_idx ON customers (lower(name));

-- Vendors: fabric and trim suppliers, CMT contractors, outwork and service providers.
CREATE TABLE IF NOT EXISTS vendors (
  id                        TEXT PRIMARY KEY,
  code                      TEXT NOT NULL UNIQUE,
  name                      TEXT NOT NULL,
  kind                      TEXT NOT NULL DEFAULT 'fabric',
  country                   TEXT NOT NULL DEFAULT 'South Africa',
  calendar_id               TEXT NOT NULL DEFAULT '',
  currency                  TEXT NOT NULL DEFAULT 'ZAR',
  capacity_minutes_per_day  NUMERIC(12,2),
  lead_days_default         INTEGER,
  contacts                  JSONB NOT NULL DEFAULT '[]'::jsonb,
  active                    BOOLEAN NOT NULL DEFAULT TRUE,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS vendors_name_lower_idx ON vendors (lower(name));

-- What a customer calls our sizes, colours, styles and barcodes (and the reverse).
CREATE TABLE IF NOT EXISTS xrefs (
  id          BIGSERIAL PRIMARY KEY,
  customer_id TEXT NOT NULL,
  kind        TEXT NOT NULL,
  our_value   TEXT NOT NULL,
  their_value TEXT NOT NULL,
  active      BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE INDEX IF NOT EXISTS xrefs_customer_idx ON xrefs (customer_id, kind);

-- Size scales (S M L XL, 28 30 32, 3-4 5-6 7-8 ...).
CREATE TABLE IF NOT EXISTS size_scales (
  id   TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS size_scale_sizes (
  scale_id TEXT NOT NULL,
  size     TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (scale_id, size)
);

-- Styles. A style belongs to a customer; the style number is unique per customer (two customers may both have a "Golfer").
-- garment_type_id is the id of the garment type in ref_data (its SMV is the standard minutes). status runs
-- development, sampling, fit_approved, sealed, adopted, dropped.
CREATE TABLE IF NOT EXISTS styles (
  id              TEXT PRIMARY KEY,
  style_no        TEXT NOT NULL,
  name            TEXT NOT NULL DEFAULT '',
  description     TEXT NOT NULL DEFAULT '',
  customer_id     TEXT NOT NULL DEFAULT '',
  garment_type_id TEXT NOT NULL DEFAULT '',
  season_id       TEXT NOT NULL DEFAULT '',
  division_id     TEXT NOT NULL DEFAULT '',
  department_id   TEXT NOT NULL DEFAULT '',
  category_id     TEXT NOT NULL DEFAULT '',
  size_scale_id   TEXT NOT NULL DEFAULT '',
  smv             NUMERIC(8,2),
  smv_source      TEXT NOT NULL DEFAULT '',
  royalty         TEXT NOT NULL DEFAULT '',
  status          TEXT NOT NULL DEFAULT 'development',
  revision        INTEGER NOT NULL DEFAULT 1,
  is_repeat       BOOLEAN NOT NULL DEFAULT FALSE,
  spec            JSONB NOT NULL DEFAULT '{}'::jsonb,
  image_path      TEXT NOT NULL DEFAULT '',
  notes           TEXT NOT NULL DEFAULT '',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS styles_customer_no_idx ON styles (customer_id, lower(style_no));
CREATE INDEX IF NOT EXISTS styles_status_idx ON styles (status);

CREATE TABLE IF NOT EXISTS style_colourways (
  id         TEXT PRIMARY KEY,
  style_id   TEXT NOT NULL,
  code       TEXT NOT NULL DEFAULT '',
  name       TEXT NOT NULL DEFAULT '',
  image_path TEXT NOT NULL DEFAULT '',
  position   INTEGER NOT NULL DEFAULT 0,
  active     BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE UNIQUE INDEX IF NOT EXISTS style_colourways_style_code_idx ON style_colourways (style_id, lower(code));

-- One row per style, colourway and size once sizes are used (made when the first order is sized).
CREATE TABLE IF NOT EXISTS skus (
  id            TEXT PRIMARY KEY,
  sku_code      TEXT NOT NULL UNIQUE,
  style_id      TEXT NOT NULL,
  colourway_id  TEXT NOT NULL DEFAULT '',
  size          TEXT NOT NULL DEFAULT '',
  barcode       TEXT NOT NULL DEFAULT '',
  selling_price NUMERIC(14,2),
  cost_price    NUMERIC(14,2)
);

-- Bill of materials. A BOM is for the whole style (colourway_id empty) or one colourway. Lines point at an item once the
-- items catalogue exists (phase 5a); until then a line carries the item code and description as text.
CREATE TABLE IF NOT EXISTS style_boms (
  id           BIGSERIAL PRIMARY KEY,
  style_id     TEXT NOT NULL,
  colourway_id TEXT NOT NULL DEFAULT '',
  version      INTEGER NOT NULL DEFAULT 1,
  status       TEXT NOT NULL DEFAULT 'draft',
  approved_by  TEXT NOT NULL DEFAULT '',
  approved_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS style_boms_style_idx ON style_boms (style_id);
CREATE TABLE IF NOT EXISTS style_bom_lines (
  id          BIGSERIAL PRIMARY KEY,
  bom_id      BIGINT NOT NULL,
  position    INTEGER NOT NULL DEFAULT 0,
  kind        TEXT NOT NULL DEFAULT 'fabric',
  item_id     TEXT NOT NULL DEFAULT '',
  item_code   TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  colour      TEXT NOT NULL DEFAULT '',
  consumption NUMERIC(12,4) NOT NULL DEFAULT 0,
  wastage_pct NUMERIC(6,2) NOT NULL DEFAULT 0,
  uom         TEXT NOT NULL DEFAULT 'm',
  width       TEXT NOT NULL DEFAULT '',
  position_on TEXT NOT NULL DEFAULT '',
  instruction TEXT NOT NULL DEFAULT '',
  unit_cost   NUMERIC(14,4),
  size_breaks JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS style_bom_lines_bom_idx ON style_bom_lines (bom_id);

-- Points of measure with tolerances, and the value for each size. The online inspection sheet is this list.
CREATE TABLE IF NOT EXISTS style_spec_points (
  id              BIGSERIAL PRIMARY KEY,
  style_id        TEXT NOT NULL,
  code            TEXT NOT NULL DEFAULT '',
  name            TEXT NOT NULL,
  tolerance_minus NUMERIC(8,2) NOT NULL DEFAULT 0,
  tolerance_plus  NUMERIC(8,2) NOT NULL DEFAULT 0,
  position        INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS style_spec_points_style_idx ON style_spec_points (style_id);
CREATE TABLE IF NOT EXISTS style_spec_values (
  spec_point_id BIGINT NOT NULL,
  size          TEXT NOT NULL,
  value         NUMERIC(10,2),
  PRIMARY KEY (spec_point_id, size)
);

-- Samples and approvals: proto, fit, pp, seal.
CREATE TABLE IF NOT EXISTS style_samples (
  id           BIGSERIAL PRIMARY KEY,
  style_id     TEXT NOT NULL,
  kind         TEXT NOT NULL DEFAULT 'proto',
  round        INTEGER NOT NULL DEFAULT 1,
  requested_at DATE,
  sent_at      DATE,
  outcome      TEXT NOT NULL DEFAULT 'pending',
  comments     TEXT NOT NULL DEFAULT '',
  photo_path   TEXT NOT NULL DEFAULT '',
  by_user      TEXT NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS style_samples_style_idx ON style_samples (style_id);

-- How many options we planned per customer, season and category (compared with what was adopted).
CREATE TABLE IF NOT EXISTS range_plans (
  id              BIGSERIAL PRIMARY KEY,
  customer_id     TEXT NOT NULL DEFAULT '',
  season_id       TEXT NOT NULL DEFAULT '',
  category_id     TEXT NOT NULL DEFAULT '',
  planned_options INTEGER NOT NULL DEFAULT 0,
  price_band      TEXT NOT NULL DEFAULT '',
  channel         TEXT NOT NULL DEFAULT '',
  notes           TEXT NOT NULL DEFAULT ''
);

-- Price lists by customer and season. A line prices a style (sku_id stays empty until prices are by size).
CREATE TABLE IF NOT EXISTS price_lists (
  id          BIGSERIAL PRIMARY KEY,
  customer_id TEXT NOT NULL DEFAULT '',
  season_id   TEXT NOT NULL DEFAULT '',
  name        TEXT NOT NULL DEFAULT '',
  valid_from  DATE,
  valid_to    DATE
);
CREATE TABLE IF NOT EXISTS price_list_lines (
  id            BIGSERIAL PRIMARY KEY,
  price_list_id BIGINT NOT NULL,
  style_id      TEXT NOT NULL DEFAULT '',
  sku_id        TEXT NOT NULL DEFAULT '',
  price         NUMERIC(14,2) NOT NULL DEFAULT 0,
  currency      TEXT NOT NULL DEFAULT 'ZAR'
);
CREATE INDEX IF NOT EXISTS price_list_lines_list_idx ON price_list_lines (price_list_id);

-- Records which one-off backfills have run (customers, styles and job links from the existing orders), so each runs once.
CREATE TABLE IF NOT EXISTS masters_backfill (
  name TEXT PRIMARY KEY,
  at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
