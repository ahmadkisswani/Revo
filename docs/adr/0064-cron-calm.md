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

## Amendment (December 2026): job order, time budget, failures

Review of #103 found four gaps. Changes:

**The job list has its own file and tests.** `cronJobs(env, scheduledTime)` in `apps/api/src/cron-jobs.ts`
returns the jobs in order; `scheduled()` only calls `runCron`. `tests/cron-jobs.test.ts` checks the
names and order for a normal and a nightly run, that they run one at a time, and that
`scheduled()` goes through `runCron`. Dropping a job (as happened with "post topics refill") or
going back to parallel `waitUntil` calls now fails a test.

**Nightly jobs come early.** Order on a normal run: outbox relay, AI report check, post topics
refill, search backfill. On the nightly run (02:00 UTC) retention and account purge come right
after the outbox relay. Account purge runs on every run of hour 02, not only at 02:00 (see
amendment 2). Before, they came after the AI check (up to about 160 s) and the refill (which took
all the time left), so a slow night could skip them for a whole day. The refill now gets at most
60 s (`TOPICS_REFILL_MAX_MS`).

**The 4-minute budget is best effort.** `runInTurn` does not start a job after the deadline, and
gives each job the deadline. Jobs that stop early: search backfill (between pages), topics
refill (between batches, at most 60 s), account purge (between accounts), and the AI report check
(between reports, once the reports module takes the deadline: signature
`checkReported(env, deadline?)`, agreed with the moderation work). Jobs that cannot stop early:
outbox relay and retention. They are short, but a run can still go a little past 4 minutes. That
is safe: the outbox uses claims, and the other jobs are idempotent.

**Failures are visible.** `runInTurn` ends every run with one log line
(`"message": "cron run done"`, with `ok`, `failed`, `skipped`), at error level if a job failed.
`runCron` then rejects, after all jobs ran, so Cloudflare's Cron "Past Events" shows the run as
failed. Other jobs are never stopped by this. `scheduled()` calls `controller.noRetry()`: each job
already gets one retry on "D1 DB is overloaded", and a retry of the whole run would repeat the jobs
that worked. A skipped job (no time left) is a warning, not a failure: it runs next time.

**Account purge uses `removeMany`.** A deleted account leaves search with
`removeMany("post", ids)`, `removeMany("listing", ids)`, `remove("person", id)` and `forget(id)`,
one call after another (`removeAccountFromSearch` in `modules/search/indexer.ts`), not one
`reindex` per item in parallel. `forget` is new here: the person's taste and interests are erased
too. A failed search step is logged and the erase goes on.

## Amendment 2 (December 2026): purge keeps up, failures are not "ok"

**Account purge runs in all of hour 02 UTC.** Once a night with 5 accounts per run, the purge
could fall behind (more than 5 accounts a day reaching their 30 days). It now runs on all 12 runs
of hour 02, so up to 60 accounts a day. Each run is safe to repeat, and when nothing is due it is
one read on the partial index `idx_accounts_delete_after`. Retention still runs once
(02:00-02:05).

**A job that failed inside does not report "ok".** `purgeDueAccounts` tries every account, then
throws `AccountPurgeFailed` ("2 of 5 accounts could not be deleted") if any failed. The message
has no account ids or emails; the ids are in the per-account log lines. `relayAllOutboxes` relays
every database, then throws naming the databases that failed, with the reason (so the one retry on
"D1 DB is overloaded" still works; a resend is safe because of claims and dedup).

**The admin "purge now" route keeps answering 200.** `POST /admin/purge-accounts` calls `purgeNow`,
which returns `{ deleted, failed }`. A partial failure is not a 500: the deleted accounts are
really gone, and the rest are tried again on a later run. `failed` is a new field (a count).

**An account that always fails goes last.** The purge queue was `ORDER BY delete_after LIMIT 5`, so
five accounts that always fail would block every other account for good. New column
`accounts.purge_attempts` (auth migration 0008, additive; no new index, the queue uses `idx_accounts_delete_after`): each failed purge adds
one, and the queue is `ORDER BY purge_attempts, delete_after`. A failing account is still tried
when there is room. A new deletion request starts again at 0. We did not move `delete_after`
forward instead: signing in before that time cancels the deletion, and a half-erased account must
not be brought back.

## Amendment 3 (December 2026): retry transient D1 errors too

Staging showed `outbox relay failed — MARKET_DB — D1_ERROR: Network connection lost.` on about 9
runs in two hours, on a tiny database with nothing to send: a short D1 hiccup, not a bug. The
Cloudflare D1 docs (Debug D1, "List of D1_ERRORs") say to retry these.

- `isTransientD1Error` (`apps/api/src/lib/d1-errors.ts`) knows the errors the docs mark "Retry the
  operation": network connection lost, reset because its code was updated, storage reset (while
  starting up or later), cannot resolve due to a transient issue, replica disconnected. "D1 DB is
  overloaded" stays on the list. Not on the list: storage timeouts and CPU-limit resets (the query
  would fail again), client disconnects, the free-tier write limit.
- `runInTurn` gives a job its one retry (after 2 s, if time is left) for any of these. When the
  retry works, it logs `"cron job ok after retry"` at **warn**, and the job counts as ok.
- A job can say `retry: false`. The AI report check does: it writes a strike before it saves the
  check, so a retry after an error between them could give a second strike for one report. It is
  picked up on the next run instead. This goes away once the moderation check writes both
  together.
