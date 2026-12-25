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
  in anyone's followers and following lists. Also (second round, after the review of #102):
  - listings in `GET /search` (the listings tab and "All"), by the seller;
  - `GET /groups/:id/members`, for members who are not moderators;
  - `GET /market/saved`: a listing saved before the block is left out (its page is already 404)
    and comes back after unblocking.
- **Moderators still see everyone** in their group's lists (active, pending, banned), also people
  they have a block with, whoever did the blocking (the moderator or the other person). This is
  for the owner and for every moderator, also one made moderator later. A group can have only one
  moderator (the owner); if the owner blocks a troll, they must still be able to remove, ban,
  approve, reject or unban them. (Third round,
  after the review of #108; #108 had hidden them from moderators too.)
- **Messaging a seller:** a new message about a listing whose seller has a block with you is 404
  (the same as a missing listing), checked before "closed" and "your own listing". It was 403
  `person.blocked`, which told of the block. Continuing an existing conversation stays 403.
- **Saving and sharing:** saving (`PUT /market/listings/:id/save`) or sharing (`POST /chats/share`,
  to chats or groups) a listing whose seller has a block with you is 404, as its page is; so is
  the share sheet for it (`GET /chats/share/targets?kind=listing&id=…`).
- **Shared listing cards:** a card of a listing whose seller has a block with the reader shows
  `available: false`, like a listing that is gone.
- **Hidden accounts** (suspended, or waiting for deletion) are left out of followers and following
  lists too, in the SQL (`p.hidden_at IS NULL`), like every other people read. They come back if
  the account is shown again (for example the person signs in and cancels the deletion).
- **Where:** the rule is in the services (`people`, `garage`, `market`). The people repository
  leaves blocked people out inside the SQL (`NOT EXISTS` on `blocks`, both ways, using the key
  and `idx_blocks_blocked`), so a page of 30 followers or 8 mention suggestions stays full.
  Garage and market ask the people module `blockedBetween`, as market already did for messages.
  Routes only pass the caller. Market (search listings, saved) and groups members use
  `blockedSet` in the service and filter the rows, because their data is in another database
  (MARKET_DB, GROUPS_DB) and a batch or join can't reach PEOPLE_DB.
- A bad `cursor` on followers or following now starts from the first page instead of a 500.

## Consequences

- **Pages that can come back short.** "Pages stay full" is true only for follows and @mention,
  where the filter is inside the query. In `GET /search` (people and listings tabs) the search
  service first picks a page of ids, then blocked people (or their listings) are taken out, so a
  page can have fewer than 20 items. `nextCursor` still works, so the app loads the next page as
  usual; only the count is smaller. This is rare (few blocks match one search) and it doesn't tell
  anyone about a block. Group members and saved listings have no pages, so they lose nothing.

- One more small indexed query for a person's garage, car page and listings, and on each
  followers page.
- Suggestions already leave out blocked people; they keep their own check.
