# 0056. Layers for auth and reports; account removal goes through each module

Status: accepted

## Context

ADR 0053 left a list. The auth module (sign-up, sign-in, codes, Google, passkeys, account
deletion and purge) and the reports module still had SQL in their services, and the routes of
both still held some rules. Worse, `auth/purge.ts`, `auth/deletion.ts` and `reports/service.ts`
wrote to or read other modules' databases directly (posts, market, garage, people, groups,
chats, analytics). The session middleware also read the auth database itself.

## Decision

1. **All auth SQL is in `auth/repository.ts`.** Services keep the rules (codes, limits,
   who may sign in, the order of an account's removal). A write that must be atomic is one
   repository function (`insertAccount` with its event and Google identity, `savePasswordReset`,
   `saveDeletionRequest`, `deleteAccountRows`).
2. **Routes are thin.** `auth/actions.ts` has one function per auth endpoint
   (`verifyEmail`, `resetPasswordWithCode`, `sendDeleteCode`, `confirmDeletion`,
   `openSession`, `currentSessionUser`…). Routes keep only cookies and headers. The appeal rules
   moved to `reports/service.ts` (`assertCanAppeal`, `appeal`).
3. **Each module erases its own rows.** Purge and deletion call public functions:

   | Module | Function (in `public.ts`, SQL in its `repository.ts`)                                                    |
   | ------ | -------------------------------------------------------------------------------------------------------- |
   | posts  | `undoAccountActivity`, `eraseAccountPosts`, `setAccountPostsHidden`, `postForReport`, `commentForReport` |
   | market | `eraseAccountListings`, `setAccountListingsHidden`, `listingForReportOf`                                 |
   | garage | `eraseAccountCars`                                                                                       |
   | people | `unfollowEveryone`, `eraseAccountProfile`, `setProfileHidden`, `profileForReportOf`                      |
   | groups | `leaveAllGroups` (members leave, owned groups are handed over), `groupForReport`, `adminRemoveGroup`     |
   | chats  | `messageForReportOf`, `adminReplaceMessage`                                                              |
   | auth   | `accountEmail`, `sessionByTokenHash`, `slideSession`                                                     |
   | lib    | `lib/analytics.ts` `forgetActiveDays`                                                                    |

   `purge.ts` now only decides the order, which is unchanged: undo likes, comment likes,
   comments, follows and group memberships; erase posts, listings, cars, profile, active days;
   delete photos; update search; the account rows last. Every step is still safe to repeat.

4. **Reports owns no database.** It has no SQL and no repository; it asks the other modules.

`apps/api/tests/layers.test.ts` checks auth and reports (added by the `lib` work, ADR 0057).

## Consequences

- No change to `/api/v1`, no database change, no visual change (no screenshots). All existing
  tests pass as before, `account-purge.test.ts` unchanged.
- Still left: the admin dashboard counts, the data export and `lib/*` (ADR 0057).
