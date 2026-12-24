-- The Google profile photo address (ADR 0039), refreshed at each Google sign-in. One new column;
-- only used to offer "Use your Google photo", never shown to anyone else.
ALTER TABLE identities ADD COLUMN photo_url TEXT;
