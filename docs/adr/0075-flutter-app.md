# 0075 — The phone app is Flutter, in the same repo, on the same API

Date: 2026-12-26 · Status: accepted

## Context

Revo is mobile-first: the website already works like a phone app. Ahmad wants real Android and
iOS apps without a second set of business rules, a second design or a second team. There is no
Apple Developer account yet. ADR 0074 gave phone apps sign-in tokens on the same `/api/v1`.

## Decision

- **Flutter (stable, Dart 3, null-safe)** for Android and iOS from one code base, in
  `apps/mobile` of this repo. Chosen over React Native (we would share some web code, but not the
  screens, and it needs more native glue for each platform) and over two native apps (two code
  bases, two languages). Flutter draws its own widgets, so Arabic right-to-left, our dark and
  light themes and the screenshots look the same on every phone.
- **The server keeps every rule.** The app only shows what `/api/v1` returns and calls it:
  ranking, likes, counts, permissions, moderation and error codes all come from the API. The app
  translates error codes, it never makes its own decisions.
- **One source of design and words.** `scripts/mobile-gen.mjs` makes
  `lib/theme/tokens.g.dart` from `apps/web/src/styles/tokens.css` (colours for dark and light,
  text sizes, line heights incl. Arabic, spacing, corners, tap size) and the ARB files from
  `apps/web/src/i18n/en.ts` and `ar.ts` (only the keys in `apps/mobile/l10n/keys.json`, plus a few
  phone-only texts in `l10n/extra.*.json`). CI fails if they are out of date (the main CI job
  checks it on every PR, so a web change to a shared text or token updates the app in the same
  PR). A test (`test/design_guard_test.dart`) fails on any hand-typed colour, font size or corner
  in `lib/`, like `tokens.test.ts` on the web.
- **Look:** the web's phone screens are the reference, adapted to native: Material 3 widgets
  themed only with our tokens, the iOS back swipe (the default page transition on iOS), a light
  haptic on like, safe areas, pull-to-refresh, 48 px tap targets (`--tap`). Dark is the default;
  light and "same as my phone" are in Me.
- **Structure, to keep PRs small and apart:** `lib/api` (client, models, storage), `lib/theme`,
  `lib/l10n`, `lib/shared`, and one folder per feature, `lib/features/<feature>/{data,ui}`. One
  feature per future PR (market, alerts, inbox, posting, ...).
- **API client** (dio): `X-Revo-Client: web` and `X-Revo-Device-Id` on every request; sign-in with
  `X-Revo-Session: token` and the URI-encoded device name; `Authorization: Bearer` after that;
  tokens only in the Keychain / Keystore (flutter_secure_storage). **One refresh at a time**,
  shared by every request (ADR 0074); a 401 refreshes and retries once; a refused refresh (401)
  signs out; 429 and offline keep the sign-in. Unit tests cover each case.
- **CI** (`.github/workflows/mobile.yml`) runs only when the app changes: analyze, tests, golden
  screenshots of each screen in EN/AR and dark/light (uploaded as an artifact to compare with the
  web), then a debug APK (artifact). Flutter, pub and Gradle are cached. The iOS simulator build
  (no signing) runs only by hand or with the `ios` PR label, because macOS minutes cost 10x.
- **No signing keys, store accounts or secrets in the repo**, ever. Release signing comes later
  from GitHub secrets.

## Monitoring (plan, not in this PR)

- **Crash reports:** Firebase Crashlytics, only after the person says yes (opt-in, asked once,
  saved like the shared-links consent of ADR 0073, Jordan PDPL). No personal data: no names,
  emails, post text or tokens; only the app version, phone model, OS and the stack trace. A
  request id from the API's problem details may be attached so a crash can be matched to server
  logs.
- **Product numbers:** our own `/api/v1` analytics (the same events the website sends), not a
  third-party SDK, so the data stays with us and follows the same retention rules.
- Both come in their own PR, with a privacy text in English and Arabic.

## Consequences

- A text or token change on the web reaches the app by running one script; nobody copies colours
  or words by hand.
- The app needs a Flutter SDK to build; CI has it, so a developer without one can still review
  the screenshots and install the APK from the CI artifact.
- Until there is an Apple Developer account, iOS is only checked as a simulator build.

## Update (26 Dec): Market, builds people can install

- **Android release:** every push to `main` that touches the app builds the debug APK and puts
  it on one GitHub Release, "Revo mobile (latest)" (tag `mobile-latest`), as `revo-staging.apk`,
  replacing the old file. Only that job has `contents: write`; it uses the built-in token and no
  other secret. PRs keep the `revo-debug-apk` artifact.
- **PR pre-releases:** each PR that changes the app gets a pre-release "Revo mobile (PR #N)"
  (tag `mobile-pr-N`), deleted and made again on each push with the newest APK (and the .ipa
  when the PR has the `ios` label).
- **iPhone without a paid account:** a job (main pushes, by hand, or the `ios` label) builds
  `flutter build ios --release --no-codesign` and zips `Runner.app` into `Payload/` as
  `revo-unsigned.ipa` (artifact, and on the release). Ahmad signs it on his own
  computer with a free Apple ID (Sideloadly or AltStore; 7 days, then re-sign). No Apple
  credentials in CI or the repo. A paid account later replaces this with TestFlight.
- **Review follow-ups:** debug-only plain http to 10.0.2.2/localhost (network security config in
  `src/debug`); `subosito/flutter-action` pinned to a commit SHA; `package:flutter/material.dart`
  (deprecated in Flutter 3.47) replaced by `material_ui` and `cupertino_ui`.
- **Market** (`lib/features/market`): feed with the web's chips and search, listing page
  (swipe gallery, seller, save, closed state, "Message seller" → a simple thread). A 404 from the
  server (gone or blocked) shows "not here any more". Saved state comes from `/market/saved`, like
  the website. All rules stay in the API.
- **Release rules (#138):** `mobile-latest` is a full release marked Latest, and its tag follows
  main. The APK is published without waiting for the iPhone build. A release never moves back to
  an older commit, and an .ipa goes only onto the release of its own commit. A closed PR's
  `mobile-pr-N` release and tag are deleted. The iPhone job runs on Intel macOS (the arm64 pool
  often had no runner). All actions are pinned to commit SHAs.
- **Inbox and chats** (`lib/features/chats`): the Inbox tab draws `GET /inbox` as the server sends
  it (chats and Market conversations merged, unread counted, requests apart); the number on the
  tab is the server's `unreadCount`. One thread screen for chats and Market conversations (Market
  "Message seller" opens it too): day headings, bubbles at the end side for mine (RTL-correct),
  people's words isolated like `<bdi>` (U+2068/U+2069), photos (`image_picker`, made JPEG and at
  most 1600 px on the phone; at most 4, 5 MB each, the server checks again), voice notes play only
  (`just_audio`, downloaded with the sign-in first), shared listings and the conversation's listing
  as a card, Seen, message requests (Accept / Decline). A block (`person.blocked`) shows "not
  available" instead of the reply box; any other server error is shown in words. No API change.
- **Live updates** (`lib/api/live.dart`): one WebSocket to `/api/v1/live` with the access token
  (Bearer, no Origin) while signed in. Drops reconnect after 2, 4, 8 … 30 s, and at once when the
  app comes back to the front; after a reconnect the shown screens reload. Close code 4401 asks
  the single shared refresh for new tokens and reconnects at once; a refused refresh ends the
  sign-in (the client signs out), an offline one waits like a drop. Tests cover all of these.
- **App name:** `CFBundleName` is now `Revo` too, and the .ipa holds `Revo.app` (install tools
  showed the folder name "Runner"). Android's label was already Revo.
