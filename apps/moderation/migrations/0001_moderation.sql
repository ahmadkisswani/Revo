-- The moderation service's own database (ADR 0016).

-- One row per blocked attempt. The excerpt (at most 280 characters, never published) is kept
-- so a person can appeal and someone can check the decision.
CREATE TABLE strikes (
  id          TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL,
  category    TEXT NOT NULL CHECK (category IN ('words', 'hate', 'sexual', 'child', 'violence')),
  excerpt     TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_strikes_account ON strikes (account_id, created_at);

-- Warnings and suspensions, newest last. A suspension's `until` of 9999-… means a ban.
CREATE TABLE actions (
  id          TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('warning', 'suspension')),
  until       TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_actions_account ON actions (account_id, created_at);

-- How many AI checks ran each day (UTC), to stay inside Workers AI's free daily share.
CREATE TABLE ai_usage (
  day     TEXT PRIMARY KEY,
  checks  INTEGER NOT NULL
);
