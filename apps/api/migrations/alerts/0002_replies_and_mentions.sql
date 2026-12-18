-- Two more kinds of alert. SQLite cannot change a CHECK, so the table is rebuilt with the same rows.
CREATE TABLE alerts_new (
  id              TEXT PRIMARY KEY,
  recipient_id    TEXT NOT NULL,
  kind            TEXT NOT NULL CHECK (kind IN ('like', 'comment', 'follow', 'reply', 'mention')),
  actor_id        TEXT NOT NULL,
  actor_name      TEXT NOT NULL,
  post_id         TEXT,
  snippet         TEXT,
  dedupe_key      TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  read_at         TEXT
);
INSERT INTO alerts_new SELECT id, recipient_id, kind, actor_id, actor_name, post_id, snippet, dedupe_key, created_at, read_at FROM alerts;
DROP TABLE alerts;
ALTER TABLE alerts_new RENAME TO alerts;
CREATE UNIQUE INDEX uq_alerts_dedupe ON alerts (recipient_id, dedupe_key);
CREATE INDEX idx_alerts_recipient ON alerts (recipient_id, created_at DESC, id DESC);
CREATE INDEX idx_alerts_unread ON alerts (recipient_id) WHERE read_at IS NULL;
