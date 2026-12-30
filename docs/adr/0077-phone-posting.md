# 0077. Posting from the phone app

Date: 2026-12-30

## Status

Accepted

## Context

The phone app (ADR 0075) must post like the website's NewPost page, on the same /api/v1, with no
rules in the app. Phones lose work when the app is closed, and uploads on mobile data are slow.

## Decision

- `lib/features/compose`: the same form as the website (Post or Question, car make with the
  website's suggestions, words, up to 4 photos, which of my cars). One multipart `POST /posts`,
  the same fields as apps/web/src/api/posts.ts. Photos go through the chats picker, so they are
  resized and cleaned of hidden data (ADR 0076).
- Moderation answers (`content_blocked` with `reason`, `action`, `until`) are turned into words
  exactly like the website's i18n `error()`, from the same texts (keys.json). Self-harm gets the
  caring message. The app checks nothing itself.
- Edit (`PATCH /posts/:id`, words only) and delete (`DELETE /posts/:id`, after asking) show only
  when the server's `canEdit` / `canDelete` say so.
- Upload progress comes from dio; offline or server errors keep the post on screen with "Try again".
- The unsent post is a draft in the app's private folder (Application Support, `path_provider`),
  photos as files. It is deleted when the post is sent and when the person signs out (any way the
  sign-in ends). It never goes to the server.
- Limits and the make list are copies of packages/contracts, guarded by a test.

## Consequences

- No API change.
- The website has no GIFs on posts and no post edit screen yet; the API has no GIF field on posts.
  GIFs on posts need an additive POSTS_DB column and web display first (separate PR).
