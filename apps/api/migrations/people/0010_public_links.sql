-- Public links (ADR 0073): may people who are not signed in open this person's shared posts,
-- listings and profile? No row = never asked = off. The answer is kept with its time and the
-- version of the text they saw (documented consent). New table only.
CREATE TABLE public_links (
  account_id  TEXT PRIMARY KEY,
  allowed     INTEGER NOT NULL,
  decided_at  TEXT NOT NULL,
  version     INTEGER NOT NULL
);
