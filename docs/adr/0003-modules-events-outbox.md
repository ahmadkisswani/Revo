# 0003: Modules talk through events, sent with an outbox

**Status:** accepted

## Context

Signing up must create an account (auth) and a profile (people), and each lives in its own database. D1 has no transactions across databases.

## Decision

- auth writes the account and a `user.registered` row in its `outbox` table in one D1 batch, which is a transaction.
- A relay sends outbox rows to the Queue: once right after the request, and again from a cron job every 5 minutes for anything unsent.
- people applies the event and records its id in `processed_events` in one batch. A repeated delivery is a no-op.
- Failed messages retry with back-off and go to a dead-letter queue after 5 tries.

## Consequences

- No event is lost when the queue is briefly down, and none is applied twice.
- A profile appears moments after sign-up, not in the same request. The app treats a missing profile as "still being set up".
