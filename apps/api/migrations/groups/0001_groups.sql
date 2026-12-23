-- Groups (ADR 0030): car clubs and interest groups, public or private.
CREATE TABLE groups (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  about         TEXT NOT NULL DEFAULT '',
  rules         TEXT NOT NULL DEFAULT '',
  -- Optional car the group is about, for search and suggestions ("bmw", "bmw e46").
  make          TEXT,
  model         TEXT,
  visibility    TEXT NOT NULL CHECK (visibility IN ('public', 'private')),
  photo_id      TEXT,
  owner_id      TEXT NOT NULL,
  member_count  INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL,
  deleted_at    TEXT
);
CREATE INDEX idx_groups_make ON groups (make COLLATE NOCASE, member_count DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_groups_popular ON groups (member_count DESC) WHERE deleted_at IS NULL;

-- role: owner | moderator | member. status: active | pending (asked to join) | invited | banned.
CREATE TABLE group_members (
  group_id     TEXT NOT NULL,
  account_id   TEXT NOT NULL,
  role         TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'moderator', 'member')),
  status       TEXT NOT NULL CHECK (status IN ('active', 'pending', 'invited', 'banned')),
  muted_until  TEXT,
  joined_at    TEXT NOT NULL,
  PRIMARY KEY (group_id, account_id)
);
CREATE INDEX idx_group_members_account ON group_members (account_id, status);
CREATE INDEX idx_group_members_status ON group_members (group_id, status, role);
