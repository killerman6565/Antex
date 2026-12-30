-- Their code in Sage, on the customer and the product, so a delivery note can be read by Sage later.
ALTER TABLE ax_customers ADD COLUMN IF NOT EXISTS sage_code TEXT NOT NULL DEFAULT '';
ALTER TABLE ax_products ADD COLUMN IF NOT EXISTS sage_code TEXT NOT NULL DEFAULT '';
