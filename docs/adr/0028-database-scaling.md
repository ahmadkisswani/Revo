# 0028 — Growing the databases

## Status

Accepted.

## Where we are

- Each module has its own D1 database (ADR 0003), so no single database holds everything.
- Workers run next to their databases (placement, ADR 0021): one long trip per request, then
  ~1 ms per query. Production is in Europe, close to Jordan.
- Stateless Workers, Cloudflare's network in front: no gateway or load balancer to run.

## Decision

1. **Nightly clean-up** (`lib/retention.ts`, 02:00 UTC): delivered events (7 days), dedupe marks
   (30 days), ended sessions and expired codes, seen-post marks (90 days), health counters
   (60 days), daily activity (400 days). At most 5,000 rows per table per night. Never posts,
   comments, messages, listings or accounts.
2. **Sizes on the admin dashboard**: each database against D1's 10 GB limit.
3. **Photos from storage**: resized copies go to a separate public bucket
   (`revo-photos-public[-staging]`), so the photo domain can never serve originals. Turn the
   photo domain on by adding a custom domain to that bucket and setting `PHOTO_CDN_URL`.
4. **No read replicas for now.** With Workers placed next to the primary, a replica near the
   user doesn't help: the Worker already is where the data is. Revisit when many users are on
   another continent: then turn on D1 read replication, remove placement for read-heavy routes,
   and pass Sessions API bookmarks so people still see their own changes.

## When a database gets big (split plan)

The first to grow are posts (posts, likes, comments, post_views). When one reaches ~6 GB
(60%, visible on the dashboard):

- **Likes, comments and post_views**: split by post id into N databases (`hash(post_id) % N`),
  each with the same tables; the posts module picks the database per post. Counters stay on
  the post row.
- **Old posts**: posts older than 18 months move to an archive database, still readable.
- **Search** (FTS + Vectorize) already scales separately (ADR 0024: no Elasticsearch needed).

Each split is its own change with a copy-then-switch migration, never a destructive one.
