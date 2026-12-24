# 0062. For you: stay under D1's 100 values, hide deleting accounts

Status: accepted (fixes parts of 0023, follows 0043)

## Context

D1 lets one query bind at most 100 values ("too many SQL variables" after that). For you
(ADR 0023) bound every id one by one: taste matches + popular posts (up to about 123 values),
the "seen" check (up to about 190) and the groups you are in (up to 203). With real data, or for
someone in about 98+ groups, `GET /posts/feed?scope=foryou` would fail with 500 on every request.

Also, For you did not check `hidden_at`, so for up to 30 days it still showed posts of accounts
that asked to be deleted. ADR 0043 says every query that shows a post must leave them out.

The search backfill page (`searchRowsAfter`) compared `created_at || '|' || id > ?`. SQLite can't
use an index for that, so every page read all older posts first (the full fill was O(n²)).

## Decision

- Every For you query takes its id lists as **one JSON value**:
  `id IN (SELECT value FROM json_each(?))`. This is `forYouCandidateRows` (picked ids and
  groups), `forYouPageRows` (ids and groups) and `seenPostIds`. Lists can be any size; the bound
  values stay at 3–4. (`popularPostIds` binds no list; it only gained `hidden_at IS NULL`.)
- All of those queries add `hidden_at IS NULL`.
- `searchRowsAfter` compares a row value `(created_at, id) > (?, ?)`. SQLite starts at the cursor
  in `idx_posts_feed` (EXPLAIN shows `SEARCH`, not `SCAN`). The `createdAt|id` cursor format and
  the order stay the same. (`created_at > ? OR (created_at = ? AND id > ?)` was tried and still
  scans.)

## Tests

`apps/api/tests/foryou.test.ts`: someone in 120 groups gets For you (real local D1); the posts
module's migrations on Node's SQLite with D1's 100-value limit, fed 150 picked posts, 120 groups
and 190 seen ids; hidden posts in every For you query, and through the API after an account
asks to be deleted; backfill pages and their query plan.
