-- Saved Market listings (bookmark): private to the person who saved. New table only.
CREATE TABLE saved_listings (
  account_id  TEXT NOT NULL,
  listing_id  TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (account_id, listing_id)
) WITHOUT ROWID;
CREATE INDEX idx_saved_listings_recent ON saved_listings (account_id, created_at DESC);
