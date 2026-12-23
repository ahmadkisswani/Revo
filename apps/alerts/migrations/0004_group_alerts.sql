-- Group invites and join requests in the Alerts list (ADR 0035). A new table, so the alerts
-- table (and its list of kinds) is never rebuilt; the list reads both.
CREATE TABLE group_alerts (
  id            TEXT PRIMARY KEY,
  recipient_id  TEXT NOT NULL,
  kind          TEXT NOT NULL CHECK (kind IN ('group_invite', 'group_request')),
  actor_id      TEXT NOT NULL,
  actor_name    TEXT NOT NULL,
  group_id      TEXT NOT NULL,
  group_name    TEXT NOT NULL,
  -- One alert per invite or request, however often it is sent again.
  dedupe_key    TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  read_at       TEXT
);
CREATE UNIQUE INDEX uq_group_alerts_dedupe ON group_alerts (recipient_id, dedupe_key);
CREATE INDEX idx_group_alerts_recipient ON group_alerts (recipient_id, created_at DESC, id DESC);
CREATE INDEX idx_group_alerts_unread ON group_alerts (recipient_id) WHERE read_at IS NULL;
