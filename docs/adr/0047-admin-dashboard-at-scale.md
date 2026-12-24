# 0047. Admin dashboard that stays readable at scale

Status: accepted

## Context

With many countries and big numbers, the dashboard became a long column of full-width coloured
blocks, and daily-active counts were added up into a misleading 30-day "total".

## Decision

- Ranked lists (countries, devices, apps): the top five plus an "Other (n)" row, "Show all" to open
  the full list. Each row shows its share of people active this month and a thin bar. The API now
  sends up to 250 rows (all countries) so "Other" is right.
- Readable names: "iPhone / iPad", "Android", "Website", "Phone app".
- Charts: the 30-day total and the change of the last 7 days against the 7 before (▲/▼ %), with
  first and last dates. Active people show the daily average instead of a sum.
- Useful ratios only: come back daily (active today ÷ active this month), new people in 30 days,
  posts per active person, likes and comments per post, error rate, fullest database.
- Desktop: the admin pages use a wider column (up to 1160 px) with cards in columns.

## Consequences

- No new tables or endpoints. Everything is computed from the existing overview.
