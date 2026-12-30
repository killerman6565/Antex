-- Orders close once everything on them has left (or is closed short), so the open list stays short however many years pass.
-- The six indexes are for the heavy lists (finished stock, dispatch, output by day and by machine, rejects by line).
CREATE INDEX IF NOT EXISTS ax_units_line_idx ON ax_units (line_id);
CREATE INDEX IF NOT EXISTS ax_units_dispatch_idx ON ax_units (dispatch_id);
CREATE INDEX IF NOT EXISTS ax_units_packed_idx ON ax_units (packed_at);
CREATE INDEX IF NOT EXISTS ax_rejects_line_idx ON ax_rejects (line_id);
CREATE INDEX IF NOT EXISTS ax_output_at_idx ON ax_output (at);
CREATE INDEX IF NOT EXISTS ax_output_machine_idx ON ax_output (machine, at);
ALTER TABLE ax_orders ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ;
ALTER TABLE ax_orders ADD COLUMN IF NOT EXISTS close_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE ax_order_lines ADD COLUMN IF NOT EXISTS closed_short_at TIMESTAMPTZ;
ALTER TABLE ax_order_lines ADD COLUMN IF NOT EXISTS closed_short_reason TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS ax_orders_open_due_idx ON ax_orders (due) WHERE closed_at IS NULL AND status <> 'cancelled';
-- Orders made before this: closed if every live line has already left to within the 2% the system allows. After this the program sets closed_at itself (ax/close.ts).
UPDATE ax_orders o SET closed_at = coalesce((SELECT max(d.created_at) FROM ax_dispatches d JOIN ax_units u ON u.dispatch_id = d.id WHERE u.order_id = o.id), o.updated_at)
 WHERE o.closed_at IS NULL AND o.status <> 'cancelled'
   AND EXISTS (SELECT 1 FROM ax_order_lines l WHERE l.order_id = o.id AND NOT l.cancelled)
   AND NOT EXISTS (SELECT 1 FROM ax_order_lines l WHERE l.order_id = o.id AND NOT l.cancelled
        AND (l.qty <= 0 OR coalesce((SELECT sum(u.metres) FROM ax_units u WHERE u.line_id = l.id AND u.kind = 'unit' AND u.status = 'dispatched'), 0) < l.qty * 0.98));
