# 0058. Alerts: all SQL in the repository, and sections read only the newest 1,000

Status: accepted

## Context

Two things were left in the alerts Worker (`apps/alerts`) after ADR 0055:

- `push.ts` (phone notifications) still wrote its own SQL, so the Worker did not follow the layers
  rule (ADR 0052) yet.
- `GET /api/v1/alerts/sections` read **all** of a person's alerts on every page to make the groups.
  Alerts are never deleted, so this grows forever. With 100,000 alerts one page took about 740 ms
  in our test SQLite.

## Decision

**Layers.** Every query of the alerts Worker is in `apps/alerts/src/repository.ts`. `push.ts` keeps
its rules (10 devices per person, time between pushes, quiet hours, what to send) and calls small
repository functions (`saveSubscription`, `claimPushSlot`, `saveLatest`, ...). `layers.test.ts`
now fails if any other file in `apps/alerts/src` runs SQL.

**A look-back window, not a new column.** The sections read only a person's newest **1,000**
alerts (`SECTIONS_LOOK_BACK` in `service.ts`, both tables together, up to the `asOf` moment of the
first page). Each table is read through its existing `(recipient_id, created_at, id)` index in
that index's order with a `LIMIT`, so SQLite stops after 1,000 rows however many there are. The
grouping (fold by post, 50 per row, sections, cursor) is unchanged and runs on those rows.

Why this and not a `fold_key` column:

- No migration and no backfill: nothing to go wrong on the live database.
- It bounds the cost for everyone. A time limit (for example 90 days) would not: a popular
  account can get many thousands of likes in one week.
- A fold key alone does not help: the groups are ordered by their newest alert, so the query still
  has to look at every alert to build them.

**Paging stays exact.** The 1,000 are chosen with the same `asOf` on every page (fixed in the
cursor), ordered by time then id, so every page sees the same set: no group is split or repeated.

## Consequences

- One page with 100,000 alerts: about 38 ms instead of about 740 ms (same test, Node SQLite).
- The answer of the endpoint has the same shape. It is the same as before for anyone with up to
  1,000 alerts. Someone with more sees rows made from their newest 1,000 alerts only (for example
  20 rows of 50 likes); older alerts are still in the flat list `GET /api/v1/alerts`. The unread
  badge still counts all unread alerts.
- To show more history later, raise `SECTIONS_LOOK_BACK` (cost grows with it, not with the
  person's total).
- Tests: `alert-sections.test.ts` (the window with 1,120 follows; `EXPLAIN QUERY PLAN` shows both
  tables searched by their recipient index in their own subquery with no sort before the limit),
  `layers.test.ts` (no SQL outside `apps/alerts/src/repository.ts`). No screen changed, so no
  screenshots.
