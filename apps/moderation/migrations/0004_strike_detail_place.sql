-- Behaviour checks before posting (ADR 0066). Additive only: two new columns on strikes.
-- detail: the exact kind when the old `category` CHECK can't hold it (harassment, threat,
--         self-harm); NULL for older rows, where `category` is the kind.
-- place:  where it was going to be published (post, comment, message, group, listing,
--         person, car, note); NULL for older rows and AI report removals.
ALTER TABLE strikes ADD COLUMN detail TEXT;
ALTER TABLE strikes ADD COLUMN place TEXT;
