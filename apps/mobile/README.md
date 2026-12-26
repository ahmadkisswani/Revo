# Revo phone app (Flutter)

Android and iOS app on the same `/api/v1` as the website. Decisions: ADR 0074 (sign-in tokens)
and ADR 0075 (Flutter, design tokens, CI).

## What is in it now

Sign in, sign up (with the unticked shared-links box), email code, Home feed (For you /
Following, like), a post with its comments (read, add), Me (my profile and posts, appearance,
language, sign out). Market, Alerts and Inbox tabs are placeholders. English and Arabic
(right-to-left); dark (default), light, or same as the phone.

## Run it

You need the Flutter SDK (stable) and Android Studio or Xcode.

```sh
cd apps/mobile
flutter pub get
flutter run                                   # staging API (the default)
flutter run --dart-define=REVO_API=http://10.0.2.2:8787   # your local API from the Android emulator
```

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

After changing any of them, run from the repo root: `node scripts/mobile-gen.mjs`. CI fails if the
generated files are out of date, and `test/design_guard_test.dart` fails on a hand-typed colour,
font size or corner.

## Code layout

- `lib/api/` — the API client (tokens, one shared refresh), models, secure storage, device id
- `lib/theme/` — the Material 3 theme built from the tokens
- `lib/l10n/` — ARB files (generated) and message helpers
- `lib/features/<feature>/data` and `ui` — one folder per feature; one feature per PR

## Install the test APK on an Android phone

1. Open the pull request on GitHub → **Checks** → **Mobile** → the run's **Summary** page.
2. Under **Artifacts**, download **revo-debug-apk** (a zip). Unzip it: you get `app-debug.apk`.
3. Send the file to your phone (Google Drive, email to yourself, or a USB cable).
4. On the phone, open the file. Android asks to allow installing apps from this source (Chrome,
   Files or Drive): allow it once, then tap **Install**.
5. Open **revo**. It talks to the staging API, so sign in with a staging account.

The debug APK is for testing only (not signed for the Play Store). To update, install the newer
APK over the old one; if Android refuses, uninstall the old one first.

Screenshots of every screen (EN/AR, dark/light) are in the **revo-mobile-screenshots** artifact
of the same run.

## iOS

No Apple Developer account yet, so CI only checks a simulator build, without signing. It runs
when you start the **Mobile** workflow by hand with "iOS" ticked, or on a PR with the `ios` label.
