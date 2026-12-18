# 0008 — Posts and feed

Status: accepted, December 2026

## Context

Revo is a social network for car people. After the garage and the market, people need a place to
share: photos of their car, questions, meet-ups, and to react with likes and comments.

## Decision

- **A `posts` module with its own D1 database** (`revo-posts`). Revo is on the Workers Paid plan,
  so every module keeps its own database.
- **A post** has words, up to 4 photos, or both, and can be tagged with one of the author's garage
  cars. The author's name and the car title are copied onto the post, so the feed needs no calls to
  other modules. Photos and words arrive in one multipart request and are saved together.
- **Likes:** one per person per post (primary key `post_id, account_id`). Like and unlike are
  idempotent, and the post's `like_count` changes in the same D1 batch as the like row.
- **Comments:** 1–1000 characters, oldest first with a cursor. The writer and the post's author
  may delete a comment. `comment_count` changes in the same batch.
- **Feed:** newest posts from everyone, keyset pagination on `(created_at, id)`, 20 per page. One
  query for the page and one for "liked by me" for the whole page, so no N+1. Follows come in S5.
- **Events:** posts publish `post.created` through their own outbox (for alerts later). The posts
  module consumes `car.added` and makes an automatic "added a car to their garage" post, once per
  event (the marker in `processed_events` is written in the same batch).
- **Web:** Home is the feed with a "What's new with your car?" prompt and a Post button. My garage
  moved to the Me page. Likes update on screen at once and are put right if the server disagrees.

## Consequences

- Counts are stored, not counted on every read, so the feed stays one cheap query.
- The car photo on a post is the garage photo as it is now (it can change); the title is the one
  from when the post was made.
- Soft delete keeps likes and comments of a deleted post in the database, hidden.
