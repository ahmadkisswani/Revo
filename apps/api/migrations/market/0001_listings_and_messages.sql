-- Marketplace: cars (for sale or rent) and parts (for sale), each with a photo gallery,
-- and private conversations between buyer and seller.

CREATE TABLE listings (
  id              TEXT PRIMARY KEY,
  category        TEXT NOT NULL CHECK (category IN ('car', 'part')),
  seller_id       TEXT NOT NULL,
  seller_name     TEXT NOT NULL,
  -- Car listings point at a garage car; part listings have none.
  car_id          TEXT,
  title           TEXT NOT NULL,
  -- Car: the car's make. Part: the make it fits, if given. Lets one filter cover both.
  make            TEXT,
  model           TEXT,
  year            INTEGER,
  part_type       TEXT CHECK (part_type IN ('wheels', 'body', 'engine', 'gearbox', 'interior', 'electronics', 'lights', 'other')),
  part_condition  TEXT CHECK (part_condition IN ('new', 'used')),
  kind            TEXT NOT NULL CHECK (kind IN ('sale', 'rent')),
  price           INTEGER NOT NULL CHECK (price > 0),
  currency        TEXT NOT NULL,
  rent_period     TEXT CHECK (rent_period IN ('day', 'week', 'month')),
  city            TEXT NOT NULL,
  description     TEXT,
  phone           TEXT,
  whatsapp        INTEGER NOT NULL DEFAULT 0,
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  closed_at       TEXT,
  CHECK ((category = 'car' AND car_id IS NOT NULL) OR (category = 'part' AND car_id IS NULL AND part_type IS NOT NULL AND kind = 'sale'))
);
-- A car can only be on the market once at a time.
CREATE UNIQUE INDEX uq_listings_active_car ON listings (car_id) WHERE status = 'active' AND car_id IS NOT NULL;
-- Browsing: newest active first, by category and kind.
CREATE INDEX idx_listings_browse ON listings (status, category, kind, created_at DESC, id DESC);
CREATE INDEX idx_listings_make ON listings (status, make COLLATE NOCASE, created_at DESC);
CREATE INDEX idx_listings_part_type ON listings (status, part_type, created_at DESC) WHERE category = 'part';
CREATE INDEX idx_listings_seller ON listings (seller_id, created_at DESC);

-- The gallery: up to 8 photos per listing, in order.
CREATE TABLE listing_photos (
  listing_id  TEXT NOT NULL REFERENCES listings (id),
  photo_id    TEXT NOT NULL,
  position    INTEGER NOT NULL,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (listing_id, photo_id)
);
CREATE INDEX idx_listing_photos_order ON listing_photos (listing_id, position);

CREATE TABLE conversations (
  id                  TEXT PRIMARY KEY,
  listing_id          TEXT NOT NULL REFERENCES listings (id),
  buyer_id            TEXT NOT NULL,
  buyer_name          TEXT NOT NULL,
  seller_id           TEXT NOT NULL,
  seller_name         TEXT NOT NULL,
  created_at          TEXT NOT NULL,
  last_message_at     TEXT NOT NULL,
  last_message_body   TEXT NOT NULL,
  last_sender_id      TEXT NOT NULL,
  buyer_last_read_at  TEXT,
  seller_last_read_at TEXT
);
-- One conversation per buyer per listing.
CREATE UNIQUE INDEX uq_conversations_listing_buyer ON conversations (listing_id, buyer_id);
CREATE INDEX idx_conversations_buyer ON conversations (buyer_id, last_message_at DESC);
CREATE INDEX idx_conversations_seller ON conversations (seller_id, last_message_at DESC);

CREATE TABLE messages (
  id               TEXT PRIMARY KEY,
  conversation_id  TEXT NOT NULL REFERENCES conversations (id),
  sender_id        TEXT NOT NULL,
  body             TEXT NOT NULL,
  created_at       TEXT NOT NULL
);
CREATE INDEX idx_messages_conversation ON messages (conversation_id, created_at, id);

-- Same outbox shape as every module, so the marketplace can move to its own database unchanged.
CREATE TABLE IF NOT EXISTS outbox (
  id          TEXT PRIMARY KEY,
  type        TEXT NOT NULL,
  payload     TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  sent_at     TEXT,
  attempts    INTEGER NOT NULL DEFAULT 0
);
