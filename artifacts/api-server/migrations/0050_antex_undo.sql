-- Undoing things properly: what happened to a voided pack, a cancelled delivery note that keeps its number and what was on it, and goods that came back.
ALTER TABLE ax_units ADD COLUMN IF NOT EXISTS void_outcome  TEXT NOT NULL DEFAULT '';   -- wrong_label | unpacked | scrapped | lost ('' = voided before this was asked)
ALTER TABLE ax_units ADD COLUMN IF NOT EXISTS returned_from INTEGER;                    -- the delivery note these goods came back from
ALTER TABLE ax_units ADD COLUMN IF NOT EXISTS returned_at   TIMESTAMPTZ;
ALTER TABLE ax_dispatches ADD COLUMN IF NOT EXISTS cancelled_at  TIMESTAMPTZ;
ALTER TABLE ax_dispatches ADD COLUMN IF NOT EXISTS cancelled_by  TEXT NOT NULL DEFAULT '';
ALTER TABLE ax_dispatches ADD COLUMN IF NOT EXISTS cancel_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE ax_dispatches ADD COLUMN IF NOT EXISTS cancelled_units JSONB;               -- what was on the note when it was cancelled
CREATE INDEX IF NOT EXISTS ax_units_returned_idx ON ax_units (returned_from) WHERE returned_from IS NOT NULL;
