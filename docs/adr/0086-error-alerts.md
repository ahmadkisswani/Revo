# 0086. Error alerts by email, and a recovery guide

Date: 2026-12-31
Status: accepted

## Context

Production keeps 1 in 100 log lines (ADR 0019), errors included, and nothing told anyone when
something broke. Events that failed every retry went to a dead-letter queue that nobody read;
Cloudflare deletes them after 4 days. There was no written way to get data back.

## Decision

- **After each cron run, `checkHealth` (`apps/api/src/lib/health.ts`) emails** the contact address
  of `config/site.json` through the email service Revo already has. No new service, secret or cost.
- **What counts as a problem:** a failed cron job; events parked in an outbox; events that failed
  every retry; 20 or more server errors (5xx) in this hour or the one before.
- **Not a flood:** all problems go in one email, and the same problem again after 6 hours at the
  earliest (`health_notices`). It is marked as told only after the email went out, so a failed
  email is tried again 5 minutes later. If the check itself fails, the cron run fails, which
  Cloudflare shows in "Past Events".
- **The dead-letter queues have a consumer** (the main Worker) that saves the events in
  `failed_events`, so they can be sent again.
- **Reasons of server errors** are counted per hour, route pattern and message (`api_errors`), as
  the logs mostly drop them. The pattern (`/posts/:id`), never the real address.
- These three tables are in the analytics database. The nightly clean-up deletes rows after 14
  days: an event can hold a person's name.
- **Recovery:** `docs/engineering/recovery.md` says what each email means, how to send events again,
  and how to restore a database with D1 Time Travel.

## Consequences

- The emails can't tell that Revo or Cloudflare is down completely. That needs an uptime checker
  from outside on `/api/v1/health`.
- Errors inside the alerts, moderation and search Workers show only when they fail a request, a job
  or an event of the main Worker.
- Photos in R2 have no history: a deleted photo can't come back.
