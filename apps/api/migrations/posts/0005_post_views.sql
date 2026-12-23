-- Posts each person has seen, and for how long (For you, ADR 0023). Seen posts rank lower in
-- For you. Private: only used for the person's own feed; Reset on "Your interests" clears it.
CREATE TABLE post_views (
  account_id  TEXT NOT NULL,
  post_id     TEXT NOT NULL,
  -- Total time on screen, in milliseconds.
  ms          INTEGER NOT NULL DEFAULT 0,
  seen_at     TEXT NOT NULL,
  PRIMARY KEY (account_id, post_id)
);
