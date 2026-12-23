-- Ask the community (ADR 0033): a question is a post with a flag; its answers are comments.
-- New columns only.
ALTER TABLE posts ADD COLUMN question INTEGER NOT NULL DEFAULT 0;
-- The best answer, chosen by the person who asked.
ALTER TABLE posts ADD COLUMN answer_id TEXT;
-- A car make to find questions by ("BMW"), or null.
ALTER TABLE posts ADD COLUMN topic TEXT;
CREATE INDEX idx_posts_questions ON posts (created_at DESC, id DESC)
  WHERE question = 1 AND deleted_at IS NULL AND group_id IS NULL;
CREATE INDEX idx_posts_question_topic ON posts (topic, created_at DESC, id DESC)
  WHERE question = 1 AND deleted_at IS NULL AND group_id IS NULL;
