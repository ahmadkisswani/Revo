-- Posts with photos, likes and comments, and the posts module's outbox and processed events.

CREATE TABLE posts (
  id              TEXT PRIMARY KEY,
  -- 'post': written by a person. 'car_added': made by Revo from a car.added event.
  kind            TEXT NOT NULL DEFAULT 'post' CHECK (kind IN ('post', 'car_added')),
  author_id       TEXT NOT NULL,
  -- Name when posted, so the feed needs no call to another module.
  author_name     TEXT NOT NULL,
  body            TEXT,
  car_id          TEXT,
  -- Car title when posted ("2003 BMW 330i"); stays readable if the car leaves the garage.
  car_title       TEXT,
  -- Kept up to date in the same transaction as every like and comment.
  like_count      INTEGER NOT NULL DEFAULT 0,
  comment_count   INTEGER NOT NULL DEFAULT 0,
  -- The event that made an automatic post; unique, so a redelivered event cannot make two.
  source_event_id TEXT UNIQUE,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  edited_at       TEXT,
  deleted_at      TEXT,
  CHECK ((car_id IS NULL) = (car_title IS NULL))
);
-- The feed: everyone's newest first, keyset on (created_at, id).
CREATE INDEX idx_posts_feed ON posts (created_at DESC, id DESC) WHERE deleted_at IS NULL;
-- One person's posts.
CREATE INDEX idx_posts_author ON posts (author_id, created_at DESC, id DESC) WHERE deleted_at IS NULL;

-- Up to 4 photos per post, in order.
CREATE TABLE post_photos (
  post_id     TEXT NOT NULL REFERENCES posts (id),
  photo_id    TEXT NOT NULL,
  position    INTEGER NOT NULL,
  PRIMARY KEY (post_id, photo_id)
);
CREATE INDEX idx_post_photos_order ON post_photos (post_id, position);

-- One like per person per post. The key also answers "which of these posts did I like?".
CREATE TABLE likes (
  post_id     TEXT NOT NULL REFERENCES posts (id),
  account_id  TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (post_id, account_id)
) WITHOUT ROWID;

CREATE TABLE comments (
  id           TEXT PRIMARY KEY,
  post_id      TEXT NOT NULL REFERENCES posts (id),
  author_id    TEXT NOT NULL,
  author_name  TEXT NOT NULL,
  body         TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  deleted_at   TEXT
);
-- Comments under a post, oldest first, keyset on (created_at, id).
CREATE INDEX idx_comments_post ON comments (post_id, created_at, id) WHERE deleted_at IS NULL;

-- Events this module publishes (post.created), with the reliable-outbox columns from the start.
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

-- Events already applied (car.added), so a redelivered message is a no-op.
CREATE TABLE processed_events (
  event_id     TEXT PRIMARY KEY,
  processed_at TEXT NOT NULL
);
