# 0053. Repositories for posts, chats and groups; a module reads only its own database

Status: accepted

## Context

ADR 0052 moved the SQL of admin, garage, market and people into their `repository.ts`. Posts,
chats and groups still had SQL in their services (and two queries in `groups/routes.ts`). Some
modules also read other modules' databases: people counted posts in `POSTS_DB` and read open
chats in `CHATS_DB`; chats and groups read names, profiles and follows in `PEOPLE_DB`.

## Decision

1. **All SQL of posts, chats and groups is in their `repository.ts`.** Services keep the rules
   (who may see, edit or delete; limits; which tags a post gets; when to tell someone). Routes
   only parse, guard, call and respond.
2. **A module reads only its own database.** When it needs something of another module, it calls
   that module's public function, never its tables.

What moved:

| From                                                            | To                                                                                           |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `posts/service.ts`, `posts/foryou.ts`, `posts/shared.ts`        | `posts/repository.ts` (`posts/shared-repository.ts` folded in)                               |
| `chats/service.ts`                                              | `chats/repository.ts`                                                                        |
| `groups/service.ts`                                             | `groups/repository.ts`                                                                       |
| `groups/routes.ts` (moderators and group name for alerts)       | `groups/alerts.ts` (`tellModeratorsIfAsked`, `tellAfterModeration`) + `groups/repository.ts` |
| `people/repository.ts` `postsCountOf` (read `POSTS_DB`)         | `posts/public.ts` `postsCountOf` → `posts/repository.ts`                                     |
| `people/repository.ts` `openChatPartnerIds` (read `CHATS_DB`)   | `chats/public.ts` `openChatPartnerIds` → `chats/repository.ts`                               |
| chats and groups reading names, profiles, follows (`PEOPLE_DB`) | `people/service.ts` `personShown`, `shownDisplayNames`, `isFollowing`, `displayNames`        |
| `share/service.ts` importing `posts/shared-repository`          | `posts/shared.ts` `alreadySharedInto`, `sharedPostsSince`                                    |

A write that must be atomic (a change plus its outbox event) is one repository function that
takes the event (ADR 0052 rule 2), e.g. `insertPost`, `saveLike`, `softDeletePost`.

`apps/api/tests/layers.test.ts` now also checks posts, chats and groups (no `.prepare(` or
`.batch(` outside `repository.ts`), every `routes.ts` with no exemption, and that posts, chats and
groups use only their own `env.<DB>`.

## Consequences

- No change to `/api/v1`, no database change, no visual change. All existing tests pass as before.
- Some `IN (?, …)` lists of names became `json_each(?)` (no 100-values limit there any more).
- Still reading other modules' databases (later steps): `auth/purge.ts` and `auth/deletion.ts`
  (account removal), `reports/service.ts`, `admin/service.ts` (dashboard counts) and
  `people/repository.ts` `personalDataRows` (the data export). They need SQL moved too; the reports,
  auth and `lib/*` services still have their own SQL.
