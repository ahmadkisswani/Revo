-- Reactions on chat messages (ADR 0037): one per person per message. New table only.
CREATE TABLE chat_reactions (
  message_id  TEXT NOT NULL,
  account_id  TEXT NOT NULL,
  emoji       TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (message_id, account_id)
);
