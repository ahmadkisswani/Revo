-- A GIF on a comment (ADR 0034): {"id","w","h"} as JSON, or null. New column only.
ALTER TABLE comments ADD COLUMN gif TEXT;
