-- Phone refresh tokens (ADR 0074 follow-up). Additive only: two new columns.
-- grace_at: when this used refresh token got its one allowed resend (30 seconds, same phone).
-- claim_id: a random id of the request that marked the token used (or took its grace), so only
-- that request's new pair is saved in the same batch.
ALTER TABLE session_tokens ADD COLUMN grace_at TEXT;
ALTER TABLE session_tokens ADD COLUMN claim_id TEXT;
