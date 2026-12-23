-- Posts can belong to a group (ADR 0030). Adds a column only; existing posts stay outside groups.
ALTER TABLE posts ADD COLUMN group_id TEXT;
CREATE INDEX idx_posts_group ON posts (group_id, created_at DESC, id DESC) WHERE group_id IS NOT NULL AND deleted_at IS NULL;
