-- Phone notifications (ADR 0032). New tables only.
CREATE TABLE push_subscriptions (
  endpoint    TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_push_subscriptions_account ON push_subscriptions (account_id, created_at);

-- What each person wants to hear about, as JSON (PushPrefs).
CREATE TABLE push_settings (
  account_id  TEXT PRIMARY KEY,
  prefs       TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

-- The newest notification per person and kind: the phone asks for it when a push arrives
-- (pushes carry no content), and pushed_at spaces pushes out (one for many likes).
CREATE TABLE push_latest (
  account_id  TEXT NOT NULL,
  kind        TEXT NOT NULL,
  actor       TEXT NOT NULL DEFAULT '',
  url         TEXT NOT NULL,
  extra       TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL,
  pushed_at   TEXT,
  PRIMARY KEY (account_id, kind)
);
CREATE INDEX idx_push_latest_account ON push_latest (account_id, created_at DESC);
