# 0064. The 5-minute cron runs its jobs one after another

Status: accepted

## Context

On staging the 5-minute cron failed about 37 times a day with
`D1_ERROR: D1 DB is overloaded. Requests queued for too long.` (analysis P1-3). The causes:

- `scheduled()` in `apps/api/src/index.ts` started every job at the same moment (outbox relay over
  every database, the AI report check, the nightly retention and account purge, the search
  backfill), each in its own `waitUntil`.
- The search backfill sent up to 12 pages of 50 things per run, and read its progress with three
  separate calls.
- The search Worker's `upsert` removed photo-only posts with one `DELETE` each, all in parallel
  (`Promise.all`).
- `learn` read interest tags with `tag IN (?, ?, ...)`. With 100 items of several tags each this
  went past D1's 100 bound values, and the call failed quietly (P2-3).

## Decision

**One job at a time, inside a time budget.** `runInTurn` (`apps/api/src/lib/cron.ts`) runs the
jobs in order: outbox relay, AI report check, retention and account purge (nightly only), search
backfill. A run may take 4 minutes (`CRON_BUDGET_MS`), so it ends before the next one starts. A job
not started by then waits for the next run. Each job gets the deadline, so the backfill stops
between pages. A failed job is logged with its name (`"job": "search backfill"`) and the next job
still runs. On `D1 DB is overloaded` the job is tried once more after 2 seconds.

**A smaller backfill.** Pages of 25 things, at most 2 pages per kind per run, one call at a time.
Progress for all kinds is read in one call (new `backfillStates()` RPC). When everything is filled,
a run is one read plus the waiting-vectors step.

**Batched deletes in the search Worker.** New RPC `removeMany(kind, ids)`: removes many things of one
kind with one batch on D1 (100 ids per statement through `json_each`) and Vectorize deletes of 100
ids each, one after another. `upsert` and `remove` use it, so photo-only posts never fire parallel
queries. The later account-erase work (analysis P1-4/P1-5) uses `removeMany` for a person's posts and
listings, and the existing `forget(accountId)` for their taste and interests.

**Layers.** All SQL of the search Worker is now in `apps/search/src/repository.ts`; a test fails if
another file in `apps/search/src` has SQL. Long lists (tags, waiting docs) go in as one JSON value
with `json_each`.

## Consequences

- Fewer queries reach one database at the same time; the D1 overload errors should stop.
- The first fill of a large index is slower (at most 150 things per run, about 43,000 a day). New
  things are still indexed at once through events; the backfill only covers what existed before.
- The search Worker has Node tests that run its real SQL on SQLite (`apps/search/tests/support/d1.ts`),
  and that fake fails past 100 bound values, as D1 does.
- `backfillState(kind)` stays for now, so an older main Worker keeps working during a deploy.
