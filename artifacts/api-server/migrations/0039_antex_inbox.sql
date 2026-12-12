-- Antex order inbox: every order request that arrives (pasted by a clerk, or posted by a forwarding rule) is kept in one list
-- until someone turns it into an order or dismisses it, so a request cannot be lost when one person is away.
CREATE TABLE IF NOT EXISTS ax_inbox (
  id           SERIAL PRIMARY KEY,
  received_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  mailbox      TEXT NOT NULL DEFAULT '',
  from_addr    TEXT NOT NULL DEFAULT '',
  subject      TEXT NOT NULL DEFAULT '',
  body         TEXT NOT NULL DEFAULT '',
  source       TEXT NOT NULL DEFAULT 'pasted',
  status       TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','converted','dismissed')),
  order_id     INT,
  order_no     TEXT NOT NULL DEFAULT '',
  parsed       JSONB,
  note         TEXT NOT NULL DEFAULT '',
  handled_by   TEXT NOT NULL DEFAULT '',
  handled_at   TIMESTAMPTZ,
  created_by   TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ax_inbox_status_idx ON ax_inbox (status, received_at DESC);
