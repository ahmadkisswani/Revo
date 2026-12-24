-- Delete my account (ADR 0043). New table and one new column only.
-- The emailed code that confirms it: same shape as email_codes (whose purpose list is fixed).
CREATE TABLE deletion_codes (
  account_id    TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  purpose       TEXT NOT NULL CHECK (purpose = 'delete'),
  code_hash     TEXT NOT NULL,
  attempts      INTEGER NOT NULL DEFAULT 0,
  sent_count    INTEGER NOT NULL DEFAULT 1,
  window_start  TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  expires_at    TEXT NOT NULL,
  PRIMARY KEY (account_id, purpose)
);
-- Set when the person confirmed; signing in before this time cancels; after it, the nightly job
-- deletes the account for good.
ALTER TABLE accounts ADD COLUMN delete_after TEXT;
CREATE INDEX idx_accounts_delete_after ON accounts (delete_after) WHERE delete_after IS NOT NULL;
