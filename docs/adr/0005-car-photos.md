# 0005: Car photos, resized on the phone, stored behind one interface

**Status:** accepted

## Context

Car photos are the heart of the garage. Phone photos are large, and they often carry GPS data that would show where someone parks. R2 is the right long-term store (cheap, no download fees), but it is not enabled on the Cloudflare account yet.

## Decision

- The web app resizes each photo before upload: at most 1600 px on the long edge, WebP (JPEG as fallback). Re-encoding drops EXIF, including GPS location.
- The API trusts the file's own bytes, not the declared type. Only real JPEG, PNG or WebP files up to 5 MB are accepted.
- Photos are stored behind a small `PhotoStore` interface. Today it is backed by Workers KV; moving to R2 means one new implementation and a binding change.
- A photo gets a new random id on every upload. That lets it be served with `Cache-Control: immutable` for a year, with a locked-down `Content-Security-Policy`.
- Car ids belonging to someone else answer 404, not 403, so they cannot be probed.

## Consequences

- KV's free tier is 1,000 writes a day, which is enough for the beta. Enable R2 before the public launch.
- Photos load from our own origin with long caching; the CDN serves repeats.
