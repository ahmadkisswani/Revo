# 0009 — Photos on R2, resized copies and edge cache

Status: accepted, December 2026. Replaces the storage part of ADR 0005.

## Context

Photos were in Workers KV because R2 was not enabled. Every photo was sent at full size (up to
1600 px) even into a small card on a phone, and every first view of a photo read it from KV.

## Decision

- **New photos go to R2** (`revo-photos`, `revo-photos-staging`), key `photos/<id>`. Photos uploaded
  before this change stay in KV and are still read from there (R2 first, then KV), so nothing has
  to be copied and no link breaks.
- **Smaller copies on demand:** `/api/v1/photos/<id>?w=320|640|960|1600` returns a WebP at that
  width, made with the Cloudflare Images binding the first time and stored in R2 at
  `variants/<id>/<width>.webp`. Each photo and size is resized at most once. Other widths get the
  original, so nobody can make the server resize endlessly. If resizing fails, the original is
  returned.
- **Edge cache:** responses go into the Workers Cache API, so repeat views are answered near the
  viewer without reading R2 or KV. URLs never change for a photo, so `immutable` caching is safe.
- **The app asks for the right size** with `srcset` and `sizes` (cards, galleries, thumbnails), and
  the main photo of a listing or post page loads first (`fetchpriority="high"`).
- Deleting a photo deletes the original, its resized copies and any old KV copy.

## Consequences

- Measured locally on the market page with phone settings: 9 photos took 145 KB instead of
  3,861 KB at full size.
- Cloudflare Images bills unique transformations per month (each photo × size once). A small
  number of sizes keeps this low.
- Photos are still served through the Worker. A custom domain on the R2 bucket can serve them
  directly later, once Revo has its own domain.
