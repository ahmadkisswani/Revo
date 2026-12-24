# 0061. Alerts: the badge can always be cleared, and the window is honest

Status: accepted (follow-up to ADR 0058)

## Context

ADR 0058 made the Alerts list read only a person's newest 1,000 alerts. A review found:

- Event alerts are saved with the event's own time (`occurredAt`), not the time they arrive. An
  outbox event that is retried, or parked and sent later, can arrive with an old time. For a busy
  account (1,000 newer alerts) that unread alert is outside the window: the badge counts it, no
  row shows it, and the web only called `POST /alerts/read` when a shown row was unread. So the
  badge stayed at 1 until some other alert came.
- No test checked the window across both tables (`alerts` + `group_alerts`) with small pages.
- ADR 0058 said older alerts are "in the flat list", but no screen uses that list.

## Decision

**The server says if anything is unread.** Every page of `GET /api/v1/alerts/sections` now has
`hasUnread` (from the same count as the badge, read through the `read_at IS NULL` index, so it is
cheap). When it is true the app marks all read (`POST /api/v1/alerts/read`), as before when a row
was new. The GET itself changes nothing: reading stays safe to repeat and to prefetch, and phone
apps follow the same rule. An older web that does not know the field keeps its old behaviour
(it looks at the rows), and a newer web on an older server falls back to that too.

**The last page says when there is older history.** `moreHistory` is true on the last page when
the person has more alerts than the window shows (both tables, up to `asOf`; each table reads at
most 1,001 index rows, and only on the last page). No screen shows it yet; a short "older alerts
are not shown" line can use it later.

## Consequences

- In the app, alerts older than the newest 1,000 cannot be seen. This is a product choice; raise
  `SECTIONS_LOOK_BACK` to show more (the cost grows with it, not with the person's total).
- A row at the edge of the window can show a smaller count than the truth (for example a post with
  30 likes, only 12 of them inside the window, shows "12").
- A late alert with an old time that arrives between page 1 and page 2 (and is older than `asOf`)
  moves the window by one: the last row can lose one member. This was already possible for grouping
  before ADR 0058.
- Tests (`alert-sections.test.ts`): 1,000 read alerts + 1 late older unread one → badge 1, no
  unread row, `hasUnread` true, then 0 after marking read; 1,300 alerts in both tables paged by 7,
  333 and one big page → exactly the newest 1,000, the same order (fails if the outer `LIMIT` is
  removed), `moreHistory` only on the last page; exactly 1,000 alerts → `moreHistory` false. The
  `EXPLAIN QUERY PLAN` test now matches the index names with a regex and says that it proves the
  plan of Node's SQLite only (D1's SQLite can word plans differently). `layers.test.ts` checks
  `apps/alerts/src` with its sub-folders. `Alerts.test.tsx`: marks read on `hasUnread` with no unread
  row, and not when it is false. No screen changed, so no screenshots.
