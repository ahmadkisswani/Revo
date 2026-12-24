-- What the AI said about a reported thing (ADR 0046). New table only.
CREATE TABLE report_checks (
  kind        TEXT NOT NULL,
  target_id   TEXT NOT NULL,
  -- removed: taken down automatically. flagged: the model saw something, an admin decides.
  -- clean: the model saw nothing (spam and scams it can't judge), an admin still decides.
  verdict     TEXT NOT NULL CHECK (verdict IN ('removed', 'flagged', 'clean')),
  flags       TEXT NOT NULL DEFAULT '[]',
  checked_at  TEXT NOT NULL,
  PRIMARY KEY (kind, target_id)
) WITHOUT ROWID;
