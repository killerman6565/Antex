-- The minute rate is worked out: yearly cost / (machine minutes of the machines ticked for it x weeks x efficiency).
ALTER TABLE ax_machines ADD COLUMN IF NOT EXISTS in_rate BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE ax_departments ADD COLUMN IF NOT EXISTS yearly_cost NUMERIC;
-- The rate was worked out over 47 machines of 2,490 minutes a week, which is the knitting machines. To be confirmed by Antex.
UPDATE ax_machines SET in_rate = TRUE WHERE dept = 'knitting' AND kind = 'production' AND active;
