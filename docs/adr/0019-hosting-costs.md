# 0019 — Keeping hosting cheap as Revo grows

## Status

Accepted.

## Context

At 500k monthly users (about 100k a day) the estimate is about $650–750 a month on Cloudflare.
Two parts are avoidable: full Workers Logs (about $280: every call writes a log line, and only
20 million a month are included) and photo views running the Worker (about $115: roughly 300
million photo views a month, billed as Worker requests).

## Decision

- **Logs:** production keeps 1 in 100 log lines (`head_sampling_rate: 0.01`) in all four
  Workers. Staging keeps every line, since its traffic is tiny and full logs help debugging.
  Errors are sampled too; if we need every error later, add a Tail Worker that keeps only errors.
- **Photos:** the photo bucket can get its own domain (an R2 custom domain). The API's
  `PHOTO_CDN_URL` setting tells the app about it through `GET /api/v1/auth/config`. The app then
  loads resized copies straight from `<domain>/variants/<id>/<width>.webp`, so photo views don't
  run the Worker, and R2 has no data-transfer fees.
  - A copy that isn't there yet (first view of that size, or an old photo) fails to load; the app
    then loads it through the Worker once, which makes the copy. After that it comes from the
    domain.
  - Resized copies are cached for one day, so a deleted photo stops showing within a day.
  - Unset (today), nothing changes: photos load through `/api/v1/photos` as before.

## How to turn photos on (staging, then production)

1. Cloudflare dashboard → R2 → `revo-photos-staging` → Settings → Custom domains → add
   `revo-photos-staging.ahmadkisswani.site`.
2. In `apps/api/wrangler.jsonc`, `env.staging.vars`: set
   `"PHOTO_CDN_URL": "https://revo-photos-staging.ahmadkisswani.site"`, merge, and let it deploy.
3. Production: the same with `revo-photos` and its own subdomain, when production goes live.

## Consequences

- Originals (`photos/<id>`) are readable on the photo domain too. They are already public through
  the API; ids are random.
- Estimated cost at 500k monthly users drops to about $250–350 a month.
