# 0076. Photo hidden data is removed before a photo is kept

Status: accepted

## Context

A phone photo can carry the GPS place it was taken, the camera, the time and more (EXIF, XMP,
IPTC, comments). The website re-draws photos in the browser (`apps/web/src/lib/image.ts`), so that
data never leaves it. The phone app's picker copies EXIF when it resizes (Android) or keeps it
(iOS). The API only served resized copies, but it still stored the originals, and without
Cloudflare Images (local development) chat photos were kept as sent. The #139 review asked for
both sides to remove it.

## Decision

- **Server (every app):** `apps/api/src/lib/photo-metadata.ts` `stripPhotoMetadata` removes the
  data from JPEG (APP1 EXIF/XMP, APP3-APP13 incl. IPTC, APP15, comments, MPF extra pictures and
  anything after the end of the picture), PNG (`tEXt`, `zTXt`, `iTXt`, `eXIf`, `tIME`) and WebP
  (`EXIF`, `XMP ` and their VP8X flags). It is called where photos are stored: `PhotoStore.put`
  (posts, cars, avatars, groups, Market) and the chats service `cleanChatPhoto`. The Google
  photo is only a Google URL and is not stored; when a person taps "Use your Google photo"
  (ADR 0039) it is downloaded, cleaned by `checkPhoto` and saved as a normal avatar.
  The picture is not re-encoded. A JPEG keeps only a tiny EXIF block with its orientation, so a
  phone photo is not shown on its side. The ICC colour profile and Adobe APP14 stay.
  JFIF is written again without its thumbnail, and JFXX thumbnails go. A broken or hostile file
  (chunk sizes past the end, sizes of 2 GB and more, cut-off chunks) is refused (`photo.type`);
  WebP data after the RIFF end is dropped. Every size is read unsigned and must move forward.
- **Before screening:** `checkPhoto` (used by every upload route, also through `readPhoto`)
  cleans the photo first, and `screenPhotos` cleans again, so the photo screening (OpenAI,
  Llama Guard) never gets the GPS place or other hidden data.
- **Phone app:** the picker is called with `requestFullMetadata: false`, and the same strip runs
  in Dart (`lib/features/chats/data/photo_metadata.dart`) before upload.
- Both are tested with the same photos (`apps/api/tests/fixtures/gps.*`, made with GPS, XMP,
  IPTC, a comment and trailing data).

## Consequences

Old photos already stored keep their data, but they are only ever served as resized copies
(ADR 0028). New uploads are cleaned in every app. A new image format needs its own rule here.
