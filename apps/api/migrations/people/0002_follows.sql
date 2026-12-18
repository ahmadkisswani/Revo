-- Following people (sprint 5). Adds tables and columns only; nothing is removed.
CREATE TABLE follows (
  follower_id  TEXT NOT NULL,
  followee_id  TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  PRIMARY KEY (follower_id, followee_id),
  CHECK (follower_id <> followee_id)
);
-- "Who follows this person", newest first.
CREATE INDEX idx_follows_followee ON follows (followee_id, created_at DESC);

-- Counts kept on the profile so a profile page is one row.
ALTER TABLE profiles ADD COLUMN followers_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE profiles ADD COLUMN following_count INTEGER NOT NULL DEFAULT 0;

-- People now publish events (person.followed), same outbox shape as every module.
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
