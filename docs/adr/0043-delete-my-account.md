# 0043. Delete my account: emailed code, 30-day wait

Date: 2026-12-24 · Status: accepted (step 1: request, hide, cancel; step 2: the nightly purge)

## Context

People must be able to delete their account (Jordan PDPL 2023, GDPR art. 17; app stores require it). Deleting is permanent, so it must be really the owner, and mistakes and stolen phones need a way back. Decided with the product owner: 30-day wait; messages in other people's chats stay, shown as "Deleted account"; an emailed code confirms.

## Decision

- **Confirm by email code:** `POST /api/v1/auth/delete/code` emails a 6-digit code (same rules as other codes: 10 minutes, 5 tries, 1 a minute, 5 an hour); `POST /api/v1/auth/delete { code }` confirms. The code lives in a new `deletion_codes` table (the `email_codes` purpose list is fixed by a CHECK and tables are never rebuilt).
- **At once:** `accounts.delete_after` = now + 30 days, every session revoked (signed out on all devices), the profile, posts and listings hidden (`hidden_at` on profiles, posts, listings: one new column each), and search re-reads them so they drop out. Hidden means: profile 404, posts and listings gone from feeds, pages, search, suggestions; nobody can follow, block-target, message or add them to a group.
- **Changing your mind:** any sign-in (password, Google, passkey, reset) during the 30 days cancels: `delete_after` cleared, everything shown again, search updated; the answer says `deletionCancelled: true` and the app shows "Welcome back! Your account won't be deleted."
- **Chats:** names of hidden or deleted people come back empty; the app shows "Deleted account" and no photo.
- **After 30 days (step 2):** the nightly job deletes the account for good, using the same delete actions as the app (so counts and photos stay right), and keeps messages in other people's chats.

## Consequences

- Every query that shows a profile, post or listing filters `hidden_at IS NULL`; new queries must too.
