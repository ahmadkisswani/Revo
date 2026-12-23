-- Reports from people, and appeals against suspensions (ADR 0031).
CREATE TABLE reports (
  id           TEXT PRIMARY KEY,
  reporter_id  TEXT NOT NULL,
  kind         TEXT NOT NULL CHECK (kind IN ('post', 'comment', 'listing', 'person', 'group', 'message')),
  target_id    TEXT NOT NULL,
  -- For comments and messages: the post or chat they're in (to find and remove them).
  parent_id    TEXT,
  owner_id     TEXT NOT NULL,
  reason       TEXT NOT NULL CHECK (reason IN ('spam', 'hate', 'harassment', 'sexual', 'violence', 'scam', 'other')),
  note         TEXT NOT NULL DEFAULT '',
  snippet      TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'dismissed', 'removed')),
  created_at   TEXT NOT NULL,
  resolved_at  TEXT,
  resolved_by  TEXT,
  UNIQUE (reporter_id, kind, target_id)
);
CREATE INDEX idx_reports_open ON reports (status, kind, target_id) WHERE status = 'open';

CREATE TABLE appeals (
  id          TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL,
  text        TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'rejected')),
  created_at  TEXT NOT NULL,
  decided_at  TEXT,
  decided_by  TEXT
);
CREATE INDEX idx_appeals_status ON appeals (status, created_at);
CREATE INDEX idx_appeals_account ON appeals (account_id, created_at);
