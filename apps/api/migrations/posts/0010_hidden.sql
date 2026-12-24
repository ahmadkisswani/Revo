-- Posts of an account waiting to be deleted are hidden (ADR 0043); cleared if it comes back.
ALTER TABLE posts ADD COLUMN hidden_at TEXT;
