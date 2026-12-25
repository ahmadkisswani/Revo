-- Account purge backoff (ADR 0064). One new column only.
-- How many purge runs failed for this account. The queue takes accounts with fewer failures
-- first, so one account that always fails never blocks the others.
ALTER TABLE accounts ADD COLUMN purge_attempts INTEGER NOT NULL DEFAULT 0;
-- No new index: the queue query is served by idx_accounts_delete_after (checked with EXPLAIN QUERY PLAN).
