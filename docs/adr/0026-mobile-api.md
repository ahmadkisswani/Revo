# 0026 — The API for phone apps

## Status

Accepted.

## Decision

- Phone apps use the same `/api/v1` endpoints as the website.
- **Sign-in tokens:** a sign-in or sign-up with `X-Revo-Session: token` answers with the session
  in the `X-Revo-Session-Token` header (no cookie). The app keeps it in the phone's secure
  storage (Keychain / Keystore) and sends `Authorization: Bearer <token>`. Same sessions as the
  website: 30 days, sliding, revoked by sign-out.
- A request with a bearer token ignores cookies. CSRF checks are for cookies only, so they are
  skipped when a bearer token is sent and no cookie is (another website can't add that header).
- The live connection accepts bearer apps without an Origin; browsers still must come from Revo.
- **Docs:** `GET /api/v1/openapi.json` (made from the routes, never out of date) and
  `GET /api/v1/docs` (Swagger UI, pinned version with checked hashes and its own strict CSP).

## Later

- Request and answer shapes in the OpenAPI file (from the zod contracts).
- Push notifications (APNs / FCM) and a "signed-in devices" list.
