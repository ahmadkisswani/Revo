-- The posts module's own copy of blocks, kept up to date from person.blocked events (ADR 0018),
-- so feeds and comments hide blocked people without reading the people database.
CREATE TABLE blocks (
  blocker_id  TEXT NOT NULL,
  blocked_id  TEXT NOT NULL,
  blocking    INTEGER NOT NULL,
  -- An older event never overwrites a newer one.
  changed_at  TEXT NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id)
);
CREATE INDEX idx_post_blocks_blocked ON blocks (blocked_id);
