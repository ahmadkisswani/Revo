# 0038. Hashtags and trending

Date: 2026-12-24 · Status: accepted

## Context

People want to group posts by topic (#E46, #CarMeet, #سوبرا) and see what the community is talking about now. Phone apps must get the same thing through /api/v1.

## Decision

- **One set of rules, shared.** `@revo/contracts` (`extractTags`, `normalizeTag`, `splitTags`) decides what a tag is, so the API and every app agree. A tag is `#` + letters, numbers or `_` in any language, 2–40 long, with at least one letter, and not inside a word (`a#b` is not a tag). Spelling is unified: lower case, NFKC, no Arabic tatweel or vowel marks, so `#BMW` = `#bmw` and `#تـويـوتا` = `#تويوتا`. At most 10 per post.
- **Stored per post** in `post_tags` (posts database, new table only), written in the same batch as the post. An edit replaces the post's tags but keeps the post's original time, so editing can't push an old post up the trending list. A delete removes them.
- **Group posts get no tags rows**, so their topics never leak into public tag pages or trending.
- **Trending counts people, not posts.** Last 7 days, ranked by different people using the tag, with people in the last 24 hours counting 3×, so new topics rise and old ones fade. A tag needs at least 2 different people. One person posting a tag 50 times moves it by one person, so spam can't trend it.
- **API:** `GET /api/v1/posts/tags` (trending, `{ tags: [{ tag, posts, people }] }`) and `GET /api/v1/posts/tags/{tag}` (posts, newest first, cursor pages; blocked people hidden like every list). `#` and capitals in the address are accepted; an invalid tag is a 400.
- **App:** tags in posts are links; each tag has a page with "Post with #tag" (starts a post with the tag); Search shows a Trending row when empty, and typing `#something` offers that tag's page first.

## Consequences

- Posts written before this change have no tags rows; they join tag pages only if edited. Fine at today's size.
- Trending is one indexed query over 7 days of tag rows. When volume grows, cache it (it changes slowly) or move it to the search Worker.
- Tag words go through the same content checks as the post, because they are part of its text.
