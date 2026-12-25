# 0073 — Shared links open for people who are not signed in

Status: accepted (December 2026)

## Context

A shared post, listing or profile sent people without an account to the welcome page, and the
link was forgotten after sign-up (product audit, top-10 item 1, PR P1). WhatsApp and X showed no
preview. Sharing is the main way a social app grows, so these links must open.

Revo follows Jordan's Personal Data Protection Law (No. 24 of 2023) and GDPR ideas. Showing
existing content to people outside Revo is a new purpose, so it needs clear, recorded consent.

## Decision

**Consent, stored on the server (PEOPLE_DB `public_links`, a new table).**

- One row per person: `allowed` (0/1), `decided_at`, `version` (of the text they saw,
  `PUBLIC_LINKS_VERSION` in contracts). No row = never asked = **off**.
- Accounts from before this change are off until they say yes on a one-time card on Home
  ("Let people without Revo open your shared links?" Yes / Not now). Either answer is saved, so
  the card shows once.
- New accounts see an **unticked** box with plain words on the sign-up form; only ticking it is a
  yes (a pre-ticked box is not consent under GDPR or the PDPL). The answer travels in
  `user.registered` (`publicLinks`) and is saved in the same transaction as the profile. Google
  sign-up has no form, so those accounts get the one-time card.
- Consent lasts until the person turns it off; the texts say so ("until you turn it off in
  Settings"). Whenever the consent text changes, `PUBLIC_LINKS_VERSION` must go up, so the saved
  version always says which words a person agreed to (people on an older version can be asked
  again). Version 1 was the #125 text (pre-ticked box, staging only); version 2 is the current text with an unticked box, so a yes given under version 1 no longer counts: the page stays "not available" and the person is asked again (`askNow`).
- `askNow` is true only when the profile exists and there is no answer, so the card never shows
  in the moment between sign-up and the profile being made.
- Settings › Shared links changes it any time; off works at once (the server checks every time).
- The row is erased with the account and is in "Download my data".

**What a visitor sees.** `GET /api/v1/public/posts/:id`, `/public/listings/:id`,
`/public/people/:idOrUsername` (new module `modules/public/`: routes → service → repository; the
repository has no SQL and only calls other modules' `public.ts`; a layers test checks this).

- Posts: author name, username, picture, text, photos, car title, like and comment counts. No
  comments (commenters did not agree), no "liked by me", no shared card (it may be someone
  else's).
- Listings: active ones only, never the phone number.
- Profiles: name, username, picture, cars and the newest 12 posts outside groups. No bio, no
  followers or following, no groups, no chats, no email, no city.
- Never shown: an owner who has not said yes; an account waiting for deletion (hidden), suspended
  or banned (moderation `suspendedUntil`), or deleted; removed posts; private-group posts
  (public-group posts are shown, as any member could already see them).
- A signed-in caller of these endpoints keeps their block rules. In the web app, signed-in people
  get the normal pages, as before.
- Every "no" is the same 404 "Not available", so usernames and ids can't be probed.
- Rate limits (`modules/public/limit.ts`): people on `PUBLIC_LIMITER` (300 a minute per
  address); the page and its API call share one key. Link-preview bots (WhatsApp,
  facebookexternalhit, Twitterbot, TelegramBot, Slackbot, Discordbot, LinkedInBot) are on
  `PREVIEW_LIMITER` (600 a minute) with a key per bot and address, since a link shared in a big
  group brings many preview requests at once.
- The profile, suspension and block checks run at the same time. If moderation can't answer, the
  owner counts as suspended: "not available", never a 500.
- Answers keep the owner's account id: the app's member pages use ids (`/people/:id`), and a
  visitor who signs in comes back to that same address. `X-Robots-Tag: noindex, nofollow`.
  `Cache-Control: private, max-age=30` when found, `no-store` otherwise, `Vary: Cookie`.

**Web.** In `App.tsx` `Gate`, a signed-out visitor on `/posts/:id`, `/market/:id`,
`/listings/:id` or `/people/:id` sees a read-only `Public*` page in `PublicLayout` with
"Join Revo" and "Sign in" (`?next=` the same page). The next page is kept in this tab and used
once after sign-in or sign-up (after the email code). Only addresses matching `PUBLIC_PATH`
(contracts) are accepted, so there is no open redirect. Other pages still go to the welcome page.
`/listings/:id` is another address for `/market/:id`. Styles are in `styles/public.css`, tokens
only.

**Link previews.** The Worker now runs first for `/posts/*`, `/market/*`, `/listings/*`,
`/people/*` (`run_worker_first`). For a shared address without a session cookie it fetches the
app's `index.html` and rewrites the head with `HTMLRewriter`: the old description, robots, og: and
twitter: tags go; `robots noindex`, `og:title`, a short `og:description` (180 characters, cut at
a word), `og:image` (the first photo at 960 px, else the car photo, else the app icon), `og:url`
and `twitter:card` come in. All text is escaped. The same service decides, so when a visitor may
not see it, the head says only "Revo" and the app's general line: no name, no photo, no text.
The page also sends `X-Robots-Tag: noindex` and `Vary: Cookie` (with or without a session it differs). Any other page under those paths (such as
`/market/new`) is the app as it is.

**No search engines.** We do **not** add `robots.txt Disallow` for these paths: a crawler that
may not fetch a page never sees its `noindex`, and the page could still be listed from links.
Preview readers (WhatsApp, X, Facebook) still read the head.

## Consequences

- Shared links open and bring people back to the same page after joining.
- Existing people's content stays members-only until they choose.
- Previews use WebP photos (our photo route); most apps show them, some older readers may not.
- Signed-in page loads skip the preview work (they have a session cookie).
