-- Every decision the AI makes on a report or an appeal, and every emergency action of the super
-- admin (ADR 0067). Append-only: a row is never changed; an undo is a new row that points at
-- the one it reverses. New table only.
CREATE TABLE decisions (
  id           TEXT PRIMARY KEY,
  source       TEXT NOT NULL CHECK (source IN ('report', 'appeal', 'admin', 'undo')),
  -- post | comment | listing | person | group | message (appeals: person)
  kind         TEXT NOT NULL,
  -- The reported thing; for an appeal, the appeal's id.
  target_id    TEXT NOT NULL,
  -- A comment's post, a message's chat.
  parent_id    TEXT,
  owner_id     TEXT NOT NULL,
  -- The main reason people gave (spam, hate, harassment, …), or 'appeal'.
  reason       TEXT NOT NULL,
  -- What was found: words, harassment, threat, hate, sexual, child, violence, self-harm, spam,
  -- scam; NULL when nothing was found.
  category     TEXT,
  outcome      TEXT NOT NULL CHECK (outcome IN ('removed', 'strike', 'warned', 'suspended', 'banned',
                 'no_action', 'accepted', 'rejected', 'undone')),
  content      TEXT CHECK (content IN ('removed', 'kept', 'restored')),
  account      TEXT CHECK (account IN ('none', 'strike', 'warning', 'suspension', 'ban', 'lifted')),
  until        TEXT,
  -- The rule from the table in ADR 0067, e.g. 'R4-repeat'.
  rule         TEXT NOT NULL,
  -- One short sentence: why.
  why          TEXT NOT NULL,
  flags        TEXT NOT NULL DEFAULT '[]',
  scores       TEXT NOT NULL DEFAULT '{}',
  -- How many different people reported it.
  reporters    INTEGER NOT NULL DEFAULT 0,
  reported_at  TEXT,
  decided_at   TEXT NOT NULL,
  -- 'ai', or the super admin's account id.
  by           TEXT NOT NULL,
  -- For an undo, or an accepted appeal: the decision it reverses.
  undoes       TEXT,
  -- The strike and the warning/suspension this decision created (appeals and undo remove them).
  strike_id    TEXT,
  action_id    TEXT
);
CREATE INDEX idx_decisions_decided ON decisions (decided_at);
CREATE INDEX idx_decisions_owner ON decisions (owner_id, decided_at);
CREATE INDEX idx_decisions_undoes ON decisions (undoes) WHERE undoes IS NOT NULL;
