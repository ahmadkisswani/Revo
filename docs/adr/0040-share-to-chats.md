# 0040. Share posts and Market listings to chats

Date: 2026-12-24 · Status: accepted (step 1)

## Context

People want to send a post or a part for sale to friends inside Revo, like the share arrow in other apps, not only copy a link.

## Decision

- **One call shares with up to 10 people:** `POST /api/v1/chats/share { kind: "post" | "listing", id, to: [accountId], note? }` → `{ sent, failed }`. Each person gets it in the chat with them; a first message to someone who doesn't follow you opens a request, exactly like typing to them. Blocked people and closed chats are skipped and returned in `failed`, never an error for the whole share. The note goes through the normal word checks.
- **Stored as a chat message** whose media is `{ kind: "post" | "listing", id }` inside the existing JSON column: no new table, no migration, nothing in R2. Unsend works as for any message.
- **Visibility is checked twice:** the sharer must be able to see it (404 otherwise), and the card in the chat loads with the reader's own rights; if the post was deleted, is private to a group, or the author blocked the reader, the card says "This isn't available anymore".
- **The sheet:** people you talk to first, then people you follow; search finds anyone. Pick up to 10, add a note or tap a ready one ("What do you think?", and "Is this a good price?" for listings), Send; ✓ marks show who got it. Below: Copy link, WhatsApp, and the phone's own share menu.
- Chat list shows "Shared a post" / "Shared a listing".

## Later

Same-car friends marked in the list, sharing into groups, a small preview image in link previews.
