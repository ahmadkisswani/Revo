# 0027 — Weak or no network

## Status

Accepted.

## Decision

- **No connection:** a full screen ("No internet connection", Try again). Offline is the
  browser's signal or two failed requests in a row; Try again checks `/api/v1/health` and then
  reloads what was waiting.
- **Never hang:** every API request gives up after 15 s (reads) or 30 s (changes) and shows
  "try again".
- **Slow network or Data Saver** (2G/3G, `saveData`): photos load only the 320 px copy.
- **Photos:** a grey box while loading; "Tap to retry" if one fails.
- **Service worker** (`public/sw.js`, production only): pages from the network or, after 4 s or
  offline, the saved app; app files and photos from the phone first (newest 300 photos). API
  data is never saved on the phone.
