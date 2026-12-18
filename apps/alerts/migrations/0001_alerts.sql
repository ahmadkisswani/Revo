-- Alerts: "Rami liked your post", "Dana commented", "Fadi started following you".
-- Made from events of other modules; this module never reads their databases.
CREATE TABLE alerts (
  id              TEXT PRIMARY KEY,
  recipient_id    TEXT NOT NULL,
  kind            TEXT NOT NULL CHECK (kind IN ('like', 'comment', 'follow')),
  actor_id        TEXT NOT NULL,
  actor_name      TEXT NOT NULL,
  post_id         TEXT,
  snippet         TEXT,
  -- One alert per like or follow, however often someone taps the button.
  dedupe_key      TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  read_at         TEXT
);
CREATE UNIQUE INDEX uq_alerts_dedupe ON alerts (recipient_id, dedupe_key);
CREATE INDEX idx_alerts_recipient ON alerts (recipient_id, created_at DESC, id DESC);
CREATE INDEX idx_alerts_unread ON alerts (recipient_id) WHERE read_at IS NULL;

CREATE TABLE processed_events (
  event_id     TEXT PRIMARY KEY,
  processed_at TEXT NOT NULL
);
