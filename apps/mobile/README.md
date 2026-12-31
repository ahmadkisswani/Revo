# Revo phone app (Flutter)

Android and iOS app on the same `/api/v1` as the website. Decisions: ADR 0074 (sign-in tokens)
and ADR 0075 (Flutter, design tokens, CI).

## What is in it now

Sign in, sign up (with the unticked shared-links box), email code, Home feed (For you /
Following, like), a post with its comments (read, add), Me (my profile and posts, appearance,
language, sign out), Market (search, the same filters as the website: all, cars for sale, cars
for rent, parts; a listing with swipeable photos, the seller, save/unsave, "Message seller" and
the same conversation screen as the Inbox). Inbox: chats and Market conversations in one list
(unread, requests), a thread with day headings, photos, voice notes (play), shared listings, live
updates. Groups (yours, search, suggestions; a group's page with photo, about and rules,
members, join / ask to join / accept invite / cancel request / leave, join requests and
moderator actions, posting into the group, report). Explore (topic chips, popular photos,
trending tags, people to follow), a tag's page with "Post with #tag", Saved (posts and
listings). On every post card: save, share (copy link), and a long-press menu (share, copy
link, copy text, delete, report). Alerts (New / Today / This week / Earlier, folded rows, the
number on the tab updated live, marked read when opened) and Settings → Notifications (what to
be told about, quiet hours, the switch for this phone). English and Arabic
(right-to-left); dark (default), light, or same as the phone.

## Run it

You need the Flutter SDK (stable) and Android Studio or Xcode.

```sh
cd apps/mobile
flutter pub get
flutter run                                   # staging API (the default)
flutter run --dart-define=REVO_API=http://10.0.2.2:8787   # your local API from the Android emulator
```

Plain `http://` works only in debug builds and only to `10.0.2.2`, `localhost` and `127.0.0.1`
(`android/app/src/debug/res/xml/network_security_config.xml`). Release builds are HTTPS only.

Tests:

```sh
flutter analyze
flutter test --exclude-tags golden            # unit and widget tests
flutter test --tags golden --update-goldens   # screenshots into test/golden/goldens/
```

## Colours, sizes and texts

Never type them in Dart. They come from the website:

- `apps/web/src/styles/tokens.css` → `lib/theme/tokens.g.dart`
- `apps/web/src/i18n/en.ts` / `ar.ts` (keys listed in `l10n/keys.json`) and
  `l10n/extra.en.json` / `extra.ar.json` (phone-only texts) → `lib/l10n/app_*.arb`
- `config/site.json` (company name, contact email, addresses; ADR 0084) → `lib/site.g.dart`

After changing any of them, run from the repo root: `node scripts/mobile-gen.mjs`. CI fails if the
generated files are out of date, and `test/design_guard_test.dart` fails on a hand-typed colour,
font size or corner.

## Code layout

- `lib/api/` — the API client (tokens, one shared refresh), models, secure storage, device id
- `lib/theme/` — the Material 3 theme built from the tokens
- `lib/l10n/` — ARB files (generated) and message helpers
- `lib/features/<feature>/data` and `ui` — one folder per feature; one feature per PR

## Get the app

Every change to the app that lands on `main` puts new builds (Android APK and iPhone .ipa) on
one GitHub Release: **Revo mobile (latest)** (Releases → `mobile-latest`). Every pull request
that changes the app also gets a pre-release, **Revo mobile (PR #N)** (tag `mobile-pr-N`),
updated on each push, so you can try a change before merging it. It is deleted when the PR is
closed. The APK comes first (about 8 minutes); the iPhone .ipa follows when it is ready. Both builds talk to the staging API, so
sign in with a staging account.

### Android

1. On the phone, open the repository on GitHub (signed in) → **Releases** → **Revo mobile
   (latest)**, and tap **revo-staging.apk**.
2. Open the downloaded file. Android asks to allow installing apps from this source (Chrome or
   Files): allow it once, then tap **Install**.
3. To update, install the newer APK over the old one. If Android refuses, uninstall the old one.

The same APK is also in each run's **Artifacts** as **revo-debug-apk** (a zip). Screenshots of every screen (EN/AR, dark/light)
are in **revo-mobile-screenshots** in the same place.

This is a test build (debug key), not a Play Store build.

### iPhone (free Apple ID, from a computer)

There is no paid Apple Developer account yet, so CI makes an **unsigned** app,
`revo-unsigned.ipa`. Your computer signs it with your own Apple ID when it puts it on your
iPhone. No Apple password or certificate is ever stored in this repository.

Where the .ipa comes from:

- Every app change on `main`: **revo-unsigned.ipa** on **Revo mobile (latest)**, about 15
  minutes after the merge.
- A pull request: add the `ios` label (macOS minutes are expensive, so only when you ask); the
  .ipa is added to that PR's pre-release.
- Any time: GitHub → **Actions** → **Mobile** → **Run workflow**, branch `main`, tick **Also
  build the iPhone app**.

Install it with **Sideloadly** (easiest; Windows or Mac):

1. Install iTunes and iCloud from Apple's website (Windows, not the Microsoft Store ones), or
   nothing extra on a Mac. Then install Sideloadly from sideloadly.io.
2. Connect the iPhone with a cable and tap **Trust** on the phone.
3. Open Sideloadly, drag `revo-unsigned.ipa` in, type your Apple ID email, press **Start**, and
   enter your Apple ID password when Sideloadly asks (it goes to Apple only). Use a spare Apple
   ID if you prefer.
4. On the iPhone: **Settings → General → VPN & Device Management** → your Apple ID → **Trust**.
   On iOS 16 or newer also turn on **Settings → Privacy & Security → Developer Mode** and restart.
5. Open **revo**.

Or with **AltStore** (altstore.io): install AltServer on the computer and AltStore on the
iPhone as its guide says, then in AltStore → **My Apps** → **+** pick `revo-unsigned.ipa`.
AltStore can re-sign by itself over Wi-Fi when the computer is on.

With a free Apple ID the app **stops opening after 7 days**. Then sign it again: run Sideloadly
again with the same file (or tap **Refresh** in AltStore). Your sign-in in the app may stay. A
free Apple ID can have at most 3 such apps at a time. A paid Apple Developer account (99 USD a
year) removes the 7-day limit and later lets us use TestFlight and the App Store.

## Push notifications (off until set up, ADR 0080)

The app is ready for push on Android through Firebase Cloud Messaging, but no Firebase file is
in the repo. To switch it on, Ahmad makes a Firebase project with an Android app
`app.revo.revo` and adds four repository secrets (Settings → Secrets and variables → Actions):
`REVO_FIREBASE_API_KEY`, `REVO_FIREBASE_ANDROID_APP_ID`, `REVO_FIREBASE_SENDER_ID`,
`REVO_FIREBASE_PROJECT_ID`. The next build has push; without them the build works with push
off. The phone asks for permission only when the person turns "On this phone" on. The server
saves the phone's token (PUT /api/v1/push/device) and forgets it on sign-out, when the sign-in
is ended from another device, and when the account is erased. Sending to phones from the
server is the next step (it needs a Firebase service-account secret on the alerts Worker).

## iOS in CI

The **iPhone app (unsigned .ipa)** job runs on pushes to `main`, when you start the **Mobile**
workflow by hand with "iOS" ticked, or on a PR with the `ios` label. It builds `flutter build ios --release
--no-codesign` and packs `Runner.app` into `Payload/` as `revo-unsigned.ipa`.
