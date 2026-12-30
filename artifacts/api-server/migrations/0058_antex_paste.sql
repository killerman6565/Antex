-- One paste box for facts from Excel, with an undo. Piece length is here too, for products sold by the piece.
ALTER TABLE ax_products ADD COLUMN IF NOT EXISTS piece_len_cm NUMERIC;
CREATE TABLE IF NOT EXISTS ax_imports (
  id        SERIAL PRIMARY KEY,
  at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  by        TEXT NOT NULL DEFAULT '',
  summary   TEXT NOT NULL DEFAULT '',
  undo      JSONB NOT NULL DEFAULT '[]'::jsonb,   -- what each value was, and what it became
  undone_at TIMESTAMPTZ,
  undone_by TEXT NOT NULL DEFAULT ''
);
