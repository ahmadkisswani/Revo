# 0010 — Following people and profile pages

Status: accepted, December 2026

## Decision

- **The people module owns follows** (`follows` in the people database). Follow and unfollow are
  idempotent. The follower and following counts on both profiles are recounted in the same batch
  as the change, so they never drift, and the batch also writes a `person.followed` event to the
  people outbox (people now publishes events, like auth, garage and posts).
- **The posts module keeps its own copy** (`followings` in the posts database), updated from
  `person.followed`. The "Following" feed is one query on the posts database and never reads the
  people database. A change only applies if it is newer than what is stored, so events arriving
  out of order are safe; the "processed" marker is written in the same batch.
- **Profile pages** show the person, counts, a Follow button and three tabs: posts (posts module),
  garage (garage module) and what they have for sale (market module). Each tab asks its own module.
- **Feed tabs:** Everyone and Following; the choice is remembered on the device.

## Consequences

- After a follow, the Following feed updates within a second or two (the time the event takes).
- Counts are recounted with indexed `COUNT(*)`; fine at this size, and easy to switch to
  increments if a profile ever has very many followers.
