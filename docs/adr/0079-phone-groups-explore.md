# 0079. Phone app: groups, Explore, Saved and the post card menu

Date: 2026-12-30. Status: accepted.

## Context

The phone app must be a copy of the website (clone rule). This step adds Groups, Explore,
hashtag pages, Saved and the actions on every post card.

## Decision

- Same `/api/v1` calls as the website: `/groups*`, `/posts/explore*`, `/posts/tags*`,
  `/posts/saved`, `/posts/:id/save`, `/reports`, `/people/suggestions*`. No API change.
- The app draws what the server says: the join buttons come from `group.me` and `canRead`,
  the member menu from `actions`, Delete from `canDelete`, Report is hidden on `mine`.
  After join or leave the group is loaded again, so the page never guesses.
- A group or post the server hides (gone, or a block between us: 404) shows the website's
  "doesn't exist" text.
- The post menu opens on a long press, like the website's long-press menu. Delete needs a
  second tap ("Tap again to delete"), like the website.
- Numbers use the website's plural words (`count.members.*`, `tags.people.*`,
  `explore.open.*`) picked with the reader's language rules (Arabic has six forms).

## Not yet (listed in the PR as "missing vs web")

Create / edit group and the group photo; sending a post to people and groups from Share;
typed search; links on hashtags inside post text; time-on-screen for For you.
