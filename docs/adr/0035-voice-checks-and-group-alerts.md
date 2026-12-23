# 0035 — Voice note checks, and group invites in Alerts

## Voice notes

Text and photos were checked before saving (ADR 0016); voice notes were not.

- A voice note is turned into text with Workers AI speech-to-text
  (`@cf/openai/whisper-large-v3-turbo`, understands Arabic). The audio stays inside Cloudflare;
  no new key is needed (the moderation Worker's existing `AI` binding).
- The text goes through the same checks as messages. A problem is a strike like any other; the
  strike keeps the words (`[voice] …`), not the audio.
- At most `VOICE_DAILY_CHECKS` (default 500) voice notes a day are checked, counted in
  `ai_usage` under `voice-<day>`. Cost is small: about $0.0005 per minute of audio.
- It never blocks a message by failing: no AI binding (local development), over the daily limit,
  or speech-to-text down means the voice note is sent unchecked, and this is logged.

## Group invites and join requests in Alerts

They only sent a phone notification; now they also show in the Alerts list.

- A new table `group_alerts` (new table only: the `alerts` table and its list of kinds are never
  rebuilt). The list, unread count and "mark read" read both tables; the list merges them by time,
  each side using its own index.
- One alert per group, person and kind (`dedupe_key`), however often it is sent again.
- The open app is told at once (live signal); the phone notification follows the person's
  settings (ADR 0032).
- The name shown is the sender's own (from the session), so it is there even if their profile is
  still being created.
