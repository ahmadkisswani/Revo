# 0051. Share posts and Market listings into groups

Date: 2026-12-24 · Status: accepted

## Context

ADR 0040 lets people send a post or a listing to friends' chats. People also want to share into the
car clubs they are in ("look at this E46 for sale"). And in the share sheet, friends who drive the
same car are the best people to send car things to, so they should be easy to find.

## Decision

- **One endpoint, extended:** `POST /api/v1/chats/share` now takes `groups: [groupId]` (up to 5)
  next to `to: [accountId]` (up to 10); at least one of them. One sheet = one request, so phone apps
  send one call and get one answer: `{ sent, failed, groups: { sent, failed } }`. `groups` is only in
  the answer when groups were asked for, so old apps see the same answer as before. We kept the
  same path instead of a new `/groups/share` because the sheet mixes people and groups; two calls
  would need two error paths and two rate limits on the phone.
- **A share into a group is a normal group post** with a reference to what it shares: two new
  columns on `posts` (`shared_kind`, `shared_id`, migration posts/0012, additive). The note is the
  post's text (it can be empty). It uses the same `post.created` event as any group post, so group
  members get no new notifications.
- **The card is checked for each reader on the server.** Every post now may have
  `shared: { kind, id, url, available }`. `available` is false when the original was deleted or
  hidden, its author and the reader blocked each other, it's in a private group the reader can't
  read, or the listing is gone. The app shows "This post isn't available" and does not ask for it.
- **Rules (all in `modules/share/service.ts`):** you must be an active member and not muted
  (banned people are not active); a post in a **private group can't leave it**: shared to people or to
  other groups, those are refused; into its own group is fine. The same thing isn't posted twice into
  one group by the same person. At most 20 group shares an hour per person. The note goes through
  the normal word checks (422). One bad group never fails the others; it's returned in `failed`.
- **Who the sheet offers comes from the server:** `GET /api/v1/chats/share/targets?q=&kind=&id=` →
  `{ people, groups, onlyGroup }`. People: chats, then people you follow (or name matches when
  searching), with `sameCar: "BMW 330i"` for people who have a car of the same make and model as one
  in your garage (case and spaces ignored); those come first. Groups: only ones you may post in
  now, filtered by name when searching. With `kind`/`id` of a private-group post, `onlyGroup` is that
  group and no people are offered. The web app only shows this list; it no longer builds it from
  chats, follows and search.
- **Code layout:** rules in `modules/share/service.ts`; SQL in `groups/repository.ts`,
  `posts/shared-repository.ts`, and `garage/public.ts` (`sameCarOwners`, the garage's public API);
  the route stays thin.

## Later

- Share into groups from the chat card ("share again").
- Show the shared card in For you with the group's name.
