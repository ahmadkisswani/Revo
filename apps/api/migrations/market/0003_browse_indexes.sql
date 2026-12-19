-- Newest-first pages for the "All" and "Parts" tabs. Without these, each page read every active
-- listing and sorted them; with them, a page reads about 21 rows. Adds indexes only.
CREATE INDEX IF NOT EXISTS idx_listings_recent ON listings (status, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_listings_category_recent ON listings (status, category, created_at DESC, id DESC);
