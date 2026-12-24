# 0065 — A lighter first load, readable orange buttons, a tighter page rule

Date: 2026-12-24 · Status: accepted

## Context

The web app's main file was 512 kB (157 kB gzip), over Vite's 500 kB warning. Both languages
(English and Arabic) were in it, and so were the sign-up, saved and tag pages, which most visits
never open. White text on the signal orange (`#ff5b1f`) is 3.1:1, below WCAG AA (4.5:1) for normal
text. The page rule (CSP) allowed WebSockets to any host (`connect-src wss:`).

## Decision

- **Arabic is its own file.** English stays in the main file (it is also the fallback). Arabic is
  downloaded only when it is the chosen language; the download starts as soon as the app's code
  runs, at the same time as the sign-in settings the app already waits for. Until it arrives the
  app shows nothing (no flash of English). Switching language keeps the old words until the new
  ones are there. If Arabic can't be downloaded (offline on a first visit), the app uses English.
- **Sign-up, Saved and Tag pages load when opened**, like the other pages.
- **Libraries in their own file** (`vendor`: React, React Router, TanStack Query, zod). It changes
  only when a library is updated, so after most deploys phones download only Revo's own code.
  Libraries used by a few screens (Firebase, passkeys, QR) stay with those screens.
- **Dark text on orange** (`--on-signal: #0e0f11`, 6.2:1) instead of white. The orange stays the
  same. One `.button--signal` rule (theme.css), not two.
- **`connect-src` has no `wss:`**: `'self'` already covers `wss://` on Revo's own host, which is the
  only WebSocket the app opens (live updates).
- `RetryImage` needs `alt` (TypeScript makes it required; `""` for decoration).
- The breakpoint scale is written down in tokens.css (CSS can't use variables in `@media`).

## Results

|                              | before                | after                                          |
| ---------------------------- | --------------------- | ---------------------------------------------- |
| main file                    | 512 kB (157 kB gzip)  | 50 kB (15 kB gzip)                             |
| libraries file               | in the main file      | 322 kB (100 kB gzip)                           |
| JavaScript at start, English | 512 kB (151 KiB gzip) | 462 kB (143 KiB gzip)                          |
| Arabic words                 | in the main file      | own file 53 kB (15 kB gzip), Arabic users only |

## Consequences

- The first screen loads about 17 small files in parallel instead of one big one (HTTP/2 makes
  this cheap; the service worker keeps them on the phone).
- Arabic users download about the same as before on the first visit (English is still in the main
  file), and less after a deploy (the libraries file is kept).
- Very old Safari (before 15.4) does not treat `'self'` as covering `wss://`; live updates would not
  connect there. The app still works without live updates.
- Some orange areas in files outside this change still use light text (`.me-profile__badge`,
  `.q-badge--done`, `.share__tick`, `.tabbar__badge` in posts/market.css, `.landing__final` in
  welcome.css); they should use `var(--on-signal)` next time those files change.
