-- Cars in people's garages, and the garage module's outbox.
CREATE TABLE cars (
  id          TEXT PRIMARY KEY,
  owner_id    TEXT NOT NULL,
  make        TEXT NOT NULL,
  model       TEXT NOT NULL,
  year        INTEGER NOT NULL,
  nickname    TEXT,
  photo_id    TEXT,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  deleted_at  TEXT
);
-- "My garage" and "this person's garage" read cars by owner, newest first.
CREATE INDEX idx_cars_owner ON cars (owner_id, created_at DESC) WHERE deleted_at IS NULL;
-- Later: "everyone with this model" for the feed.
CREATE INDEX idx_cars_model ON cars (make, model) WHERE deleted_at IS NULL;

CREATE TABLE outbox (
  id          TEXT PRIMARY KEY,
  type        TEXT NOT NULL,
  payload     TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  sent_at     TEXT,
  attempts    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_outbox_unsent ON outbox (created_at) WHERE sent_at IS NULL;
