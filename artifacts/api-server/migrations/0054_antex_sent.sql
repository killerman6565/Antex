-- Goods sent, in one place. Every delivery note has lines (what, how much, for which order line), whether the packs were
-- scanned or the quantity was typed from the agent's own note.
ALTER TABLE ax_dispatches ADD COLUMN IF NOT EXISTS kind      TEXT NOT NULL DEFAULT 'customer';   -- customer | transfer | agent
ALTER TABLE ax_dispatches ADD COLUMN IF NOT EXISTS warehouse TEXT NOT NULL DEFAULT 'durban';     -- where the goods left from
ALTER TABLE ax_dispatches ADD COLUMN IF NOT EXISTS their_ref TEXT NOT NULL DEFAULT '';           -- the agent's own note number
ALTER TABLE ax_dispatches ADD COLUMN IF NOT EXISTS left_on   DATE;                               -- the day the goods left, when that is not the day it was typed

CREATE TABLE IF NOT EXISTS ax_dispatch_lines (
  id           SERIAL PRIMARY KEY,
  dispatch_id  INTEGER NOT NULL REFERENCES ax_dispatches(id) ON DELETE CASCADE,
  order_id     INTEGER,
  line_id      INTEGER,
  product_code TEXT NOT NULL,
  product_name TEXT NOT NULL DEFAULT '',
  qty          NUMERIC NOT NULL,
  unit         TEXT NOT NULL DEFAULT 'm',
  packs        INTEGER
);
CREATE INDEX IF NOT EXISTS ax_dispatch_lines_note_idx  ON ax_dispatch_lines (dispatch_id);
CREATE INDEX IF NOT EXISTS ax_dispatch_lines_order_idx ON ax_dispatch_lines (order_id, line_id);

-- notes made before this change
INSERT INTO ax_dispatch_lines (dispatch_id, order_id, line_id, product_code, product_name, qty, unit, packs)
SELECT u.dispatch_id, u.order_id, u.line_id, u.product_code, max(u.product_name), coalesce(sum(u.metres), 0), 'm', count(*)
  FROM ax_units u
 WHERE u.status = 'dispatched' AND u.kind = 'unit' AND EXISTS (SELECT 1 FROM ax_dispatches d WHERE d.id = u.dispatch_id)
   AND NOT EXISTS (SELECT 1 FROM ax_dispatch_lines x WHERE x.dispatch_id = u.dispatch_id)
 GROUP BY u.dispatch_id, u.order_id, u.line_id, u.product_code;

-- What has reached customers, for each order line. A transfer between our own stock places is not a sale.
CREATE OR REPLACE VIEW ax_line_sent AS
SELECT l.order_id, l.line_id, sum(l.qty) AS qty,
       min(coalesce((d.left_on + time '12:00') AT TIME ZONE 'Africa/Johannesburg', d.created_at)) AS first_at,
       max(coalesce((d.left_on + time '12:00') AT TIME ZONE 'Africa/Johannesburg', d.created_at)) AS last_at
  FROM ax_dispatch_lines l JOIN ax_dispatches d ON d.id = l.dispatch_id
 WHERE d.cancelled_at IS NULL AND d.kind <> 'transfer'
 GROUP BY l.order_id, l.line_id;
