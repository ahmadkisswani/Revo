# Phase 1 — Architecture audit and plan

December 2026. Read-only review of `main` (after PR #8). No code was changed in this phase.

## How Revo is built today

```mermaid
flowchart LR
  browser["Browser (React app)"] -->|"static files"| assets["Workers static assets"]
  browser -->|"/api/v1"| worker["revo Worker (Hono)"]
  subgraph worker_modules["Modules in one Worker"]
    auth --> authdb[("D1 auth")]
    people --> peopledb[("D1 people")]
    garage --> garagedb[("D1 garage")]
    market --> marketdb[("D1 market")]
    market -. "carsByIds() reads" .-> garagedb
  end
  worker --> worker_modules
  auth -->|"outbox"| queue[["Queue revo-events"]]
  garage -->|"outbox"| queue
  queue -->|"user.registered"| people
  queue -->|"after 5 tries"| dlq[["Dead-letter queue"]]
  cron["Cron every 5 min"] -->|"resend unsent"| queue
  garage --> kv[("KV photos")]
  market --> kv
```

Checks on this code (run locally): format, lint and type checks pass; 59 API tests, 4 web tests and
6 end-to-end journeys pass; the build passes.

## Findings

### HIGH

**H1. One bad event can block every event behind it.** `apps/api/src/lib/outbox.ts:27-53`
The relay sends up to 100 events in one `sendBatch`. If one of them cannot be sent (for example it
is too large), the whole batch fails, the attempt counter goes up, and the next run picks the same
100 again, forever. There is no limit on attempts and no "give up" state.
_Real failure:_ one broken `user.registered` event stops every new profile from being created.
_Fix:_ claim events in small batches, send them one by one when a batch fails, and park an event
after N attempts with its last error. Complexity M. No compatibility risk (additive columns).

**H2. Two relays can send the same events at the same time.** `outbox.ts:27-53`, `index.ts:44`
The fast path after a write (`waitUntil`) and the cron job both read "unsent" rows with no claim or
lease, so both can send the same events. Consumers ignore duplicates today (H-checked:
`people/service.ts:61-74` writes the marker and the profile in one batch), so nothing breaks, but it
costs queue operations and makes logs confusing, and a future non-idempotent consumer would break.
_Fix:_ an atomic claim (`UPDATE … SET claimed_until = ? WHERE … RETURNING`). Complexity S–M.

**H3. Every photo view runs the Worker and reads KV.** `apps/api/src/modules/garage/routes.ts:44-55`
Photos have `immutable` cache headers, so a browser downloads each one once, but on
`workers.dev` every new viewer still means one Worker request and one KV read. On the free plan that
is 100,000 Worker requests a day and 100,000 KV reads a day. A market page with 20 listings costs
20+ of each per visitor.
_Fix now:_ put the Cloudflare Cache API in front of the KV read (`caches.default`). _Later:_ R2 with a
custom domain so photos never touch the Worker (needs the owner's decision, see below). Complexity S.

**H4. The whole app is one 467 KB JavaScript file (140 KB gzip).** `apps/web/src/App.tsx`
Every page, including the sell form, chat and passkey code paths, loads before anything shows. On a
slow phone network this delays the first screen.
_Fix:_ load each route on demand (`React.lazy`), keep the welcome and sign-in pages small.
Complexity S. Measure before/after with the build output and a local Lighthouse run.

### MEDIUM

**M1. The market reads the garage database directly.** `apps/api/src/modules/garage/public.ts`,
`market/service.ts` (`carsByIds`). ADR 0006 chose this on purpose (a public function owned by the
garage module), but it breaks the rule "a module only reads its own database" and would not survive
moving the market to its own Worker. _Fix later:_ the market keeps its own copy of the car summary,
updated by `car.added` / `car.updated` / `car.removed` events. Complexity M.

**M2. Chat polling writes to the database every 5 seconds.** `market/service.ts` `readMessages`
Each poll of an open chat also updates "last read". Free D1 allows 100,000 writes a day, so 10 people
with a chat open for an hour use ~7,200 writes. _Fix:_ only write "last read" when there are new
messages. Complexity S.

**M3. The unread badge loads the whole inbox every 30 seconds.** `market/service.ts` `unreadCount`
It builds up to 100 conversations to count unread ones. _Fix:_ a `COUNT` query on the two indexes.
Complexity S.

**M4. No security headers on the HTML pages.** There is no `_headers` file in `apps/web/public`.
API responses have `nosniff` and `no-referrer`, but pages have no Content-Security-Policy and no
protection against being shown inside another site's frame (clickjacking).
_Fix:_ a `_headers` file with CSP (allowing Firebase and Google sign-in), `frame-ancestors 'none'`,
`Referrer-Policy`, `Permissions-Policy`. Complexity S, but test Google sign-in carefully.

**M5. Source maps are published.** `apps/web/dist/assets/*.map` (2.5 MB) are deployed with the app.
They expose the full source (not secrets). _Fix:_ build without public source maps, or upload them
privately later. Complexity S.

**M6. Closed listings keep their photos forever.** Photos are only deleted when removed one by one.
_Fix:_ delete photos some time after a listing is closed (cron). Complexity S.

### LOW

- **L1.** GitHub Actions are pinned to version tags (`@v4`), not commit hashes. Pin them.
- **L2.** Photo uploads check the real file type and size but not the image dimensions. The server
  never decodes images, so this is not a security hole; add a dimension check when images get
  processed (Phase 5).
- **L3.** No health-check endpoint and no request duration in logs (Phase 7).

### Checked and fine

- Passwords: PBKDF2-SHA256, salt and pepper, constant-time compare for unknown emails.
- Sessions: random tokens stored as hashes, HttpOnly, SameSite=Lax, Secure on https, 30-day sliding
  expiry written at most once a day.
- CSRF: custom header plus Origin check on every state change.
- Ownership: garage, market listings, photos, passkeys and chats are checked on the server; others
  get 404. Covered by tests.
- Queue consumer: the profile and the "processed" marker are written in one batch; duplicates are
  ignored; failures retry with back-off and go to the dead-letter queue after 5 tries.
- Pagination: market browsing uses cursors; lists are bounded (`LIMIT`).
- Indexes exist for every market filter, the inbox and the garage list.

## Plan (small pull requests, in this order)

| Phase | Pull request                                                                     | Fixes     |
| ----- | -------------------------------------------------------------------------------- | --------- |
| 2     | Reliable events: claim with lease, isolate bad events, park after N tries, tests | H1, H2    |
| 4     | Faster first screen: route-level code splitting, no public source maps           | H4, M5    |
| 5a    | Photo caching with the Cache API                                                 | H3        |
| 3     | Page security headers (CSP, frames) with a Google sign-in test                   | M4        |
| 6     | Cheaper chat: no write on empty polls, COUNT for the badge                       | M2, M3    |
| 6     | Market keeps its own car summary from events                                     | M1        |
| 7     | Health check, request duration and route in logs, runbook                        | L3        |
| 8     | Pin actions, staging smoke test after deploy                                     | L1        |
| 5b    | R2 + custom domain + resized variants                                            | H3 (full) |

## Decisions needed from the owner

1. **R2 for photos.** R2 has a free allowance, but Cloudflare asks for a payment card to turn it on.
   Without it, photos stay in KV behind the cache (Phase 5a), which is fine for a beta.
2. **A custom domain** (for example `revo.app` or a subdomain you own) for production and for fast,
   cached photos. `workers.dev` works for staging.
3. **The D1 limit:** the free plan allows 10 databases and Revo uses 9. The next module (posts) either
   shares a database or needs the $5 Workers Paid plan.
