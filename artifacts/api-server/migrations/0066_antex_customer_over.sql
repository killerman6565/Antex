-- How much over an order a customer will take, in percent. Empty means no rule was given, and nothing changes.
ALTER TABLE ax_customers ADD COLUMN IF NOT EXISTS over_pct NUMERIC;
