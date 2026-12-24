# 0054. The server decides "is this mine" and "what may I do"; one Inbox list from the API

Status: accepted

## Context

ADR 0052 moved most rules out of the web app and left a list for a second step. The web app still
compared ids (`post.author.id === me.id`, `seller.id === me.id`, `ownerId === me.id`,
`senderId === me.id`), worked out who may moderate whom in a group, merged and sorted the two
kinds of chats in the Inbox, counted unread rows, added up the tab number from three requests, and
hid "groups I'm in" from suggestions. A phone app would have to copy all of that.

## Decision

The API sends the answer as a field; the apps only draw it. All fields are new and additive, so
older apps keep working, and every old endpoint stays.

| Where                                  | New field(s)                                                                                         | Rule (server)                                                                    |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `Post` (every post list and page)      | `mine`, `canEdit`, `canDelete`                                                                       | author edits; author or an active owner/moderator of the post's group deletes    |
| `Listing` (every listing endpoint)     | `mine`                                                                                               | the seller; set per person after the shared 30-second browse cache               |
| `Car` (garage endpoints)               | `mine`                                                                                               | the owner (optional in the type: cars inside posts and listings don't carry it)  |
| `Profile` (`/people/me`, `/people/id`) | `isMe`                                                                                               | the person asking                                                                |
| `ChatMessage` (chat thread, send)      | `mine`, `myReaction`                                                                                 | sent by / reacted by the person asking                                           |
| `Group.me`                             | `muted`, `canModerate`                                                                               | muted right now; active owner or moderator                                       |
| `GroupMember`                          | `muted`, `actions` (menu order)                                                                      | the same checks `moderate` makes (moderators act on members, owner on everyone)  |
| `GET /api/v1/groups` (no `q`)          | leaves out groups I'm in (active, pending, invited)                                                  | search (`q`) still finds them                                                    |
| `GET /api/v1/inbox`                    | `{ items: [{ type, at, unread, chat \| conversation }], unreadCount, requests: { count, preview } }` | merged, newest first, blocked people left out (market chats too), requests apart |
| `GET /api/v1/inbox/badge`              | `{ count }`                                                                                          | unread rows + waiting requests (the Inbox tab number)                            |

The inbox module (`apps/api/src/modules/inbox`) has no SQL and no database of its own: it asks the
chats, market and people modules and puts the answer together. `/chats`, `/chats/unread`,
`/market/conversations` and `/market/conversations/unread` are unchanged.

### What stays in the web app, and why

- **The Inbox search box.** It filters the rows already on the screen by what the person typed
  (name, last message, listing title). That is UI state: the list is small (at most 150 rows),
  already loaded, and filtering on every key press must be instant and work offline. The name of a
  deleted account ("Deleted account") is a translated UI word, so it is also matched here.
- **Optimistic updates** (a reaction shows at once) still use the signed-in id, only to patch the
  cache until the server answers.
- **Input limits** from contracts (`MAX_*`) as hints (ADR 0052 rule 3).
- **Uploads.** Post and chat forms now go through the shared `upload()` in `api/client.ts` (it
  takes a `FormData`; the chat keeps its 60-second limit through a new optional `timeoutMs`).
  Multipart stays: photos and a voice note go in one request with the text, which is what the API
  expects. (Three small `fetch` calls stay on purpose: the app version check, the network health
  ping, and the For you view beacon with `keepalive`, which must survive the page closing.)

## Search of the web app (December 2026)

| Place                                                 | Found                                                                          | Now                                                                                                                                                       |
| ----------------------------------------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `components/PostCard.tsx`                             | `me.id === author.id` decides delete or report                                 | `post.canDelete` / `post.mine`                                                                                                                            |
| `pages/PostPage.tsx`                                  | `author.id === me.id && kind === "post"` for delete; report otherwise          | `post.canDelete` / `post.mine`                                                                                                                            |
| `components/ListingCard.tsx`, `pages/ListingPage.tsx` | `seller.id === me.id`                                                          | `listing.mine`                                                                                                                                            |
| `pages/CarPage.tsx`                                   | `ownerId === me.id`                                                            | `car.mine`                                                                                                                                                |
| `pages/ProfilePage.tsx`                               | `me.id === id`                                                                 | `profile.isMe`                                                                                                                                            |
| `pages/ChatPage.tsx`                                  | `senderId === me.id` (bubbles, "Seen"), my reaction by account id              | `message.mine`, `message.myReaction`                                                                                                                      |
| `pages/GroupPage.tsx`                                 | who may act on whom, which actions, "is muted now" (clock), "am I a moderator" | `member.actions`, `member.muted`, `me.muted`, `me.canModerate`                                                                                            |
| `pages/Groups.tsx`                                    | hide groups I'm in from suggestions                                            | the server leaves them out                                                                                                                                |
| `pages/Inbox.tsx`                                     | merge, sort, unread count, requests count and faces                            | `GET /inbox`                                                                                                                                              |
| `layouts/AppShell.tsx`                                | tab number = market unread + chat unread + requests (3 requests)               | `GET /inbox/badge` (1 request)                                                                                                                            |
| `api/posts.ts`, `api/chats.ts`                        | two hand-written form uploads                                                  | `upload()`                                                                                                                                                |
| `pages/Alerts.tsx`                                    | folds likes/follows into one row (max 50), "today / this week" sections        | **left**: sections use the phone's own day and time zone, and folding works across loaded pages; moving it changes the alerts Worker's paging. Next step. |
| `pages/ChatPage.tsx`                                  | a time line after an hour's gap; "Seen" from `otherReadAt`                     | **left**: drawing choices on data the API sends                                                                                                           |
| `pages/GroupPage.tsx`                                 | the owner has no Leave button                                                  | **left**: small; the API refuses anyway. Next step (`canLeave`).                                                                                          |
| `pages/ListingPage.tsx`                               | contact box only on active listings                                            | **left**: shows the listing's status                                                                                                                      |

## Consequences

- Moderators of a group now also see **Delete** on posts in their group (the menu and the post
  page); before, only the author saw it, although the API already allowed it (ADR 0030). The post
  page also shows Delete on a "car added" post, like its menu already did.
- The member menu label for an expired mute now says "Mute" (it said "Unmute" while the action
  was "mute").
- `toPosts` makes one more small query (my moderator rows for the page's groups, none when the
  page has no group posts).
- Nothing else looks different: `docs/screenshots/owned-*.png` (Inbox, a post menu and a listing
  page, as the owner and as someone else; phone in English and Arabic, and desktop). Taken with
  the web app of `main` and of this change on the same data: the pictures are the same pixels,
  except the clock ("now" against "3 min. ago").
- Tests: `apps/api/tests/owned.test.ts` (each field for the owner, someone else and a group
  moderator; the inbox order, unread count, blocked people, requests), `pages/Inbox.test.tsx`.
