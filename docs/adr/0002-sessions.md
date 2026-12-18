# 0002: Server-side sessions, not JWTs

**Status:** accepted

## Context

Revo needs people to stay signed in on their phones, sign out for real, and survive a database leak. Revo also runs as one Worker, so there is no need to verify tokens in many separate services.

## Decision

- Sessions are an opaque random 256-bit token in an `HttpOnly`, `SameSite=Lax`, `Secure` cookie.
- The database stores only the token's SHA-256.
- A session lasts 30 days and slides forward when it is used, at most one database write a day.
- Signing out revokes the session row at once.
- Passwords use PBKDF2-SHA256 at 100,000 rounds (the Workers limit), with a per-user salt and a secret pepper.

## Consequences

- Sign-out and "revoke this session" take effect immediately. JWTs would need a deny-list for that.
- Every request costs one indexed D1 read to resolve the session. If that ever matters, cache it in KV.
- The Java edition uses RS256 JWTs, because many services verify tokens there. The two choices fit their architectures.
