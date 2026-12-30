-- Measured speed per product, worked out when a job finishes (ax/speeds.ts), so no screen has to add up every run ever made.
CREATE TABLE IF NOT EXISTS ax_speeds (
  product_code TEXT PRIMARY KEY,
  runs         INTEGER NOT NULL DEFAULT 0,          -- the finished runs the speed is taken from (at most the last 10)
  metres       NUMERIC NOT NULL DEFAULT 0,
  head_min     NUMERIC NOT NULL DEFAULT 0,          -- working minutes less stops, times heads
  m_per_min    NUMERIC,                             -- the middle value of those runs, per head
  accepted_at  TIMESTAMPTZ,                         -- somebody said a figure far from the product's own speed is right
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
