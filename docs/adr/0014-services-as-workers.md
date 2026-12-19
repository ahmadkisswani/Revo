# 0014 — Each service in its own Worker

Status: accepted, December 2026. Builds on ADR 0003 (modules, events, outbox).

## Context

Revo started as one Worker with modules inside it, each with its own database and talking
through events. The owner wants each service deployed on its own, so a problem in one service
cannot take another down and each can be changed and scaled separately.

## Decision

- **One Worker per service**, split out one at a time (strangler pattern). The first is
  **alerts** (`apps/alerts`, Workers `revo-alerts-staging` / `revo-alerts`), with its database
  and migrations.
- **The main Worker is the front door** (`apps/api`): it serves the app, checks the session,
  CSRF and rate limits, and passes each request to the service that owns it.
- **Service Bindings with RPC** (`WorkerEntrypoint`): the main Worker calls
  `env.ALERTS.list(me)`, `unreadCount(me)`, `markAllRead(me)` and `apply(event)`. These calls stay
  inside Cloudflare (no public network hop) and are typed end to end.
- **Services have no public address** (`workers_dev: false`, `fetch` answers 404), so only the
  main Worker can call them, and they can trust the account id it passes.
- **Shared code lives in packages:** `@revo/contracts` (API types and now the events) and
  `@revo/server-kit` (ids, time, cursors).
- **Events stay the way services react to each other.** The queue consumer in the main Worker
  hands alert events to the alerts service, which saves them exactly once and returns who got a
  new alert; the main Worker then tells those people over the live connection.
- **Deploy order:** services first, then the main Worker (`npm run deploy:staging` at the root);
  each runs its own database migrations before it deploys. Service deploys clear the Workers
  Builds name override so they deploy under their own names (see `docs/engineering/deploy.md`).
- **Local and tests:** `wrangler dev -c apps/api/wrangler.jsonc -c apps/alerts/wrangler.jsonc`
  runs them together, so tests use the same bindings as production.

## Next

Posts, then market, garage, people and auth, each as its own Worker in its own pull request. The
live connection (Durable Object) and the queue consumer move last.
