# 0033 — Ask the community

## Context

People with a car problem want help from people who know that car. A question also brings
people back to the app: answering is the easiest way to take part.

## Decision

- **A question is a post** with `question = 1`, an optional car make (`topic`), and
  `answer_id` (the best answer). Answers are comments. So likes, replies, mentions, moderation,
  reports, blocking, push notifications and the phone API all work for questions with no new code.
- New columns only (`ALTER TABLE ADD COLUMN`); the `kind` column and its check stay as they are,
  so the posts table is never rebuilt.
- **Asking**: New post → Question. A question needs at least 10 characters. The make is typed
  or picked (popular makes offered); if left empty and a car is attached, the car's make is used.
  Questions go to everyone, not to groups.
- **Finding**: `/questions` (Me → Ask the community): all or "waiting for an answer", filtered
  by make (case doesn't matter). Questions also show in the normal feeds with a badge.
- **Best answer**: only the person who asked can mark it; only a top-level comment by someone
  else. It is pinned so it shows first, and its writer gets a notification. Deleting that comment
  makes the question open again.
- API: `GET /api/v1/posts/questions?filter=unanswered&topic=BMW&cursor=…`,
  `PUT /api/v1/posts/:id/answer { commentId | null }`, and `question`/`topic` on new posts.
  Indexes cover both lists (all questions, and by make).

## Consequences

- No separate "answers" table: an answer is just a comment, so counts and paging stay as they are.
- Later: reputation for helpful people (count of best answers), and suggesting questions to
  people who own that make.
