-- Email codes: confirm a new account's email, and reset a forgotten password (ADR 0015).
-- Only a hash of each 6-digit code is stored. One live code per account and purpose:
-- sending a new one replaces the old one.
CREATE TABLE email_codes (
  account_id    TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  purpose       TEXT NOT NULL CHECK (purpose IN ('verify', 'reset')),
  code_hash     TEXT NOT NULL,
  -- Wrong guesses for this code; at 5 the code stops working.
  attempts      INTEGER NOT NULL DEFAULT 0,
  -- Codes sent since window_start; at most 5 an hour.
  sent_count    INTEGER NOT NULL DEFAULT 1,
  window_start  TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  expires_at    TEXT NOT NULL,
  PRIMARY KEY (account_id, purpose)
);
