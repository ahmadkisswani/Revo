# 0011 — Alerts

Status: accepted, December 2026

## Decision

- **An `alerts` module with its own D1 database** (`revo-alerts`). It only reacts to events and
  never reads another module's database.
- **Events:** posts now publish `post.liked` (a new like, not on your own post) and
  `comment.added` (not on your own post) through the posts outbox, in the same batch as the like or
  comment. `person.followed` now carries the follower's name. Unfollows make no alert.
- **Exactly once:** the event marker and the alert are written in one batch. A dedupe key
  (`like:<post>:<person>`, `follow:<person>`, `comment:<comment>`) with a unique index keeps one
  alert per like or follow however often a button is tapped.
- **Reading:** a page of 30, newest first, with a cursor; the unread count is one indexed query; opening the
  Alerts page marks all as read. The app checks the count every 30 seconds.
- **Messages stay in Inbox** with their own unread number, so a message is not counted twice.

## Next

Live updates (Durable Objects with WebSockets) replace the 30-second check and make chat instant.
