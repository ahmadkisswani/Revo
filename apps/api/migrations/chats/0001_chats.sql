-- Private messages (ADR 0029). One chat per pair of people (a_id < b_id).
-- status: open, or request (from someone the other doesn't follow) until accepted or declined.
CREATE TABLE chats (
  id            TEXT PRIMARY KEY,
  a_id          TEXT NOT NULL,
  b_id          TEXT NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('open', 'request', 'declined')),
  requested_by  TEXT,
  created_at    TEXT NOT NULL,
  last_at       TEXT NOT NULL,
  last_preview  TEXT NOT NULL DEFAULT '',
  last_sender   TEXT,
  a_read_at     TEXT,
  b_read_at     TEXT,
  UNIQUE (a_id, b_id),
  CHECK (a_id < b_id)
);
CREATE INDEX idx_chats_a ON chats (a_id, last_at DESC);
CREATE INDEX idx_chats_b ON chats (b_id, last_at DESC);

-- media: JSON list of { kind: "photo" | "voice", id, ms? }, files in the private photo bucket.
CREATE TABLE chat_messages (
  id          TEXT PRIMARY KEY,
  chat_id     TEXT NOT NULL,
  sender_id   TEXT NOT NULL,
  body        TEXT NOT NULL DEFAULT '',
  media       TEXT NOT NULL DEFAULT '[]',
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_chat_messages ON chat_messages (chat_id, created_at DESC, id DESC);
