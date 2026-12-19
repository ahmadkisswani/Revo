# 0017 — Search: words and meaning, as its own service

## Status

Accepted.

## Context

People need to find posts, people and listings fast, as the app grows to millions of items,
and to find similar content even without shared words. Search must not slow the rest of Revo,
and it should be its own service (ADR 0014).

## Decision

- **Its own Worker**, `revo-search` (`apps/search`), with its own D1 database and its own
  Vectorize index, no public address. The main Worker calls it through the `SEARCH` binding.
- **It keeps its own copy** of what can be found and never reads other services' databases:
  - `post.created`, `user.registered` and a new `search.changed` event (post edited or deleted,
    profile changed, listing created, changed or closed) are saved in the same transaction as
    the change (outbox; the market module got its own outbox for this).
  - The consumer reads the thing's **current** state and sends it to search (or a removal), so
    repeats and out-of-order events end right.
  - The cron job fills the index from what already exists (50 at a time, remembering where it
    got to), and gives meaning vectors to anything still waiting.
- **Word search:** SQLite FTS5 in D1, an inverted index (each word points at its rows), with
  prefix indexes so the last word can be unfinished while typing. Text and queries share one
  normalized form (case, accents, Arabic letter variants). Ranking: BM25, a small boost for
  likes or followers, then newest.
- **Meaning search and "More like this":** Google's EmbeddingGemma on Workers AI (multilingual,
  Arabic included), cut to its first 256 numbers (it is trained for that) and stored in
  Vectorize, about 39,000 items in the free storage. Embeddings stop at `EMBED_DAILY` (3,000) a
  day; past that only word search runs and waiting items get their vectors the next day.
- **One result list:** word and meaning results are merged by reciprocal rank fusion. Weak
  meaning matches (cosine < 0.45) are left out.
- **Fast:** search returns only ids, the main Worker fills in the cards; the hit list for a
  query is cached at the edge for 30 seconds; the app waits for typing to pause (250 ms).

## Growing past one database (later)

One D1 database holds 10 GB and one Vectorize index 20 million vectors. When Revo gets close:
split by time (one word index and one vector index per month), search the newest parts first
and stop when there are enough results. At billions of items, move the search service to a
dedicated engine (OpenSearch or similar); nothing outside `apps/search` changes.

## Consequences

- A new post can be found within seconds (the event), or up to 30 seconds for a query someone
  just made (the cache).
- Local development has no AI or Vectorize: word search only, and "More like this" uses shared
  words.
