# 0036 — The page security rule (CSP) is enforced

## Context

The full Content-Security-Policy ran in "report only" mode since ADR 0019 (it warned in the
browser but blocked nothing), until Google sign-in could be checked with it.

## Decision

- The policy in `apps/web/public/_headers` is **enforced**: scripts only from Revo itself, plus
  Google's (`apis.google.com`, `www.gstatic.com`) for "Continue with Google" (Firebase).
  - Connections go to Revo, the live socket, and Google's sign-in services.
  - Frames come only from Firebase's sign-in pages.
  - Pictures come from any https address (photos, GIFs).
  - No plugins, no framing of Revo by other sites, and forms post only to Revo.
- Browsers report anything the rule blocks to `POST /api/v1/csp-report`. That route changes
  nothing; it only writes a short log line (`csp blocked`: directive, blocked address, page
  without its query). It sits before the session and write checks, since browsers can't add
  Revo's client header, and it is rate limited per address.
- Checked before switching on, in a real browser:
  - 14 screens, with the Google button shown and Firebase loaded: nothing was blocked.
  - A script from another site was blocked, which shows the rule is active.

## Consequences

- An injected script (from a bug or a bad browser extension's page tampering) can't load code or
  send data to other sites.
- A new outside service (a new CDN, an analytics tool) must be added to the rule first, or it
  will be blocked; the logs show it straight away (`csp blocked`).
- `style-src` still allows inline styles (React's `style` attributes); scripts do not.
