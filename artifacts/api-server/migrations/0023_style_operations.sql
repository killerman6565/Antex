-- Round R8: the operation bulletin of a style. One list of operations with the standard time and the machine type each needs, copied from the garment type's benchmark and then edited.
-- The sum is the style's SMV (so costing, targets and efficiency use one number); the list drives line balancing, the machines and skills a line needs, the work instruction shown on the tablet, and defects by operation.
CREATE TABLE IF NOT EXISTS style_operations (
  id              BIGSERIAL PRIMARY KEY,
  style_id        TEXT NOT NULL,
  position        INTEGER NOT NULL DEFAULT 0,
  name            TEXT NOT NULL,
  operation_id    TEXT NOT NULL DEFAULT '',
  machine_type_id TEXT NOT NULL DEFAULT '',
  seconds         NUMERIC NOT NULL DEFAULT 0,
  skill_level     INTEGER NOT NULL DEFAULT 3,
  instruction     TEXT NOT NULL DEFAULT '',
  photo_path      TEXT NOT NULL DEFAULT '',
  source          TEXT NOT NULL DEFAULT 'manual',   -- manual, benchmark (copied from the garment type)
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS style_operations_style_idx ON style_operations (style_id, position);
