# 0024 — Do we need Elasticsearch? Not now.

## Status

Accepted (23 Dec 2026).

## Question

Should Revo add Elasticsearch (or OpenSearch) to make search and feeds faster?

## What Revo uses today

- **Word search:** D1 full-text search (FTS5), in the search Worker's own database (ADR 0017).
  Prefix matching, Arabic and English, ranked by match and popularity.
- **Meaning search, "More like this", For you:** Vectorize (256-dimension vectors from
  EmbeddingGemma), with results merged by rank (RRF).
- **Hit lists** are kept 30 seconds at the edge, so many people typing the same thing cost one
  lookup.
- **Feeds and lists** use D1 indexes. With the query-plan check in this change, every hot query
  uses an index (`EXPLAIN QUERY PLAN`). The only full scans left were the @mention lookup and the
  "most followed" list, and both now use indexes (`people/0005`).

## Why not Elasticsearch

- **It isn't on Cloudflare.** It would be a paid cluster somewhere else (managed Elastic Cloud
  or OpenSearch starts around $100+ a month for a small production cluster with a replica).
  Every search would leave Cloudflare's network: slower for users near Jordan, not faster.
- **It needs a second copy of the data kept in sync.** That means more moving parts, more
  failure modes, and another place where deleted or blocked content can leak.
- **We already have what it would give us:** full-text search with prefix matching (FTS5),
  similarity search (Vectorize), and edge caching. Our search hits are already cut to small
  pages and cached.

## When the answer changes

Revisit if one of these is reached and the usual fixes (an index, a cache, splitting a
database) don't help:

- **Size:** the search database nears D1's per-database size limit (10 GB today), or the FTS
  table passes tens of millions of rows.
- **Speed:** word-search p95 inside the Worker stays above ~150 ms after caching.
- **Features we can't do with FTS5:** typo tolerance across many languages, facets with counts
  on big result sets (for example market filters showing "312 BMWs, 41 in Amman"), geo search by
  distance, or complex boosting rules.
- **Write volume:** more than a few hundred search updates a second for long periods.

Before Elasticsearch, the cheaper steps are: split the search database by kind (people, posts,
listings), move the market's text filter (`title LIKE '%…%'`) to the FTS index, and add D1 read
replicas for reads far from the database.
