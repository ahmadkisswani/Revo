# For you + people to follow — design (approved 19 Dec 2026)

## Why

Help people stay longer and find others with the same cars: show posts like the ones each person
enjoys, and suggest people to follow, learned from what they do.

## What people see

- Home tabs: **For you** (first, default) and **Following**. "Everyone" goes away as a tab.
- For you mix: ~70% posts like the ones you enjoy, ~20% popular new posts, ~10% something
  different. New people: popular posts and posts about the cars in their garage. Posts already
  seen drop down. When the list runs out, it continues with everyone's newest posts.
- "People to follow" cards inside For you (after the 4th post) and on Search before typing, each
  with a reason: followed by people you follow, drives the same car, posts like what you enjoy,
  or popular.
- Settings → **Your interests**: the top things Revo thinks you like (car makes and models), and
  a **Reset** button. Never shown to others.

## Signals (strongest first)

comment 4, like/double-tap 3, follow 3 (people), opening a post 1.5, on screen ≥ 2 s 1–2 (more
time, more weight). Scrolling past fast only marks the post as seen (my call: no negative
learning, so one quick scroll can't bury a whole topic).

## Approaches considered

1. **Reuse the search service's meaning vectors (chosen).** Each person gets a "taste" vector:
   a fading average of the vectors of posts and people they engaged with. For you = nearest posts
   to the taste, mixed with popular and fresh posts. No new AI cost; works at scale with Vectorize.
2. Counting rules only (same make/model, same authors). Simple, but misses posts without a car
   tag and can't find "similar style" posts.
3. A trained model (collaborative filtering). Best with millions of interactions; too early and
   needs a training pipeline.

## How (my calls)

- Search Worker stores tastes and interest tags in its own D1 and answers `learn`, `forYou`,
  `peopleLike`, `interests`, `forget`.
- Posts module keeps `post_views` (seen posts) and builds the For you list; the ranked list for
  one scroll session is kept 15 minutes, so pages don't repeat.
- People module builds suggestions (friends of friends, same cars, taste, popular), kept
  10 minutes per person.
- Likes, comments and follows are learned from the existing events. Time on screen comes from
  the app in one small batch a minute (and when the app is closed).
- Blocked people never appear; your own posts never appear in For you.
