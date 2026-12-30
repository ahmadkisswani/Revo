# 0078. A retried new post is never posted twice

Date: 2026-12-30

## Status

Accepted

## Context

The phone app (ADR 0077) shows "Try again" after a timeout or a lost connection. The server may
have saved the post before the answer was lost, so a retry made a second, identical post. The
website has the same risk with a double tap or a flaky network.

## Decision

- `POST /posts` takes an optional `Idempotency-Key` header (8–64 letters, digits, `-` or `_`;
  `idempotencyInput` in packages/contracts). The phone makes one key per draft and keeps it in the
  draft, so every retry and a retry after the app was closed send the same key. The website makes
  one per New post form.
- POSTS_DB table `post_idempotency (author_id, key, post_id, created_at)`, primary key
  `(author_id, key)` (migration 0014, additive). The key row is written in the same batch as the
  post, last, so two requests racing with one key end with one post: the loser's batch fails on
  the primary key, its photos are removed, and it answers with the winner's post.
- A key counts for 24 hours (`IDEMPOTENCY_HOURS`). A repeat within that time answers `201` with
  the first post, before any screening, so a retry never gives a second strike. Older rows of the
  author are deleted in the batch of their next post, and all of them with the account.
- Layers (ADR 0052): the route reads the header and calls `repeatedPost` / `createPost`; the
  service holds the 24-hour rule; the repository holds the SQL.

## Consequences

- A refused post (moderation, validation) saves no key, so the person can change it and send it
  again with the same key.
- Changing the words after a lost answer and retrying returns the first post (standard
  Idempotency-Key behaviour).
