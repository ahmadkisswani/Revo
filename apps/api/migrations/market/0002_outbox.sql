-- The market module's outbox (ADR 0017): listing changes reach the search service as events,
-- saved in the same transaction as the change. Same shape as the other modules' outboxes.
CREATE TABLE outbox (
  id              TEXT PRIMARY KEY,
  type            TEXT NOT NULL,
  payload         TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  sent_at         TEXT,
  attempts        INTEGER NOT NULL DEFAULT 0,
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'parked')),
  claimed_until   TEXT,
  last_attempt_at TEXT,
  last_error      TEXT
);
CREATE INDEX idx_outbox_pending ON outbox (created_at) WHERE status = 'pending';
