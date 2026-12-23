-- "About you" (ADR 0039): private details, only ever returned to their owner. New table only.
-- No row until the person saves something; missing means "not given" and the defaults below.
CREATE TABLE private_details (
  account_id         TEXT PRIMARY KEY,
  country            TEXT,
  city               TEXT,
  birth_year         INTEGER,
  gender             TEXT CHECK (gender IN ('male', 'female', 'unsaid')),
  language           TEXT,
  time_zone          TEXT,
  -- Use the details for suggestions: on by default, the person can switch it off.
  suggestions        INTEGER NOT NULL DEFAULT 1,
  -- Share with partners: off by default; only the person can switch it on.
  partners           INTEGER NOT NULL DEFAULT 0,
  prompt_dismissed   INTEGER NOT NULL DEFAULT 0,
  updated_at         TEXT NOT NULL
) WITHOUT ROWID;
