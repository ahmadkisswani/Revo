# 0018 — Blocking people

## Status

Accepted.

## Decision

- **People module** owns blocks (`people/0004_blocks`). Blocking also ends follows both ways;
  the block, the follow changes, both counts and the events are one transaction.
- New event **`person.blocked`**. The posts module keeps its own copy (`posts/0004_blocks`), like
  it does for follows, so feeds never read the people database. Older events never overwrite
  newer ones.
- **What a block does, both ways:** posts and comments are hidden (feed, profile, post page,
  search, More like this); no comments on their posts or replies to their comments; no follows;
  no marketplace messages (the market asks the people module `blockedBetween`).
- To the blocked person, the blocker's profile and posts look like they don't exist (404).
  Nobody is told.

## Consequences

- Hiding in feeds is one indexed subquery per page.
- Search results for people are not filtered yet; their posts are. (Done in ADR 0063.)
