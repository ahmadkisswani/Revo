# Architecture

## Shape

Revo is one Cloudflare Worker made of **modules**. A module owns its routes, its D1 database and its event handlers. Today: `auth`, `people`, `garage` and `market`. Coming next: `posts`, `feed`, `alerts`.

Rules that keep modules independent, so any one can later move into its own Worker:

1. A module reads and writes only its own database.
2. A module tells others what happened by publishing an event; it never calls their code directly.
3. Shared shapes live in `packages/contracts`; nothing else is shared.

## Layers (ADR 0052)

Business logic lives only in the backend. Each module has the same layers:

- **`routes.ts` — API layer.** Parse and validate input with the shared zod schema, pick the guard, call one service function, return JSON. No rules, no SQL.
- **`apps/api/src/middleware/` — in between.** Only things every feature needs: the caller's session, the admin guard (`middleware/admin.ts`), rate limits, the client header. No feature logic.
- **`service.ts` (and the module's other files) — rules.** Who may do what, limits, ranking, calculations, events. Calls the repository; never writes SQL.
- **`repository.ts` — SQL.** Every query of the module, as small functions named by intent. No rules.
- **Web app — renders.** Pages and components draw what the API sends and keep UI state only. `apps/web/src/api/` is the only code that talks to the server (`api()` for JSON, `upload()` for files). If a screen needs a number or a decision, the API returns it as a field: `mine`, `canEdit`, `canDelete`, `isMe`, a group member's `actions`, and the Inbox already merged and counted (`GET /api/v1/inbox`, ADR 0054), and the Alerts list already in sections and folded rows (`GET /api/v1/alerts/sections`, days in the app's time zone from the `X-Revo-TZ` header, ADR 0055). The web never compares the signed-in id with an owner id.

The `public` module (shared links for visitors, ADR 0073) owns no database: its `repository.ts` has no SQL and only calls other modules' `public.ts`; the Worker also runs it for `/posts/*`, `/market/*`, `/listings/*` and `/people/*` to put link previews in the page head.

Modules with all their SQL in `repository.ts`: admin, auth, chats, garage, groups, market, people, posts (ADR 0052, 0053, 0056, 0057). Reports owns no database and has no SQL. Admin reads only its `admins` table; dashboard counts and the "download my data" parts come from each module's public functions. The moderation Worker's decision rules for reports and appeals are pure functions in `apps/moderation/src/rules.ts`, and their SQL is in `apps/moderation/src/repository.ts` (ADR 0067). The alerts Worker keeps all its SQL in `apps/alerts/src/repository.ts` (ADR 0058); its sections read only a person's newest 1,000 alerts (older ones are not shown in the app; each page says `hasUnread` so the badge can always be cleared, ADR 0061). In `lib/`, SQL is in `*-repository.ts` (outbox, analytics); `lib/retention.ts` keeps its nightly list of deletes in one place on purpose (ADR 0057).

**A module reads only its own database (ADR 0053).** When it needs something of another module, it calls that module's public function (`posts/public.ts`, `chats/public.ts`, `garage/public.ts`, `market/public.ts`, `groups/public.ts`, `people/public.ts`, `auth/public.ts`, or an exported service function such as `people/service.ts` `displayNames`), never its tables.

`apps/api/tests/layers.test.ts` fails if a `routes.ts` runs SQL, if a module that has moved keeps SQL outside its `repository.ts`, or if posts, chats or groups touch another module's database.

Removing an account (ADR 0043, 0056) goes through each module: `auth/purge.ts` calls `undoAccountActivity`, `eraseAccountPosts`, `eraseAccountListings`, `eraseAccountCars`, `eraseAccountProfile`, `leaveAllGroups` and so on, in a fixed order, with the account rows last.

## Request path

1. The browser calls `/api/v1/...` on the same origin. Static assets are served without running the Worker; `/api/*` runs it first.
2. `requestContext` sets a request id and security headers.
3. `csrfGuard` checks writes for the `X-Revo-Client` header and our `Origin`.
4. `loadCaller` resolves the session cookie (or a phone's `Authorization: Bearer` access token): it hashes the token, then looks it up in `revo-auth`.
5. The module's route validates input with the shared zod schema and does its work.
6. Errors become problem details. Unknown errors are logged with the request id and shown as a generic 500.

## Phone apps (ADR 0026, 0074)

The Flutter app (Android, iOS) uses the same `/api/v1`, with tokens instead of the cookie:

- Sign in (password, sign-up, Google, passkey, password reset) with `X-Revo-Session: token`, `X-Revo-Device-Id` and `X-Revo-Device-Name` (URI-encoded). The answer has `tokens`: a 15-minute access token and a 60-day refresh token. No cookie.
- Every other request: `Authorization: Bearer <access token>`. CSRF checks are for cookies only (a request with a cookie is always checked).
- `POST /auth/token/refresh` `{ refreshToken }` (same device id) swaps the refresh token for a new pair, in one batch. The same phone may resend a just-swapped token once, within 30 seconds (it gets another pair); any other reuse ends the whole sign-in. A sign-in ends 365 days after it started. Refresh is rate-limited per token and, more loosely, per IP; 429 is not a sign-out.
- Always send `X-Revo-Client: web`: refresh and sign-in have no bearer token, and a bearer request that carries any cookie is CSRF-checked like the website.
- The live socket closes (code 4401) when the sign-in ends, on password reset or deletion, and when a phone's access token runs out.
- A phone sign-in is a row in `sessions`, its tokens are SHA-256 hashes in `session_tokens` (`auth/app-tokens.ts`, SQL in `auth/repository.ts`). Sign-out, password reset and account deletion end it like a browser session; a suspended account can read, not write.
- `GET /auth/devices` and `DELETE /auth/devices/:id`: where I am signed in, and signing one out.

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
