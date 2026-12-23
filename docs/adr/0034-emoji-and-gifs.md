# 0034 — Emoji and GIFs

## Context

People expect to react with emoji and GIFs in comments and chats.

## Decision

- **Emoji**: a small built-in panel (faces, hands, cars and the road, signs) next to the comment
  and chat boxes. No library: the phone draws the emoji. Picking one puts it at the cursor.
- **GIFs from GIPHY**, only through Revo: `GET /api/v1/gifs?q=&offset=&lang=` (trending when
  `q` is empty). The key `GIPHY_API_KEY` is a Worker secret, never in code or sent to phones.
  Same searches are cached at the edge for 10 minutes, and the route is rate limited.
- **Only everyday GIFs**: GIPHY's rating filter (`pg-13`), and every result is checked again
  (g, pg, pg-13 only).
- **Sending a GIF** sends only its id. The server looks it up at GIPHY and checks its rating
  before keeping it, so nobody can attach an adult GIF by guessing an id. Addresses are always
  built on the server from the checked id (`media.giphy.com/media/<id>/…`), never taken from a
  client.
- Stored as `{id, w, h}`: a new `gif` column on comments (new column only), and a `gif` item in a
  chat message's media list. A comment or message may be only a GIF. The chat list shows "GIF".
- "Powered by GIPHY" is shown in the picker, as GIPHY asks.
- Tests use a stand-in GIPHY server (one clean GIF, one adult GIF) and never call GIPHY.

## Update: one message bar, one sheet

- **Message bar** (chats and comments): one rounded bar with a round camera button at the start,
  the text, then mic, photos and a sticker button. With something to send, they give way to "Send".
- **One bottom sheet** for emoji, stickers and GIFs: grab handle, search at the top, recently used
  first (kept on the phone only), and the three kinds as tabs at the bottom. It is drawn at the top
  of the page so it sits above the app's menu bar.
- **Stickers** are GIPHY stickers (`GET /api/v1/gifs?type=stickers`), with the same rating checks
  and storage as GIFs.
- Emoji can be searched by English or Arabic words.

## Consequences

- The GIF image itself loads from GIPHY's media server, so GIPHY sees the viewer's address
  for that image, as with any embedded GIF. Search words go through Revo, not from the phone.
- Production needs `GIPHY_API_KEY` set on the production Worker before GIFs show there;
  without it the picker says GIFs aren't available.
- Posts don't take GIFs yet; comments and chats do.
