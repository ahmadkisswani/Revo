-- A group post can carry a shared post or Market listing, shown as a card (ADR 0051).
-- Adds columns only; existing posts share nothing.
ALTER TABLE posts ADD COLUMN shared_kind TEXT CHECK (shared_kind IN ('post', 'listing'));
ALTER TABLE posts ADD COLUMN shared_id TEXT;
-- "Did I already share this into this group?" and "how many shares this hour?".
CREATE INDEX idx_posts_shared ON posts (author_id, shared_id, group_id) WHERE shared_id IS NOT NULL AND deleted_at IS NULL;
