-- Reliable outbox (Phase 2). Only adds columns and an index; no data is removed.
-- status: pending → sent, or parked after too many failed tries (kept for a person to look at).
-- claimed_until: a short lease, so two relays running at once never send the same event.
ALTER TABLE outbox ADD COLUMN status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'parked'));
ALTER TABLE outbox ADD COLUMN claimed_until TEXT;
ALTER TABLE outbox ADD COLUMN last_attempt_at TEXT;
ALTER TABLE outbox ADD COLUMN last_error TEXT;

-- Events sent before this change keep their history.
UPDATE outbox SET status = 'sent' WHERE sent_at IS NOT NULL;

CREATE INDEX idx_outbox_pending ON outbox (created_at) WHERE status = 'pending';
