# 0069 — Client cache: saved data on the phone, kept fresh

## Status

Accepted. Part 1 (data cache and freshness) and part 2 (photos, service worker, offline) ship as two PRs.

## Context

Every app open started from nothing: the app waited for the session, the auth config (up to
800 ms), then the feed. On a phone network that is 2 seconds of empty screen. Modern apps open on
what they showed last time and refresh it in the background. The hard part is not saving data, it
is knowing when it is wrong: a deleted post, a new avatar, a person you just blocked, a different
account on the same phone. Photos had their own problem (analysis P1-6): a removed photo stayed
reachable from the edge cache and browsers for a year.

## Decision

### 1. Saved data (stale-while-revalidate)

- TanStack Query's own `dehydrate`/`hydrate` and a 60-line IndexedDB store
  (`apps/web/src/api/persist.ts`, `idb.ts`). **No new dependency**: `@tanstack/query-persist-client`
  and `idb-keyval` would add about 4 kB for what is 150 lines here, and our rules (owner check,
  size cap, session watch) would still be ours. Small enough to sit in the entry file (lazy
  loading it would cost a round trip on the critical path, more than its size).
- **What is saved** (in order of importance, used to fit the 1.5 MB cap): session, auth config,
  my profile, the feed (first page only), inbox, alerts, my garage, saved posts and listings,
  notes. **Never saved:** admin, chat and market messages, passkeys, birth year, search, push.
  Keys named password/token/secret/code are stripped before writing, whatever the server sends.
- **Restore before the first screen**, waiting at most 400 ms. Restored data is marked stale, so
  every screen asks the server again as it opens; the person sees the old data for a moment, then
  the new. The photo domain comes from the saved auth config, so the 800 ms wait is gone.
- **Writes** a second after data changes, at once for a session change (sign-in, email
  confirmed) and when the app goes to the background.
- **Dropped:** after 7 days (each entry and the whole copy); when the data shapes change — the
  buster is a hash of `packages/contracts` plus a manual format number, **not** the build id, so a
  normal deploy keeps everyone's saved feed; on sign-out and account deletion; when the session
  ends (401) or another account signs in (the owner id is stored with the copy); and in every
  other open tab (BroadcastChannel).

### 2. Freshness

Who must hear about a change decides how they hear it:

- **Your own devices and windows (bounded): pushed.** A middleware (`middleware/live-sync.ts`)
  sends `{type: "sync", areas}` over the existing live hub after every successful write, the areas
  taken from the API path. The window that made the change sends `X-Revo-Tab` and is skipped (the
  hub keeps each socket's tab id). Blocking also sends `{type: "blocked", accountId}` so your other
  devices remove that person's posts, pages, photos and avatar at once. The blocked person is
  never told (that would reveal the block).
- **Everyone else who may have cached something (unbounded): pulled, cheaply.** We do not fan out
  "post deleted" or "avatar changed" to followers: one edit by a person with 50,000 followers
  would wake 50,000 Durable Objects (cost, ADR 0019) for people who are mostly not online. Instead:
  restored data is always revalidated; screens refresh on focus (now on) and on reconnect; a missed
  live signal is covered by refreshing alerts, inbox and chats when the socket comes back; and any
  post that answers 404 leaves every cached list and its saved photos.
- **Cheap revalidation:** `middleware/conditional-get.ts` gives JSON answers an ETag (SHA-256 of
  the bytes) with `Cache-Control: private, no-cache` and `Vary: Cookie, Authorization`; a matching
  `If-None-Match` gets an empty 304. The browser does this by itself, phone apps can too. Never for
  auth, admin, push, chats, reports, appeals, birth year or market messages (`no-store` as before).
  Sign-out and account deletion send `Clear-Site-Data: "cache"` so the browser forgets these answers.
- All mapping from signal to cache is in one file (`apps/web/src/api/live-cache.ts`), no rules.

A global "changes since" feed (tombstones for every client) was considered and left for later: it
is the right tool once offline use is long (native apps), but today restored data is revalidated
within a second of opening.

### 3. Photos (part 2)

Photo URLs are per-upload ids, so a live photo never changes; the risk is only removal.

- **Origin:** a removed photo answers 404 (it already did once R2 was empty). The bug was the
  Worker's edge cache answering first. Every removal goes through `PhotoStore.delete` (post
  deleted, moderator takedown, listing photo removed, avatar changed, car removed, account purge),
  so that one place now also deletes the edge cache entries for the photo and each width.
- **Cache times:** browsers keep a photo 1 day (`max-age=86400`, was a year), the edge 1 hour
  (`s-maxage=3600`). The Cache API delete only reaches the data centre that ran it, so the short
  edge time bounds the others. Copies on the photo domain (ADR 0019) get `s-maxage=3600` too. A
  global purge needs a Cloudflare zone and an API token (Ahmad decides; then purge-by-URL replaces
  the short edge time). Signed or versioned URLs were rejected: they break the shared edge cache
  and add a key to rotate, for content that is public anyway.
- **Avatars:** the URL in posts is the photo URL, so it is already versioned (a new picture is a
  new id). The `/avatars/:id` alias keeps its 5-minute redirect and gets `?v=` bumps on your own
  change, a sync signal from your other device, or a block.
- **Service worker** (`public/sw.js`, version 2): photo cache with an entry cap and a byte cap
  (LRU), entries older than 7 days are fetched again, a 404/410 deletes the saved copy, and the
  app tells it to forget the photos of deleted posts, of blocked people, and all photos on sign-out.
  Old caches from version 1 (kept for a year) are deleted on upgrade.
- **Private group photos (analysis P2-10):** accepted as is. They are public to whoever has the
  random URL, like every photo; a checked route would stop the edge cache for them. Revisit if
  groups hold sensitive photos.

### 4. Offline

The saved app (service worker) opens offline and shows the saved data with an "offline" banner
instead of the full "No internet connection" screen; the full screen stays only when nothing is
saved.

## Consequences

- Reload to first post: measured in the PR (Playwright, same machine, before and after).
- API answers to logged-in GETs can sit in the browser's HTTP cache (private). Cleared on sign-out.
- A post someone else deleted can show for up to a second after opening, until the refresh.
  Offline, saved data can be up to 7 days old.
