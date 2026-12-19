# 0020 — Caching: where, and where not

## Status

Accepted.

## Context

At scale the bill is driven by Worker requests (each call), Durable Object wake-ups, and
database writes. Database reads are cheap ($0.001 per million rows), but slow queries that read
many rows add up and make screens slower. A cache only helps if it removes one of these.

## Decision

**In the app (removes requests: the biggest win)**

- Screens are kept in memory for 30 seconds (TanStack Query `staleTime`). Going back to a screen
  doesn't ask the server again. Your own changes still refresh what they touch at once.
- The regular checks for new messages and alerts drop from every 20–60 seconds to every 5 minutes
  while the live connection is open, because the server already announces those. If the
  connection drops, they go back to every minute.

**Live connection (removes Durable Object wake-ups)**

- The keep-alive "ping" is answered by the runtime (`setWebSocketAutoResponse`) without waking
  the person's LiveHub. Before, every open app woke its object every 25 seconds.

**At the edge, only for answers that are the same for everyone**

- Market list pages and search hits: 30 seconds, in Cloudflare's cache (`lib/edge-cache.ts`).
  The Worker still runs; this saves database work and time. After someone changes a listing,
  their app adds `v=<time>` for a minute, so they see their own change at once.
- Photos: a year in the browser, a day on the photo domain (ADR 0019).

**In the database (fewer rows read)**

- Like, comment and follow counts move by the change (`count + changes()`) instead of counting
  every row again. A like on a post with 50,000 likes used to read 50,000 rows.
- New indexes for the market's "All" and "Parts" tabs: a page reads about 21 rows instead of
  every active listing.

## Not doing, on purpose

- **No cache for sessions.** A signed-out or suspended person must lose access at once. The
  session lookup is one indexed read.
- **No shared cache for feeds, profiles or post pages.** They depend on who is looking (likes,
  blocks, follows), so a shared copy could show the wrong thing to someone.
- **No Redis/KV cache in front of D1.** It costs more than the reads it saves and can show
  deleted or blocked content.
- **D1 read replicas: later.** Most people are near the database today, and replicas need
  "bookmarks" passed through all five databases so people still see their own changes. Revisit
  when many users are far away (another continent) or reads get slow.

## Consequences

- Others' new posts can take up to 30 seconds to appear on a screen you just saw. Your own
  post shows at once.
- A listing someone else changed can take up to 30 seconds to change in the market list.
- Counts can't drift on repeat taps; if a bug ever makes them drift, a one-off recount fixes it.
