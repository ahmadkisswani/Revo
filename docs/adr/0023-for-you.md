# 0023 — For you and People to follow

## Status

Accepted. Full design: `docs/superpowers/specs/2026-12-19-for-you-design.md`.

## Decision

- Each person has a private **taste**: a fading average of the search vectors (ADR 0017) of
  posts and people they engaged with, plus interest tags (car make, "make model").
  Weights: comment 4, like 3, follow 3, open 1.5, on screen ≥ 2 s 1–2.
- **For you** ranks taste matches, popular posts (shared list, 5 min), posts about the
  person's garage makes and the newest posts: `0.6·similarity + 0.25·freshness + 0.15·popularity
  - 0.1·garage`, seen posts ×0.3, places 4, 7 and 10 of every 10 from outside the taste. One
    session's list is kept 15 min; after it, the newest posts continue.
- **People to follow**: friends of friends, owners of the same make, taste, popular; never
  you, people you follow, or blocked people.
- Time on screen comes from the app in batches (once a minute and when the app is hidden).
- **Your interests** (Settings) shows the tags and **Reset** forgets taste, tags and seen posts.

## Cost

No new AI calls: vectors already exist. Reads are bounded (newest 500–1,000 posts, 60 vector
matches). One views request per active minute per person.
