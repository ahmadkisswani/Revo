-- Faster lookups (adds indexes only): @mention suggestions by the start of a name, and the
-- most-followed people (People to follow). Without these, both read every profile.
CREATE INDEX IF NOT EXISTS idx_profiles_display_name ON profiles (display_name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_profiles_popular ON profiles (followers_count DESC, created_at DESC);
