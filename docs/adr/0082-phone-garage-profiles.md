# 0082. Phone app: garage and profiles

Date: 2026-12-31
Status: accepted

## Context

The phone app (ADR 0075) had a Me tab with my posts only. The website has My garage, the car
page, my profile with picture, name and bio, other people's profiles (posts, garage, for sale,
followers and following, follow, block, report, message), and every person's name links to
their profile. The clone rule says the phone app matches the website screen by screen.

## Decision

- New feature folders `lib/features/garage` and `lib/features/people` (data + ui), using the same
  `/api/v1` calls as `apps/web/src/api/garage.ts` and `people.ts`. No API change.
- Me now looks like the website's Me: search (find people) and the menu (Settings) in the bar,
  the profile head, Edit profile, Share profile, and the Posts / Garage / For sale tabs. The old
  Me settings (Saved, Groups, Notifications, appearance, language, sign out) moved to the
  Settings screen behind the menu, with "Your profile" first.
- Follow shows at once and takes the server's count (or reloads when refused), like
  `useToggleFollow`. Block asks first, then shows only the "You blocked ..." notice and Unblock.
  A 404 profile (gone, or they blocked me) says "This person is not here."
- One helper, `openPerson`, opens a profile from post authors, comment authors, group members,
  follow alerts (the followers list), the chat header, people suggestions and the seller card.
- Car photo and profile picture use the same cleaning picker as chats (ADR 0076) and are sent as
  the request body (like the website's `upload()`), after a fresh token because a body can be
  sent only once.
- "Add a car" hides at MAX_CARS_PER_GARAGE like the website; a test keeps the copy equal.
- The feed card's long-press menu got "Edit post"; the post page got the bookmark and the same
  menu; a PATCH 404 shows "This post is not here any more."

## Consequences

- Not in the phone app yet (listed in the PR): the QR picture on Share profile, "Sell or rent
  this car" (no new-listing form on the phone yet), people search text box, the "About you"
  card on Me, live avatar refresh after a block.
