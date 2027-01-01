# 0087 Phone chat: older messages, voice notes, reactions, unsend, GIFs

Status: accepted

## Context

The phone chat (ADR 0054 thread, 0075 app) had text, photos and voice playback only. The website
also has voice recording, reactions, unsend and GIFs (ADR 0029, 0034, 0037).

## Decision

- The phone uses the same endpoints as the website, no API change:
  `GET /chats/:id?cursor=` (older pages while scrolling up), `POST /chats/:id/messages`
  (multipart `voice` + `voiceMs` + `peaks`, or `gif`), `PUT .../reaction {emoji|null}`,
  `DELETE /chats/:id/messages/:id`, `GET /gifs` (GIPHY key stays on the server).
- Voice notes are recorded as AAC in MP4 at 32 kbit/s (the website's first choice), with the
  `record` package. The microphone is asked for only when the person taps record. Stop sends;
  the bin button throws it away; at 2 minutes it stops and sends by itself. Loudness bars are
  worked out on the phone from the recorder's levels, 40 bars 0–31 like lib/peaks.ts.
- Reactions and unsend show at once; the server's thread then replaces them. Only the server
  decides (own message, allowed emoji).
- iPhones can't play WebM/Ogg notes from some Android browsers: the note says "can't play on
  this phone". Server transcoding is a separate task.
- A live signal reloads the newest page and, when older pages were loaded, those pages too, so
  an unsend or a reaction on an older message shows.
- Voice files (`<temp>/revo-voice-*`) never stay: deleted after recording (also on cancel),
  when the player closes, on sign-out and once at app start.
- The six reactions and the 2-minute limit are copies of packages/contracts, checked by a test.
