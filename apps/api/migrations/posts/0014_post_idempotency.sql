-- Retries of a new post (ADR 0078): the Idempotency-Key a phone or browser sent, and the post it
-- made. A repeat with the same key (per author) returns that post instead of a second one.
-- The primary key makes two requests racing with one key end with one post. Rows older than a
-- day are not used and are removed when the same author posts again (and with the account).
CREATE TABLE post_idempotency (
  author_id TEXT NOT NULL,
  key TEXT NOT NULL,
  post_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (author_id, key)
);
