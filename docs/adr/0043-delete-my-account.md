# 0043. Delete my account: emailed code, 30-day wait

Date: 2026-12-24 · Status: accepted (step 1: request, hide, cancel; step 2: the nightly purge)

## Context

People must be able to delete their account (Jordan PDPL 2023, GDPR art. 17; app stores require it). Deleting is permanent, so it must be really the owner, and mistakes and stolen phones need a way back. Decided with the product owner: 30-day wait; messages in other people's chats stay, shown as "Deleted account"; an emailed code confirms.

## Decision

- **Confirm by email code:** `POST /api/v1/auth/delete/code` emails a 6-digit code (same rules as other codes: 10 minutes, 5 tries, 1 a minute, 5 an hour); `POST /api/v1/auth/delete { code }` confirms. The code lives in a new `deletion_codes` table (the `email_codes` purpose list is fixed by a CHECK and tables are never rebuilt).
- **At once:** `accounts.delete_after` = now + 30 days, every session revoked (signed out on all devices), the profile, posts and listings hidden (`hidden_at` on profiles, posts, listings: one new column each), and search re-reads them so they drop out. Hidden means: profile 404, posts and listings gone from feeds, pages, search, suggestions; nobody can follow, block-target, message or add them to a group.
- **Changing your mind:** any sign-in (password, Google, passkey, reset) during the 30 days cancels: `delete_after` cleared, everything shown again, search updated; the answer says `deletionCancelled: true` and the app shows "Welcome back! Your account won't be deleted."
- **Chats:** names of hidden or deleted people come back empty; the app shows "Deleted account" and no photo.
- **After 30 days (step 2):** the nightly job (`purgeDueAccounts`, 5 accounts a run; admins can run it too: `POST /api/v1/admin/purge-accounts`) deletes the account for good:
  - What they did to other people's things is undone through the app's own actions, so counts stay right: likes and comment likes removed, comments removed, follows removed, group memberships left.
  - Groups they own pass to the longest-standing moderator, else member; a group with nobody else is deleted.
  - Their own things are really erased, not just hidden: post and comment text, names copied into posts, comments, listings and conversations, listing description and phone; photos of posts, listings, cars and the profile deleted from storage; cars, profile, About you, follows and blocks both ways, active days, sessions, passkeys, sign-in methods, codes and the account itself deleted. Empty post, comment and listing rows stay as tombstones, because other people's comments and conversations point at them.
  - People who followed them get one less "following".
  - Search drops everything of theirs.
  - Every step is safe to repeat and the account row goes last, so a run that stops halfway finishes the next night.
  - Kept on purpose: messages in other people's chats and Market conversations (shown as "Deleted account"), and reports (safety records).
  - In local development only, `force` deletes an account that asked to be deleted without waiting (for tests).

## Consequences

- Every query that shows a profile, post or listing filters `hidden_at IS NULL`; new queries must too.
