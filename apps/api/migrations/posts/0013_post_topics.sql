-- Explore topics are worked out once, when a post is made or edited (ADR 0060), instead of
-- matching every topic word against every post's text in SQL on every request.
-- topic_ids: the post's topic ids with a space at both ends (" jdm mods "), or " " for none.
-- topics_version: which version of the topic rules made it (TOPICS_VERSION in explore-topics.ts).
-- Adds columns only; old posts get them from the cron, newest first, and until then match
-- topics by their tags.
ALTER TABLE posts ADD COLUMN topic_ids TEXT;
ALTER TABLE posts ADD COLUMN topics_version INTEGER;
-- Lets the cron find posts with no topics yet or from older rules, by version and date. It holds
-- every live post (any version), so it is not small, but the cron only seeks into it, and only
-- inside the Explore window. It is one more index updated when a post is made.
CREATE INDEX idx_posts_topics_todo ON posts (topics_version, created_at DESC) WHERE deleted_at IS NULL;
