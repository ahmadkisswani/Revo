-- ✕ on a suggested person (ADR 0023, Discover people): never suggest them to me again. New table.
CREATE TABLE suggestion_hides (
  account_id  TEXT NOT NULL,
  person_id   TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (account_id, person_id)
) WITHOUT ROWID;
