# 0032 — Phone notifications

## Context

Alerts and messages only reached people while Revo was open. People expect their phone to
tell them about a new message, comment or follower.

## Decision

- **Web push** (the standard Push API with VAPID, RFC 8292) for the installed app on Android
  and iPhone (iPhone: once Revo is on the Home Screen). Native apps can later use the same
  `notify` call through Firebase Cloud Messaging.
- **Pushes carry no content.** The phone wakes up, calls `GET /api/v1/push/latest` with its
  own session and shows what that returns. So no names or text pass through Apple's, Google's
  or Mozilla's servers, and we need no payload encryption. Message text is never in a
  notification, only the sender's name.
- **Storage**: `push_subscriptions`, `push_settings` and `push_latest` in the alerts database;
  sending lives in the alerts Worker.
- **What notifies**: likes, comments, replies, mentions, follows (only for alerts that are really
  new), messages and message requests, group invites and join requests, and an answered appeal.
- **Settings → Notifications**: on/off for this phone, a switch per kind, and quiet hours at
  night in the phone's own time zone. An answered appeal always notifies.
- **Spacing**: one push per kind per window (likes and follows 5 min, comments 1 min,
  messages 15 s), so 50 likes become one notification. The newest one replaces the older one.
- **Safety**: device addresses must be https on a known push service (no other host or port),
  so a stored address can never make the Worker call somewhere else. At most 10 devices per
  person. Addresses the push service says are gone (404/410) are deleted.
- **The key**: a P-256 key kept only as the `VAPID_PRIVATE_JWK` secret on the alerts Worker,
  made inside Cloudflare for staging and by the promote workflow (first time only) for
  production. The public key is derived from it and served at `GET /api/v1/push/key`. Without
  the secret nothing is sent, and the app says notifications aren't ready.

## Consequences

- A person who blocks someone gets no alerts from them, because blocked actions make no alert.
- Pushes go out from the alerts Worker in the background (`waitUntil`); a slow push service
  never slows a request.
- Rotating the key would only mean phones subscribe again.
