-- Indexes for the admin log (ADR 0067): the reported text of a decision, and the AI's last decision.
CREATE INDEX IF NOT EXISTS idx_reports_target ON reports (kind, target_id, created_at);
CREATE INDEX IF NOT EXISTS idx_decisions_by ON decisions (by, decided_at);
