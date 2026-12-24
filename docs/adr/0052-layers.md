# 0052. Layers: API, middleware, service, repository; logic only in the backend

Status: accepted

## Context

Every app (the website now, phone apps later) must get the same answers from `/api/v1`. When a
rule or a calculation lives in the web app, a phone app has to copy it, and the copies drift.
Inside the API, SQL and rules were mixed into route handlers and services, so the same query was
written more than once and rules were hard to find.

## Decision

Four layers in the API, and a web app that only renders:

| Layer          | Where                                                                 | Holds                                                                                         | Never holds                   |
| -------------- | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ----------------------------- |
| API            | `apps/api/src/modules/<m>/routes.ts`                                  | parse and validate input (contracts zod), pick the guard, call one service, return JSON       | rules, SQL, calculations      |
| Middleware     | `apps/api/src/middleware/*`                                           | cross-cutting checks: caller/session, admin guard, rate limit, client header                  | feature logic                 |
| Service        | `apps/api/src/modules/<m>/service.ts` (and other files of the module) | rules, permissions, limits, ranking, calculations, events                                     | SQL                           |
| Repository     | `apps/api/src/modules/<m>/repository.ts`                              | all SQL of the module, small functions named by intent (`carRowsOfOwner`, `saveFollowChange`) | rules (no "may I", no limits) |
| Web            | `apps/web/src/pages`, `components`                                    | drawing and UI state (open/closed, typed text, chart geometry, number formatting)             | business rules, calculations  |
| Web API access | `apps/web/src/api/*`                                                  | the only place that talks to the server (`api()`, `upload()`, query cache)                    | rules                         |

Rules for future code:

1. A route handler is `parse → guard → call → respond`. HTTP-only concerns (cache headers, the
   shared edge cache of a whole response, file download headers) may stay there.
2. A write that must be atomic (a change plus its outbox event) is one repository function that
   takes the event; the service builds the event.
3. A number or decision a screen needs comes from the API as a field (additive fields are fine).
   Shared input limits in `packages/contracts` (`MAX_*`) may be used by apps for input hints; the
   API still enforces them.
4. Pure maths goes in its own file with unit tests (e.g. `admin/analysis.ts`).
5. `apps/api/tests/layers.test.ts` fails when a `routes.ts` runs SQL, or when a moved module has
   SQL outside its `repository.ts`.

## Audit (December 2026) and what moved

### Web app

| Place                                                                                                                    | Logic                                                                                                                                                | Now                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `pages/Admin.tsx`                                                                                                        | 30-day fill, week change, top-5 + Other, shares, ratios, stickiness, error rate, average speed, daily average, fullest database and the 8 GB warning | API: `AdminOverview.analysis` (`admin/analysis.ts`); the page only draws it           |
| `api/people.ts`, `api/groups.ts`, `api/market.ts`, `api/garage.ts`                                                       | four copies of the raw-body photo upload with the client header and error mapping                                                                    | one `upload()` in `api/client.ts`                                                     |
| `api/posts.ts`, `api/chats.ts`                                                                                           | two more form uploads                                                                                                                                | second step (files were being changed by other work)                                  |
| `pages/ListingPage.tsx`, `components/ListingCard.tsx`                                                                    | "is this my listing" (`seller.id === me.id`) decides edit/close vs save/report                                                                       | second step: a `mine` field on `Listing`                                              |
| `pages/CarPage.tsx`                                                                                                      | "is this my car" (`ownerId === me.id`) decides the owner buttons                                                                                     | second step: a `mine` field on `Car` from garage endpoints                            |
| `components/PostCard.tsx`, `pages/PostPage.tsx`                                                                          | "is this my post" and "can I edit" (`author.id === me.id && kind === "post"`)                                                                        | second step: `mine`/`canEdit` on `Post` (comments already have `canEdit`/`canDelete`) |
| `pages/Inbox.tsx`                                                                                                        | merges chats and market conversations, sorts by time, counts unread                                                                                  | second step: one inbox list from the API                                              |
| `pages/Groups.tsx`                                                                                                       | hides groups I'm in from "discover"                                                                                                                  | second step                                                                           |
| `pages/ProfilePage.tsx`                                                                                                  | `isMe` (my own profile)                                                                                                                              | second step: `isMe` on `Profile`                                                      |
| `pages/NewPost.tsx`, `NewListing.tsx`, `ListingPage.tsx`, `Garage.tsx`, `ChatPage.tsx`, `ShareSheet.tsx`, `NotesRow.tsx` | input limits from contracts (`MAX_*`)                                                                                                                | kept: input hints only, the API enforces them (rule 3)                                |

### API route handlers with rules or SQL

| Route file         | Found                                                                                                                        | Now                                                                                        |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `admin/routes.ts`  | all dashboard SQL and maths; reports-queue name lookup SQL; "can't suspend yourself"; appeal decision + notify; admin guards | `admin/repository.ts`, `admin/service.ts`, `admin/analysis.ts`, `middleware/admin.ts`      |
| `market/routes.ts` | hiding blocked sellers from the market list; "blocked looks like missing" on a listing; which texts of a listing are checked | `market/service.ts` (`browseListingsFor`, `listingFor`, `listingTexts`)                    |
| `people/routes.ts` | post-count SQL; "profile still being set up"; which avatar address (photo domain or Worker)                                  | `people/service.ts` (`myProfile`, `profilePage`, `avatarLocation`), `people/repository.ts` |
| `push/routes.ts`   | display-name SQL                                                                                                             | `people/service.ts` (`displayNameOf`), re-exported                                         |
| `groups/routes.ts` | two queries                                                                                                                  | second step                                                                                |

### Services with raw SQL

| Module                                                                                                                                                                          | Now                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| admin (`roles.ts`)                                                                                                                                                              | `admin/repository.ts`                              |
| people (`service`, `details`, `notes`, `suggestions`, `export`)                                                                                                                 | `people/repository.ts`                             |
| garage (`service`, `public`)                                                                                                                                                    | `garage/repository.ts`                             |
| market (`service`)                                                                                                                                                              | `market/repository.ts`                             |
| posts, chats, groups, reports, auth (`service`, `purge`, `deletion`, `google`, `passkeys`, `email-codes`), `lib/outbox`, `lib/analytics`, `lib/retention`, `middleware/session` | second step and later (posts, chats, groups first) |

Two queries of other modules' databases now sit in `people/repository.ts` (`postsCountOf` reads
posts, `openChatPartnerIds` reads chats). They move to the posts and chats repositories in the
second step.

## Consequences

- `GET /api/v1/admin/overview` has a new `analysis` field; the old fields are unchanged. Its
  edge-cache key changed (`admin/v2/overview`) so no old copy without `analysis` is served.
- The admin web unit tests moved to `apps/api/tests/admin-analysis.test.ts` (pure maths) and
  `admin.test.ts` (the field over HTTP).
- Some `IN (?, ?, …)` lists became `IN (SELECT value FROM json_each(?))`, which also removes the
  100-values limit of D1 for those lists.
- No database change, no visual change (the admin dashboard screenshots before and after are the
  same pixels: `docs/screenshots/layers-admin-*.png`).
