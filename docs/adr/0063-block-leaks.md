# 0063. A block hides the person everywhere

Status: accepted (finishes 0018)

## Context

ADR 0018 hid posts and comments both ways after a block, and the blocker's profile by id. But
some reads about a person did not check blocks: the profile by username, the @mention search,
people in search results, followers and following lists, a person's garage and car pages, and a
person's market listings. A blocked person could still find the blocker, see their cars,
listings and who follows them. That is a safety problem (harassment).

## Decision

- **Both ways.** When either person blocked the other, each one stops seeing the other in all
  these places.
- **Looks like they don't exist.** We answer exactly what we answer for an id nobody has, so a
  block can't be found out by comparing answers:
  - `GET /people/:username`: same rules as `GET /people/id/:id`. The person who was blocked gets 404. The blocker still gets the profile with `blockedByMe: true`, so they can unblock.
  - `GET /garage/cars/:id`: 404 (a missing car is already 404).
  - `GET /garage/people/:id`, `GET /market/people/:id/listings`: an empty list.
  - `GET /people/id/:id/followers` and `/following`: an empty page.
- **Left out of lists:** `GET /people/search` (@mention), people in `GET /search`, and people
  in anyone's followers and following lists.
- **Where:** the rule is in the services (`people`, `garage`, `market`). The people repository
  leaves blocked people out inside the SQL (`NOT EXISTS` on `blocks`, both ways, using the key
  and `idx_blocks_blocked`), so a page of 30 followers or 8 mention suggestions stays full.
  Garage and market ask the people module `blockedBetween`, as market already did for messages.
  Routes only pass the caller.
- A bad `cursor` on followers or following now starts from the first page instead of a 500.

## Consequences

- One more small indexed query for a person's garage, car page and listings, and on each
  followers page.
- Suggestions already leave out blocked people; they keep their own check.
