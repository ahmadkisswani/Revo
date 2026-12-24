# 0044. Share profile with a QR code

Date: 2026-12-24 · Status: accepted

## Decision

- "Share profile" on Me opens a full-screen card in Revo orange: photo, name, @username, and a QR code for the profile link (`/people/{id}`), with Share (the phone's share menu, where it exists), Copy link and Download.
- The QR code is made inside the app with `uqr` (MIT, no dependencies, about 10 kB). No outside QR service ever sees anyone's profile link.
- Error correction level Q, so a scratched sticker or a dim phone screen still scans.
- Download draws a 1080×1350 image (the card plus the REVO mark) on the phone and saves it as `revo-{username}.png`: good for a car meet, a window sticker or another app's story.
- Close with ✕, Escape or the back gesture (one history step, like the photo viewer).
- Checked by decoding both the on-screen and the downloaded code with an independent QR reader (OpenCV): both open the exact profile link.
