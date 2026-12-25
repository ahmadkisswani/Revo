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
                 'no_action', 'accepted', 'rejected', 'referred', 'undone')),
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
  action_id    TEXT,
  -- SHA-256 of the reported text when decided: the same unchanged text is not punished twice.
  text_hash    TEXT
);
CREATE INDEX idx_decisions_decided ON decisions (decided_at);
CREATE INDEX idx_decisions_owner ON decisions (owner_id, decided_at);
CREATE INDEX idx_decisions_undoes ON decisions (undoes) WHERE undoes IS NOT NULL;
CREATE INDEX idx_decisions_target ON decisions (kind, target_id);

-- Appeals (ADR 0031) can be about one decision (a strike or a warning), not only a suspension.
ALTER TABLE appeals ADD COLUMN decision_id TEXT;
-- Set when the AI handed the appeal to the super admin (a person must look): A4-human, A5-human.
ALTER TABLE appeals ADD COLUMN ai_rule TEXT;
-- When the reported thing was made (from the API's lookup): "did it again after a suspension"
-- must look at when it was written, not when it was first reported. NULL when unknown.
ALTER TABLE reports ADD COLUMN target_created_at TEXT;
