# 0074 — Sign-in tokens for the phone apps

## Status

Accepted. Replaces the token part of ADR 0026 (the long-lived bearer session token).

## Context

The Flutter app (Android and iOS) uses the same `/api/v1` as the website. The website signs in
with an HttpOnly session cookie and CSRF checks (`X-Revo-Client` and `Origin`). A phone app has no
cookie jar we want to depend on, and a token that lives 30–90 days in a phone is a big prize if it
leaks (logs, backups, a debug proxy).

## Decision

- **Same sign-in endpoints, one switch.** Password sign-in, sign-up, Google, passkey and password
  reset keep their URLs. With `X-Revo-Session: token` (the switch from ADR 0026) plus
  `X-Revo-Device-Id` (a random id the app makes once and keeps) and `X-Revo-Device-Name`
  (URI-encoded, e.g. "Ahmad's iPhone"), the answer is the usual body plus
  `tokens: { accessToken, accessExpiresAt, refreshToken, refreshExpiresAt }` and no cookie.
  We chose this over separate `/auth/token/*` sign-in routes so the rules (password timing,
  rate limits, moderation of names, Google checks) exist once and can't drift apart.
- **Access token:** 256-bit random, 15 minutes, sent as `Authorization: Bearer`. Opaque, not
  signed: we look it up anyway (one indexed read, like the cookie), it needs no new secret, and
  signing out stops it at once.
- **Refresh token:** 256-bit random, 60 days, sliding (each refresh gives 60 new days), used once,
  and never past **365 days after the sign-in**: then the app signs in again, however often it
  refreshed. `POST /api/v1/auth/token/refresh` `{ refreshToken }` with the same `X-Revo-Device-Id`
  gives a new pair. Marking the old token used and saving the new pair is **one D1 batch** (the
  inserts only run if that batch just marked the token), so a failed refresh changes nothing and
  the app can try again; it never counts as reuse.
- **Reuse:** an old refresh token sent again **from the same device within 30 seconds** of its swap
  (two requests that both saw a 401, or a lost answer) gets another fresh pair of the same sign-in,
  not an error, so the app needs no special case. We can't return "the same pair" because only
  hashes are stored. **Only one such resend per token** (`session_tokens.grace_at`, claimed in the
  same batch as the new pair, AUTH_DB migration 0010): a second resend, a resend after 30 seconds,
  or one from another device id means a copy exists, and the whole session (all its tokens) ends.
  After a grace, the session has two valid chains (the pair from the swap and the grace pair) until
  one of them is used again wrongly; a thief who copied the token and the device id gets at most
  that one extra chain, only within 30 seconds, and only until either chain reuses an old token.
  The app should still run one refresh at a time.
- Each claim (swap or grace) writes a random `claim_id`; the new pair is inserted only where that
  exact claim id is found, so two requests in the same millisecond can't both save a pair.
- **Rate limit:** refresh is limited per refresh token (its hash) and, more loosely, per IP (60 a
  minute in production), so many phones on mobile data behind one IP are fine and random tokens
  can't hammer the database. A 429 is "wait and retry", never "signed out"; only a 401 means sign
  in again.
- **Storage:** a phone sign-in is a normal row in `sessions` (with `device_id`, `device_name`);
  its tokens are in the new `session_tokens` table as SHA-256 hashes only (AUTH_DB migration 0009,
  additive). So everything that already ends sessions ends phone tokens too: sign-out, password
  reset, account deletion, the nightly clean-up. Signing in again on the same phone ends the
  phone's older session and closes its live connection.
- **Suspension** works as for the website: the account can read but not write (`suspended`
  problem). Tokens are not ended, so the person can still see why and appeal.
- **CSRF:** a bearer request with no cookie skips the CSRF check (another site can't add the
  header). A request with a cookie is always checked, even if it also has a bearer header. A
  bearer header is only ever looked up as an access token, never as the website's cookie token.
  Sign-in and refresh carry no bearer token, so the app sends `X-Revo-Client: web` there. If the
  app's HTTP client keeps cookies (for example the passkey challenge cookie), a bearer request with
  a cookie is checked too, so the simplest rule for the app: **always send `X-Revo-Client: web`.**
- **Devices:** `GET /api/v1/auth/devices` lists where I am signed in (phones by name, browsers as
  "Chrome on Mac"), `DELETE /api/v1/auth/devices/:id` signs one out. `POST /auth/sign-out` with a
  bearer token ends this phone.
- **Live connection:** a socket remembers its session and, for a phone, when its access token runs
  out. Signing out, signing a device out or ending a stolen sign-in closes that session's sockets;
  a password reset or account deletion closes all of them; a phone's socket closes when its access
  token runs out (Durable Object alarm). Close code 4401: refresh, then open a new socket.

## Consequences

- The app keeps both tokens in the Keychain / Keystore, refreshes on a 401 (or a bit before
  `accessExpiresAt`), and goes to sign-in when refresh answers 401.
- A stolen access token works at most 15 minutes; a stolen refresh token is caught the next time
  either side uses it.
