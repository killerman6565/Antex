-- Business rules a factory sets for itself (lead times, invoice defaults, accounting package, currencies). One row per setting; the code
-- holds the defaults, so a database with no rows behaves as before.
CREATE TABLE IF NOT EXISTS app_settings (
  key         TEXT PRIMARY KEY,
  value       JSONB NOT NULL,
  updated_by  TEXT NOT NULL DEFAULT '',
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Exchange rates to the base currency (rand). One current rate per currency; the rate in force when an invoice is issued is kept on the invoice.
CREATE TABLE IF NOT EXISTS fx_rates (
  currency    TEXT PRIMARY KEY,
  rate        NUMERIC(14,6) NOT NULL CHECK (rate > 0),
  as_of       DATE NOT NULL DEFAULT CURRENT_DATE,
  updated_by  TEXT NOT NULL DEFAULT ''
);

ALTER TABLE invoices ADD COLUMN IF NOT EXISTS fx_rate NUMERIC(14,6) NOT NULL DEFAULT 1;
