-- Car notes (ADR 0049): one short line per person, gone after 24 hours. New table only.
CREATE TABLE notes (
  account_id  TEXT PRIMARY KEY,
  text        TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL
);
CREATE INDEX idx_notes_expires ON notes (expires_at);
