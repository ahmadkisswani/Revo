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
- **Refresh token:** 256-bit random, 60 days, sliding (each refresh gives 60 new days), used once.
  `POST /api/v1/auth/token/refresh` `{ refreshToken }` with the same `X-Revo-Device-Id` gives a
  new pair. An old refresh token used again, or one sent with another device id, means a copy
  exists: the whole session (all its tokens) ends, and the app must sign in again.
  The app must send one refresh at a time (two at once with the same token count as reuse).
- **Storage:** a phone sign-in is a normal row in `sessions` (with `device_id`, `device_name`);
  its tokens are in the new `session_tokens` table as SHA-256 hashes only (AUTH_DB migration 0009,
  additive). So everything that already ends sessions ends phone tokens too: sign-out, password
  reset, account deletion, the nightly clean-up. Signing in again on the same phone ends the
  phone's older session.
- **Suspension** works as for the website: the account can read but not write (`suspended`
  problem). Tokens are not ended, so the person can still see why and appeal.
- **CSRF:** a bearer request with no cookie skips the CSRF check (another site can't add the
  header). A request with a cookie is always checked, even if it also has a bearer header. A
  bearer header is only ever looked up as an access token, never as the website's cookie token.
  Sign-in and refresh carry no token yet, so the app sends `X-Revo-Client: web` there.
- **Devices:** `GET /api/v1/auth/devices` lists where I am signed in (phones by name, browsers as
  "Chrome on Mac"), `DELETE /api/v1/auth/devices/:id` signs one out. `POST /auth/sign-out` with a
  bearer token ends this phone.
- Rate limits are the same as for the website; refresh has its own (`token-refresh`).

## Consequences

- The app keeps both tokens in the Keychain / Keystore, refreshes on a 401 (or a bit before
  `accessExpiresAt`), and goes to sign-in when refresh answers 401.
- A stolen access token works at most 15 minutes; a stolen refresh token is caught the next time
  either side uses it.
- No absolute end for a phone session that is used at least every 60 days. If Ahmad wants one
  (like the website's 90 days), it is one check in `refreshAppTokens`.
