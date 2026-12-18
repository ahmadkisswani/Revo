# 0001: Serverless on Cloudflare

**Status:** accepted

## Context

Revo has to start cheap and grow without a rewrite. Its developer also maintains a Java microservices version of the same design.

## Decision

- Run Revo as Cloudflare Workers, with D1 for data, Queues for events, R2 for photos, Durable Objects for live updates, and KV for caching.
- Write it in TypeScript with Hono.
- Start as one Worker made of modules; split a module into its own Worker only when its load or team needs it.

## Consequences

- Idle cost is close to zero, and scaling is automatic: Workers run near users and add copies with traffic.
- D1 has a size limit per database, so each module gets its own database. Postgres through Hyperdrive is the way out if one outgrows it.
- Fewer moving parts than containers plus Kafka. The trade-off is less control over the runtime: no long-running processes, and limits on CPU time per request.
