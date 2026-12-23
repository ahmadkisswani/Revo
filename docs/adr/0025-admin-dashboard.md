# 0025 — Admin dashboard

## Status

Accepted.

## Decision

- `/admin` in the app, and `GET /api/v1/admin/overview`, only for accounts listed in
  `ADMIN_IDS` (ids or emails). Everyone else gets "not found", so the area doesn't advertise
  itself. Nobody can make themselves admin from the app.
- New database `revo-analytics` (staging in Virginia, production in Europe):
  - `active_days`: one row per person per day (country from Cloudflare, device family, website
    or phone app), written on the first request of the day together with the session slide, so
    it costs one write per person per day.
  - `api_hourly`: 1 in 100 requests timed and counted ×100, plus every server error.
- The dashboard shows the last 30 days: people (total, today, week, month), sign-ups and active
  people per day, top countries, devices, website vs phone app, posts, likes, comments,
  listings and messages per day, and health for 48 hours (requests, errors, average answer
  time). Worked out at most every 5 minutes.

## Privacy

Only daily totals are shown. `active_days` keeps the account id so a person counts once a day;
it can be thinned to totals after 90 days if needed.
