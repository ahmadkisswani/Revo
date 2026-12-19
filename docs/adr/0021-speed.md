# 0021 — Speed: run next to the databases, show changes at once

## Status

Accepted.

## What we measured (staging logs, 19 Dec 2026)

- Every API call took at least ~285 ms, even tiny ones. A like took 0.7–1.2 s, and adding a
  comment took 1.7 s, then another 0.9 s to load the comments again.
- All eight staging databases are in **Virginia (ENAM)**. A query takes 0.4 ms in the database,
  but each trip from a Worker near Jordan to Virginia takes ~140 ms, and a request makes 2–5
  trips one after another.
- Avatars made two trips: a database lookup and redirect (~290 ms), then the photo (~145 ms).

## Decision

- **Workers run next to the databases** (`placement.region: "aws:us-east-1"`, staging and
  production, all four Workers). A request makes one long trip; its 2–5 queries are then about
  1 ms each. Smart Placement isn't used: it needs steady traffic from many places to decide.
- **Avatars:** the "which photo" lookup is kept 5 minutes at the edge, and the redirect goes
  straight to the photo domain when the small copy is there.
- **The app shows changes without waiting:** comment likes show at once (like post likes
  already did); a new comment goes into the list from the server's answer instead of loading
  all comments again; quick like/unlike taps keep only the newest answer.
- **Live:** an alert signal now carries its post, so the author's open post shows new likes and
  comments at once.
- **Feeds load in small groups while scrolling:** 6 posts first, then 10 at a time. The next
  group starts loading about two screens before the end.

## Next (needs a decision)

Production databases are empty, so before launch they can be made again in **Europe (EEUR)**,
close to Jordan, with the Workers placed there too. Then the long trip is ~40 ms instead of
~140 ms.
