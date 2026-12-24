# 0045. Saved posts and listings

Status: accepted

## Context

People want to keep a post or a Market listing to come back to later, like a bookmark.

## Decision

- Two new tables, one per database: `saved_posts` (POSTS_DB) and `saved_listings` (MARKET_DB),
  keyed by (account, item), with an index on (account, saved time). Additive migrations only.
- Saving is private: no notification, no counter, nobody else can read the list.
- API (same for web and phone apps):
  - `PUT` / `DELETE /api/v1/posts/:id/save` → `{ savedByMe }`. Only posts I can see.
  - `GET /api/v1/posts/saved` → a normal post page (`items`, `nextCursor`), still hiding deleted,
    hidden and blocked posts.
  - Every `Post` now has `savedByMe`, so the bookmark shows filled or empty everywhere.
  - `PUT` / `DELETE /api/v1/market/listings/:id/save` → `{ savedByMe }`. Unknown listing → 404.
  - `GET /api/v1/market/saved` → `{ listings }`: still for sale, newest saved first, up to 100.
- Account purge (ADR 0043) deletes the person's saved rows.
- App: bookmark on each post and in its long-press menu; Save on the listing page and in the
  listing long-press menu; Settings › Saved opens a page with Posts and Market tabs.

## Consequences

- One extra small indexed query per post page (same shape as likes).
- Sold or closed listings drop out of the saved list on their own.
