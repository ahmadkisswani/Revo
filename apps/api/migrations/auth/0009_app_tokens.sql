-- Phone app sign-in (ADR 0074). Additive only: two new columns and one new table.
-- A phone's sign-in is a session like a browser's (one row per signed-in device); the app also
-- says which phone it is, so "Signed-in devices" can name it and a refresh token only works there.
ALTER TABLE sessions ADD COLUMN device_id TEXT;
ALTER TABLE sessions ADD COLUMN device_name TEXT;

-- The tokens of a phone session, by the SHA-256 of the token (the token itself is never stored).
-- access: 15 minutes. refresh: 60 days, used once; used_at says it was swapped for a new pair,
-- so using it again means it was stolen and the whole session is ended.
CREATE TABLE session_tokens (
  token_hash  TEXT PRIMARY KEY,
  session_id  TEXT NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('access', 'refresh')),
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  used_at     TEXT
);
CREATE INDEX idx_session_tokens_session ON session_tokens (session_id);
