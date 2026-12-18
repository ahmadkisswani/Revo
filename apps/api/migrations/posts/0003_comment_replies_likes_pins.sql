-- Better comments (sprint 8). Adds columns and tables only; nothing is removed.
ALTER TABLE comments ADD COLUMN parent_id TEXT REFERENCES comments (id);
ALTER TABLE comments ADD COLUMN edited_at TEXT;
ALTER TABLE comments ADD COLUMN like_count INTEGER NOT NULL DEFAULT 0;
CREATE INDEX idx_comments_parent ON comments (parent_id, created_at, id) WHERE deleted_at IS NULL;

CREATE TABLE comment_likes (
  comment_id  TEXT NOT NULL REFERENCES comments (id),
  account_id  TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (comment_id, account_id)
);

-- The post's author can pin one comment to the top.
ALTER TABLE posts ADD COLUMN pinned_comment_id TEXT;
