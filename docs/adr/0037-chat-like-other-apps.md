# 0037 — Chat like other chat apps

People know how chats work from the apps they use every day. Revo's chat now follows those habits.

## Decision

- **Voice notes:**
  - play and pause, and a waveform that fills as it plays (tap or arrow keys to jump);
  - the real length, from the stored milliseconds (recordings often don't carry it, which showed "00:00");
  - 1× / 1.5× / 2× speed, and one voice note playing at a time;
  - the controls read left to right in every language.
  - The waveform is worked out on the phone right after recording: 40 loudness bars, 0–31, sent as `peaks`. The server keeps them only if they are valid (at most 48 whole numbers, 0–31). Older voice notes get a steady made-up shape.
- **Long press** (or right-click) on a message opens a menu:
  - six quick reactions, one per person, which can be changed or taken back;
  - Copy;
  - **Unsend** for your own messages: gone for both people, with its reactions and its photo or voice file, and the chat list falls back to the message before;
  - Report for theirs.
- **Layout:**
  - messages from the same person sit close together, with the corners on the sender's side made small;
  - their face shows next to the last message of a group;
  - a time line appears after an hour's gap ("Yesterday 9:00 PM");
  - photos and GIFs sit on their own (no bubble), rounded, keeping their shape, at most 220px wide;
  - a "jump to newest" button appears when scrolled well up.
- **API (same for phone apps):**
  - `PUT /chats/:id/messages/:messageId/reaction { emoji | null }`
  - `DELETE /chats/:id/messages/:messageId`
  - `peaks` on voice uploads
  - `reactions` and `peaks` in threads
- **Storage:** a new `chat_reactions` table (new table only).
