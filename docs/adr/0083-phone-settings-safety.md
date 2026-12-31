# 0083. Phone app: Settings and safety

Date: 2026-12-31
Status: accepted

## Context

The website's Settings has a search box and four groups: your account (profile, About you,
passkeys), how you use Revo (notifications, language, look, interests, garage, saved), who can
see your content (blocked, account standing, shared links) and your data (download, delete).
Suspended people see a banner with "Ask for a review" on every screen, and Home asks once about
shared links. The phone app only had profile, Saved, Groups, Notifications, look, language and
sign out. The clone rule says the phone matches the website part by part.

## Decision

- New `lib/features/settings` (data + ui), same `/api/v1` calls as the website: standing and
  appeals (`/people/me/standing`, `/appeals`, `/appeals/mine`), shared links
  (`/people/me/public-links`), interests (`/foryou/interests`), About you
  (`/people/me/details`), blocked (`/people/me/blocked`), download (`/people/me/export`), delete
  (`/auth/delete/code`, `/auth/delete`) and devices (`/auth/devices`). No API change.
- Settings looks like the website's list: search, the same groups and rows with their value on
  the right, one part per screen, Sign out (asks first), "Signed in as".
- Every text comes from the website's i18n. Texts the server names by key (decision rules,
  outcomes, categories, report kinds) go through `lib/l10n/lookup.g.dart`, made by
  `scripts/mobile-gen.mjs`, so the app shows exactly the website's sentence, including the
  A4/A5 "a person will look at it" messages.
- Shared links stay off until the person says yes: the switch shows the server's answer (off
  for a new account), and the Home card appears only when the server says `askNow`.
- Devices is a phone-first screen (the website has none yet): list, sign out one, sign out all
  others (one DELETE each; this phone is never signed out from here).
- Download my data saves the same JSON file in the app's private documents folder (never shared
  storage; not shown in the iPhone Files app). Every `revo-data-*.json` is deleted when this phone
  signs out, when the sign-in ends elsewhere, and after "Delete my account" (it signs out).
- The suspended banner wraps the app's navigator (MaterialApp `builder`), so it shows above every
  screen, pushed ones too, like the website's AppShell. Its button opens the appeal screen.
- "Sign out all other devices" goes on past a failure and then says how many are still signed in
  (the API has no "all others" call; one DELETE each).
- Country names for About you are a fixed list made once from the website's codes with
  `Intl.DisplayNames` (`countries.g.dart`), sorted by name like the website.
- Blocking someone now also drops their comments and replies from an open post at once.

## Not done yet (missing vs web)

Passkeys (Security), the admin rows, a share sheet so the data file can leave the app, the phone's own time zone in About you (only the saved or
suggested one is sent), the Google photo offer, and a share sheet for the data file. The website
has no help, privacy or terms pages, so the phone has none either; the privacy text must say
that posts and messages are checked by OpenAI moderation when it is written.
