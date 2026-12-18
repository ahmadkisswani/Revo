# 0007 — Easy sign-in: passkeys and Google through Firebase

Status: accepted, December 2026

## Context

Typing an email and password on a phone is the slowest part of joining Revo, and passwords get
reused and phished. People asked for "scan with my phone to log in" and for Google.

## Decision

### Passkeys (WebAuthn)

- Built with `@simplewebauthn/server` on the Worker and `@simplewebauthn/browser` in the app
  (loaded only when someone taps a passkey button).
- **Discoverable passkeys, user verification required:** sign-in needs no email; the device
  checks Face ID, a fingerprint or the screen lock. On a computer the browser itself offers
  "use a phone" with a QR code, so a phone can sign in a laptop.
- The passkey's "website" (RP ID) is the host the app is served from, so staging and
  production passkeys never mix.
- **Challenges** are random, stored in the auth database for 5 minutes, tied to the ceremony by
  an HttpOnly, SameSite=Strict cookie, and deleted on first use (`DELETE … RETURNING`), so a
  challenge can never be replayed.
- Each passkey keeps its public key, signature counter (a counter that goes backwards is
  refused) and a friendly device name. People add, see and remove passkeys on **Me**; Home
  offers one once after sign-up.

### Google, through Firebase Authentication

- The app shows "Continue with Google" only when the server says Google is set up
  (`GET /api/v1/auth/config`). Firebase is downloaded only when someone taps it; it opens
  Google's window (or a redirect when pop-ups are blocked) and returns a Firebase ID token.
- The Worker checks that token itself with `jose`: Google's public keys, RS256, issuer
  `https://securetoken.google.com/<project>`, audience `<project>`, not expired, signed in with
  `google.com`, and a verified email. Then it starts a normal Revo session, and the app signs
  out of Firebase straight away. **Revo's own session is the only session.**
- Accounts: a table `identities` links a Google account (its `sub`) to a Revo account.
  - Known Google account → that Revo account.
  - Same email as an existing Revo account → link it. Revo does not confirm emails at
    sign-up, so someone could have registered that email first: when the email was never
    confirmed, the account's password, passkeys and sessions are removed before linking. Google
    has proved who owns the email, so the owner gets the account.
  - Otherwise a new account, through the same `createAccount` + `user.registered` outbox path
    as password sign-up.
- **No keys in the repository.** The Firebase web settings (API key, auth domain, project id,
  app id) are Worker secrets: `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`,
  `FIREBASE_PROJECT_ID`, `FIREBASE_APP_ID`. Tests use a throwaway key pair made at test start
  and made-up settings; the extra test key is only trusted when `APP_ENV` is `development`.

### Shared

Password, passkey and Google sign-in all end in one function that creates the session and sets
the cookie, so they behave the same (30-day sliding session, sign-out revokes it). All new
endpoints use the sign-in rate limit.

## Consequences

- Email and password stay as a backup for people and browsers without passkeys or Google.
- Accounts created with Google have no password; they sign in with Google or a passkey.
- Apple sign-in can be added later the same way (another provider in `identities`).
