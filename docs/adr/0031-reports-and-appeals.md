# 0031 — Reports and appeals

Status: the admin queue below was replaced by ADR 0067 (the AI decides every report and appeal).

## Context

The word and photo checks (ADR 0016) catch a lot, but not everything: scams, fake listings,
bullying that uses clean words. People need a way to tell us, and someone who was suspended
needs a way to ask for a second look.

## Decision

- **Report anything**: a post, comment, listing, person, group or private message, with a
  reason (spam, hate, harassment, sexual, violence, scam, other) and an optional note.
  `POST /api/v1/reports`. The server finds the owner and a short text itself; nothing about
  the target is taken from the reporter. You can only report what you can see (a private
  group's post, a chat you are in). You can't report yourself. Reporting twice counts once.
- **Storage**: `reports` and `appeals` tables in the moderation database, next to strikes and
  suspensions, behind the moderation Worker. The API calls it through the service binding.
- **Admin queue** (`/admin/reports`, admins only, 404 for others): one row per reported thing,
  most reported first. Actions:
  - _Remove_: deletes the post or comment, closes the listing, hides the group, or replaces a
    chat message with "removed" (its media stays private for evidence). All its open reports close.
  - _It's fine_: closes the reports.
  - _Suspend_: 1, 3, 7 or 30 days, or for good. Uses the same suspension as ADR 0016.
- **Appeals**: a suspended person can send one appeal at a time (`POST /api/v1/appeals`, the
  only write a suspended account may make besides sign-in). An admin lifts the suspension or
  keeps it. `GET /api/v1/appeals/mine` shows the answer.
- The reported person never learns who reported them.

## Consequences

- Phone apps get the same endpoints (they appear in `/api/v1/openapi.json`).
- No alert is sent yet when an appeal is answered; the banner shows the result. Alerts come
  with phone notifications.
- The queue is capped at 100 rows; enough until there is a team of moderators.
