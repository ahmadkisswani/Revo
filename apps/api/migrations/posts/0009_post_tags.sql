-- Hashtags on public posts (ADR 0038). New table only; posts are unchanged.
-- Group posts never get rows, so their tags stay inside the group.
CREATE TABLE post_tags (
  post_id     TEXT NOT NULL REFERENCES posts (id),
  tag         TEXT NOT NULL,
  -- Copied from the post, so trending needs no join.
  author_id   TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (post_id, tag)
) WITHOUT ROWID;
-- A tag's posts, newest first.
CREATE INDEX idx_post_tags_tag ON post_tags (tag, created_at DESC, post_id DESC);
-- Trending reads only the last 7 days.
CREATE INDEX idx_post_tags_recent ON post_tags (created_at);
