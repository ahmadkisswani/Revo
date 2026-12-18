# Architecture

## Shape

Revo is one Cloudflare Worker made of **modules**. A module owns its routes, its D1 database and its event handlers. Today: `auth`, `people`, `garage` and `market`. Coming next: `posts`, `feed`, `alerts`.

Rules that keep modules independent, so any one can later move into its own Worker:

1. A module reads and writes only its own database.
2. A module tells others what happened by publishing an event; it never calls their code directly.
3. Shared shapes live in `packages/contracts`; nothing else is shared.

## Request path

1. The browser calls `/api/v1/...` on the same origin. Static assets are served without running the Worker; `/api/*` runs it first.
2. `requestContext` sets a request id and security headers.
3. `csrfGuard` checks writes for the `X-Revo-Client` header and our `Origin`.
4. `loadCaller` resolves the session cookie: it hashes the token, then looks it up in `revo-auth`.
5. The module's route validates input with the shared zod schema and does its work.
6. Errors become problem details. Unknown errors are logged with the request id and shown as a generic 500.

## Events

| Event             | Published by | Consumed by | Effect                     |
| ----------------- | ------------ | ----------- | -------------------------- |
| `user.registered` | auth         | people      | Creates the public profile |

Every event carries `id`, `type`, `version`, `occurredAt` and `data`.

**Publishing** uses a transactional outbox:

- The change and the event row are written in one D1 batch, which is a transaction.
- The relay sends the event to the Queue right after the request, and marks it sent.
- A cron job every 5 minutes sends anything still unsent.

**Consuming** is idempotent:

- The handler inserts the event id into `processed_events` in the same batch as its change. A redelivery changes nothing.
- Failures are retried with back-off. After 5 tries the message goes to the dead-letter queue.

## Data

| Database      | Tables                                          |
| ------------- | ----------------------------------------------- |
| `revo-auth`   | `accounts`, `sessions` (token hashes), `outbox` |
| `revo-people` | `profiles`, `processed_events`                  |

Each module has its own database, so no single database grows too big. If one outgrows D1, it moves to Postgres through Hyperdrive with the same SQL.

## Environments

|            | Worker         | Databases                                  | Queue                       |
| ---------- | -------------- | ------------------------------------------ | --------------------------- |
| Local      | `wrangler dev` | local D1                                   | local queue                 |
| Staging    | `revo-staging` | `revo-auth-staging`, `revo-people-staging` | `revo-events-staging` + DLQ |
| Production | `revo`         | `revo-auth`, `revo-people`                 | `revo-events` + DLQ         |
