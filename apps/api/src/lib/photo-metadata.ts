import { ApiError } from "./errors";

/**
 * Removes hidden data from a photo before it is stored: EXIF (GPS place, camera, time), XMP,
 * IPTC, comments and embedded extra pictures (ADR 0076). Every client is covered, not only the
 * website (which re-draws photos) or the phone app (which strips them too).
 *
 * The picture itself is never re-encoded. A JPEG keeps only its EXIF orientation, so a phone
 * photo is not shown on its side. A broken file is refused as "photo.type".
 */
export function stripPhotoMetadata(bytes: ArrayBuffer, type: string): ArrayBuffer {
  const b = new Uint8Array(bytes);
  try {
    if (type === "image/jpeg" && b[0] === 0xff && b[1] === 0xd8) return stripJpeg(b);
    if (type === "image/png" && b[0] === 0x89 && b[1] === 0x50) return stripPng(b);
    if (type === "image/webp" && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") return stripWebp(b);
  } catch {
    throw ApiError.validation({ photo: "photo.type" });
  }
  return bytes;
}

const ascii = (b: Uint8Array, at: number, length: number) =>
  String.fromCharCode(...b.subarray(at, at + length));

function need(ok: boolean): asserts ok {
  if (!ok) throw new Error("broken photo");
}

function join(parts: Uint8Array[]): ArrayBuffer {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out.buffer;
}

// ---- JPEG ----

/**
 * APPn segments that are kept: APP2 ICC colour profile and APP14 (Adobe colours). APP0 JFIF is
 * written again without its thumbnail ([jfifWithoutThumbnail]); APP0 JFXX (a thumbnail) goes.
 */
function keepJpegSegment(marker: number, data: Uint8Array): boolean {
  if (marker === 0xee) return true;
  if (marker === 0xe2) return ascii(data, 0, 12) === "ICC_PROFILE\0";
  // Other APPn (EXIF/XMP in APP1, IPTC in APP13, ...) and comments go.
  return !((marker >= 0xe1 && marker <= 0xef) || marker === 0xfe);
}

function stripJpeg(b: Uint8Array): ArrayBuffer {
  const parts: Uint8Array[] = [b.subarray(0, 2)];
  let at = 2;
  for (;;) {
    need(at + 1 < b.length && b[at] === 0xff);
    while (b[at + 1] === 0xff) at++; // fill bytes
    const marker = b[at + 1]!;
    if (marker === 0xd9) {
      // End of the picture. Anything after it (extra pictures, other data) is dropped.
      parts.push(b.subarray(at, at + 2));
      return join(parts);
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      parts.push(b.subarray(at, at + 2));
      at += 2;
      continue;
    }
    need(at + 3 < b.length);
    const length = (b[at + 2]! << 8) | b[at + 3]!;
    need(length >= 2 && at + 2 + length <= b.length);
    const end = at + 2 + length;
    const data = b.subarray(at + 4, end);
    if (marker === 0xe0) {
      if (ascii(data, 0, 5) === "JFIF\0" && data.length >= 12) parts.push(jfifWithoutThumbnail(data));
    } else if (keepJpegSegment(marker, data)) {
      parts.push(b.subarray(at, end));
    } else if (marker === 0xe1 && ascii(data, 0, 6) === "Exif\0\0") {
      const orientation = exifOrientation(data.subarray(6));
      if (orientation > 1 && orientation <= 8) parts.push(orientationOnlyExif(orientation));
    }
    at = end;
    if (marker === 0xda) {
      // Picture data: copied until the next real marker (0xff00 and restart markers are data).
      const start = at;
      while (at + 1 < b.length) {
        if (b[at] === 0xff) {
          const next = b[at + 1]!;
          if (next !== 0x00 && !(next >= 0xd0 && next <= 0xd7) && next !== 0xff) break;
        }
        at++;
      }
      need(at + 1 < b.length);
      parts.push(b.subarray(start, at));
    }
  }
}

/** The JFIF header (version, density) with no thumbnail: a thumbnail is a second, unclean picture. */
function jfifWithoutThumbnail(data: Uint8Array): Uint8Array {
  return Uint8Array.from([0xff, 0xe0, 0, 16, ...data.subarray(0, 12), 0, 0]);
}

/** The EXIF orientation (1 to 8), or 0 when there is none. */
function exifOrientation(tiff: Uint8Array): number {
  if (tiff.length < 8) return 0;
  const little = tiff[0] === 0x49;
  const u16 = (i: number) => (little ? tiff[i]! | (tiff[i + 1]! << 8) : (tiff[i]! << 8) | tiff[i + 1]!);
  const u32 = (i: number) => (little ? u16(i) + u16(i + 2) * 65536 : u16(i) * 65536 + u16(i + 2));
  const ifd = u32(4);
  if (ifd + 2 > tiff.length) return 0;
  const count = u16(ifd);
  for (let n = 0; n < count; n++) {
    const entry = ifd + 2 + n * 12;
    if (entry + 12 > tiff.length) return 0;
    if (u16(entry) === 0x0112) return u16(entry + 8);
  }
  return 0;
}

/** A tiny EXIF block that holds only the orientation. */
function orientationOnlyExif(orientation: number): Uint8Array {
  // prettier-ignore
  const body = [
    0x45, 0x78, 0x69, 0x66, 0, 0, // "Exif\0\0"
    0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, // big-endian TIFF, first IFD at 8
    0, 1, // one entry
    0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, // Orientation, SHORT, 1 value
    0, 0, 0, 0, // no next IFD
  ];
  const length = body.length + 2;
  return Uint8Array.from([0xff, 0xe1, length >> 8, length & 0xff, ...body]);
}

// ---- PNG ----

/** Text chunks (can hold anything, often XMP), EXIF and the save time go. */
const PNG_DROP = new Set(["tEXt", "zTXt", "iTXt", "eXIf", "tIME"]);

function stripPng(b: Uint8Array): ArrayBuffer {
  need(b.length >= 8);
  const parts: Uint8Array[] = [b.subarray(0, 8)];
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let at = 8;
  for (;;) {
    need(at + 12 <= b.length);
    const length = view.getUint32(at);
    const name = ascii(b, at + 4, 4);
    const end = at + 12 + length;
    need(end > at && end <= b.length);
    if (!PNG_DROP.has(name)) parts.push(b.subarray(at, end));
    at = end;
    if (name === "IEND") return join(parts);
  }
}

// ---- WebP ----

function stripWebp(b: Uint8Array): ArrayBuffer {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  // Only the bytes the RIFF header counts; anything after them is dropped.
  const riffEnd = 8 + view.getUint32(4, true);
  need(riffEnd >= 12 && riffEnd <= b.length);
  const parts: Uint8Array[] = [];
  let at = 12;
  while (at < riffEnd) {
    need(at + 8 <= riffEnd);
    const name = ascii(b, at, 4);
    const size = view.getUint32(at + 4, true);
    const dataEnd = at + 8 + size;
    need(dataEnd <= riffEnd);
    // The pad byte of an odd size, when it is there.
    const end = Math.min(dataEnd + (size % 2), riffEnd);
    need(end > at);
    if (name !== "EXIF" && name !== "XMP ") {
      const chunk = b.slice(at, end);
      // VP8X flags: no EXIF (bit 3) and no XMP (bit 2) any more.
      if (name === "VP8X" && chunk.length > 8) chunk[8] = chunk[8]! & ~0x0c;
      parts.push(chunk);
    }
    at = end;
  }
  const total = parts.reduce((sum, p) => sum + p.length, 0) + 4;
  const header = b.slice(0, 12);
  new DataView(header.buffer).setUint32(4, total, true);
  return join([header, ...parts]);
}
