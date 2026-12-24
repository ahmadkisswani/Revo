# 0050. Explore

Status: accepted (order, own posts and topic words changed by ADR 0059)

## Context

The feed shows people you follow (and For you). People also want to find car content from
anyone, by interest, like Instagram's Explore: a grid of popular photos and topic chips.

## Decision

- Explore lives on the Search page before you type: topic chips and a square photo grid
  (3 columns on phones, 4 on wider screens). Trending tags and people to follow stay above it.
  The search tabs (All, Posts, People, Market) show only once you type.
- Everything is decided on the server; the apps only draw what the API returns:
  - **Topics** are a list in the API (`posts/explore-topics.ts`), each with English and Arabic
    labels, hashtags and words. A post matches a topic when it has one of its hashtags
    (`post_tags`, indexed) or its text or car title contains one of its words. "all" = no filter.
  - **What shows**: public posts only (not in groups, not deleted, not hidden), at least one
    photo, nobody blocked either way, made in the last 14 days.
  - **Order**: `score = (1 + likes + 2 × comments) / (age in hours + 12)`, best first, then id.
    Engagement counts and older posts slowly fade.
- Paging: the cursor holds the time the scroll started plus the last (score, id). Every page is
  scored at that same time, so pages never repeat or skip; new posts wait for a refresh.
- API:
  - `GET /api/v1/posts/explore?topic=&cursor=&limit=` →
    `{ topics?, items: [{ postId, photoUrl, photoCount, likeCount }], nextCursor }`.
    `topics` comes on the first page only, so a phone app needs one call to draw the screen.
  - `GET /api/v1/posts/explore/topics` → `{ topics: [{ id, label: { en, ar } }] }`.
  - Unknown topic or bad cursor → 400.
- Code layers: SQL in `posts/repository.ts` (the module's first repository file), the rule and
  topics in the service (`posts/explore.ts`), HTTP only in `routes.ts`.
- No database changes: the existing feed index (created_at) and tag index are used.

## Consequences

- Changing chips or what they match is a server-only change; all apps follow.
- Word matching uses `LIKE '%word%'` inside the 14-day window: simple, and fine at our size.
  If posts grow a lot, a popular-posts cache (like For you's) or a topics table can come later.
- Your own posts can appear in Explore, like on other apps when they are popular.
