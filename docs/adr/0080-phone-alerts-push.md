# 0080 — Phone app: Alerts, Notifications settings and push tokens

Date: 2026-12-31. Status: accepted.

## Context

The phone app (ADR 0075) must match the website A to Z. The website has the Alerts page
(sections, folded rows, unread dot, marked read when opened, the number on the tab updated live)
and Settings → Notifications (web push with VAPID, ADR 0032). Phones need their own push
(Firebase Cloud Messaging on Android, APNs on iPhone), and there is no Firebase project yet.

## Decision

- Alerts and Notifications in `apps/mobile/lib/features/alerts`. The app draws what
  `GET /alerts/sections` sends (ADR 0055) and decides nothing. Opening the tab marks all read
  once when `hasUnread` is true; the "New" section still shows what was new. The number reloads
  on the live `alert` signal and after a drop, and shows at most 99 (the Inbox too, like the web).
- The phone sends `X-Revo-TZ`. Dart knows only the current offset, so it sends `Etc/GMT-3` style
  names, and for half- and quarter-hour offsets a real zone with that offset now
  (`Asia/Kolkata`); anything else is UTC (the server's default).
- Push is opt-in: the phone's permission dialog comes only when the person turns "On this
  phone" on. The Firebase project comes from CI secrets as `--dart-define` values at build
  time (no google-services.json in the repo). Without them push is off and the app works.
  Firebase starts only when push is used.
- API (additive): `GET/PUT/DELETE /api/v1/push/device` save this phone's token per
  `X-Revo-Device-Id`, with the sign-in it was saved with. New table `push_devices` (alerts
  migration 0005). Every place where a sign-in ends (sign-out, ended from another device, the
  same phone signing in again, a stolen refresh token, new password, account deletion) forgets
  the phones of that sign-in (`auth/ended.ts`). Erasing the account forgets its phones and its
  browser subscriptions.

## Review fixes (after #147)

- Only a phone's own sign-in may use `/push/device`: a bearer (app) session, and
  `X-Revo-Device-Id` must be the id that sign-in was made with (`requireAppDevice`). A browser
  cookie gets 403.
- Saving never moves a phone row to another account: the upsert only updates a row of the same
  account, and a row of another account answers 409 (that account signs out first, which deletes
  it). The "same token on a new phone id" clean-up only touches the same account's rows.
- Sign-ins that simply ran out leave no rows: a nightly cron job (`push sign-ins`) asks alerts for
  the sign-ins its rows use, a page at a time, asks auth which are still open, and tells alerts to
  forget the others. Neither Worker reads the other's database (ADR 0052, 0053).
- Tokens must look like FCM or APNs tokens (letters, digits, `-`, `_`, `:`; 20 to 512 long).
  `DELETE /push/device` is rate limited like `PUT`.

## Not yet

- Sending pushes to phones from the server (FCM HTTP v1 needs a service-account secret and an
  OAuth token on the alerts Worker). Tokens are saved so this can be added without app changes.
  It should send a notification text made by the server ("Omar sent you a message", never the
  message), because pushes with no content show nothing on Android in the background.
- iPhone push (needs the Apple Developer account and APNs).
- People's profiles and the followers list are not in the phone app yet: those alert rows say
  so instead of opening them.
