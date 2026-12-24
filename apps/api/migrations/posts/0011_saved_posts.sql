-- Saved posts (bookmark): private to the person who saved. New table only.
CREATE TABLE saved_posts (
  account_id  TEXT NOT NULL,
  post_id     TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (account_id, post_id)
) WITHOUT ROWID;
CREATE INDEX idx_saved_posts_recent ON saved_posts (account_id, created_at DESC);
