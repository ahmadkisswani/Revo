# 0029 — Private messages

## Status

Accepted.

## Decision

- Its own database `revo-chats` (staging in Virginia, production in Europe). One chat per pair.
- **Who can write first:** anyone, but if the other person doesn't follow you, the chat is a
  **request**: it waits in their Requests tab. Replying or Accept opens it; Decline closes it
  for good. Blocked people (either way) can't open or write in a chat.
- **Messages:** text up to 2,000 characters, up to 4 photos, voice notes up to 2 minutes /
  2 MB. Text and photos go through the same moderation as posts (ADR 0016). Photos are made
  again as WebP before saving, so no GPS or hidden data is kept. Voice notes are checked by
  their first bytes (WebM, Ogg, MP4, MP3).
- **Private files:** photos and voice notes live in the private bucket under `chat/<chat>/`, and
  only the two people in the chat can load them (everyone else: not found).
- **Live:** a `chat` signal updates the other person's chat, list and badge at once; "Seen"
  shows when they read it.
- The same endpoints serve phone apps (ADR 0026) and appear in `/api/v1/docs`.

## Later

Voice notes aren't checked for content yet (no free speech-to-text); reports (next) cover abuse.
