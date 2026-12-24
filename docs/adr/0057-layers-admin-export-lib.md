# 0057. Admin counts, "download my data" and lib/ follow the layers rule

Status: accepted

## Context

ADR 0053 left a list. The admin dashboard read the tables of auth, posts, market and analytics
itself. "Download my data" (`people/repository.ts` `personalDataRows`) read eight databases from
the people module. `lib/outbox`, `lib/analytics` and `lib/retention` had their SQL mixed with
their logic.

## Decision

1. **Admin reads only its own table.** The admin module owns `admins` (in AUTH_DB, ADR 0048).
   Dashboard counts come from public functions of the module that owns the data:

   | Number                                 | Now asks                                                                                     |
   | -------------------------------------- | -------------------------------------------------------------------------------------------- |
   | people, new sign-ups                   | `auth/public.ts` `accountsCount`, `accountsPerDay`                                           |
   | posts, likes, comments per day         | `posts/public.ts` `postsPerDay`                                                              |
   | listings, market messages per day      | `market/public.ts` `marketPerDay`                                                            |
   | active people, countries, apps, health | `lib/analytics.ts` `activePerDay`, `activeOn`, `activeSince`, `topActiveBy`, `apiHoursSince` |
   | database sizes                         | `lib/database-size.ts` `databaseBytes` (asks `SELECT 1`, reads no table)                     |

   The admins list and "add admin by email" get emails and names from `auth/public.ts`
   (`accountsByIds`, `accountByEmail`, `accountEmail`).

2. **Each module gives its own part of "download my data".** `people/export.ts` gathers
   `personalAccountData` (auth), `personalDataRows` (people, own database only),
   `personalGarageData`, `personalPostsData`, `personalMarketData`, `personalChatsData`,
   `personalGroupsData` and `personalAnalyticsData`. Each runs its SQL in its own repository. The
   file is the same: same sections, same order, same columns; secrets are still dropped by name.

3. **lib/.** The analytics database belongs to `lib/analytics.ts`; its SQL is in
   `lib/analytics-repository.ts` (also `forgetActiveDays` for account deletion). The outbox SQL is
   in `lib/outbox-repository.ts`; `outbox.ts` keeps the rules (claim, send, retry, park), and
   `outboxInsert` is still exported from `lib/outbox`.
   **`lib/retention.ts` is the exception, on purpose:** the nightly plan is a list of `DELETE`
   statements over every module's database. Keeping them in one list is the point (ADR 0028): one
   place shows everything Revo removes and when. Splitting it into eight modules would hide that.
   `lib/database-size.ts` is also infrastructure that runs on every database.

`apps/api/tests/layers.test.ts` now also fails if admin names a database other than AUTH_DB or a
table other than `admins`, if any people file names a database other than PEOPLE_DB, or if `lib/`
has SQL outside a `*-repository.ts` (except `retention.ts` and `database-size.ts`). It also holds
the checks for auth and reports (ADR 0056); they start once that work is in.

## Consequences

- No change to `/api/v1`, no database change, no visual change. The admin dashboard
  screenshots before and after are the same pixels (the "Updated" time and the sampled health
  numbers are masked): `docs/screenshots/layers-lib-before-*.png`, `layers-lib-after-*.png`.
  The overview JSON (without time, health and sizes) was the same too.
- The data export does fewer round trips: auth, posts, market and groups each read their part in one batch.
- Still left: `lib/retention.ts` (by design, above).
