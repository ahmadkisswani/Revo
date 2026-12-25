-- Account purge backoff (ADR 0064). One new column and one new index only.
-- How many purge runs failed for this account. The queue takes accounts with fewer failures
-- first, so one account that always fails never blocks the others.
ALTER TABLE accounts ADD COLUMN purge_attempts INTEGER NOT NULL DEFAULT 0;
CREATE INDEX idx_accounts_purge_queue ON accounts (purge_attempts, delete_after) WHERE delete_after IS NOT NULL;
