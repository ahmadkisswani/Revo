-- Each person's taste (ADR 0023): a fading average of the meaning vectors of the posts and
-- people they enjoyed. Private: only used to pick their own "For you" and suggestions.
CREATE TABLE tastes (
  account_id  TEXT PRIMARY KEY,
  -- JSON array of numbers, unit length, same size as the Vectorize index.
  vector      TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

-- What Revo thinks they like, in words ("toyota", "toyota supra"), shown on "Your interests".
CREATE TABLE taste_tags (
  account_id  TEXT NOT NULL,
  tag         TEXT NOT NULL,
  score       REAL NOT NULL,
  updated_at  TEXT NOT NULL,
  PRIMARY KEY (account_id, tag)
);
