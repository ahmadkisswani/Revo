-- "People who drive the same make" for People to follow (ADR 0023). Adds an index only.
CREATE INDEX IF NOT EXISTS idx_cars_make ON cars (make COLLATE NOCASE, created_at DESC) WHERE deleted_at IS NULL;
