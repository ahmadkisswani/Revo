import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { stripPhotoMetadata } from "../src/lib/photo-metadata";
import { screenPhotos } from "../src/lib/moderation";
import { checkPhoto, photoStore } from "../src/lib/photos";
import { cleanChatPhoto } from "../src/modules/chats/service";
import type { Env } from "../src/env";

// Real photos (made with Pillow) with a GPS place, a camera name, XMP, a comment, IPTC and data
// after the end of the JPEG: what a phone can send.
const fixture = (name: string) => {
  const file = readFileSync(path.resolve(process.cwd(), "tests/fixtures", name));
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
};
const text = (bytes: ArrayBuffer) => new TextDecoder("latin1").decode(bytes);
const SECRETS = ["SecretCam", "GPSLatitude", "GPS comment", "GPSPLACE", "GPSTRAILER", "GPS 31.95N"];
const hasSecret = (bytes: ArrayBuffer) => SECRETS.some((s) => text(bytes).includes(s));
/** The GPS IFD tag (0x8825) in either byte order. */
const hasGpsTag = (bytes: ArrayBuffer) => {
  const b = new Uint8Array(bytes);
  return b.some((x, i) => (x === 0x88 && b[i + 1] === 0x25) || (x === 0x25 && b[i + 1] === 0x88));
};

describe("photo hidden data is removed before a photo is kept (ADR 0076)", () => {
  it("removes EXIF GPS, XMP, IPTC, comments and trailing data from a JPEG, keeping the orientation", () => {
    const original = fixture("gps.jpg");
    expect(hasSecret(original)).toBe(true);
    expect(hasGpsTag(original)).toBe(true);

    const clean = stripPhotoMetadata(original, "image/jpeg");
    expect(hasSecret(clean)).toBe(false);
    expect(hasGpsTag(clean)).toBe(false);
    const b = new Uint8Array(clean);
    expect([b[0], b[1]]).toEqual([0xff, 0xd8]);
    expect([b[b.length - 2], b[b.length - 1]]).toEqual([0xff, 0xd9]);
    // Only a tiny EXIF block with the orientation (6 = turned) is left.
    expect(text(clean)).toContain("Exif\0\0MM\0*");
    expect(text(clean)).toContain("\x01\x12\0\x03\0\0\0\x01\0\x06");
    expect(clean.byteLength).toBeLessThan(original.byteLength);
  });

  it("removes text, EXIF and XMP from PNG and WebP", () => {
    for (const [name, type] of [
      ["gps.png", "image/png"],
      ["gps.webp", "image/webp"],
    ] as const) {
      const original = fixture(name);
      expect(hasSecret(original)).toBe(true);
      const clean = stripPhotoMetadata(original, type);
      expect(hasSecret(clean)).toBe(false);
      expect(hasGpsTag(clean)).toBe(false);
    }
    const webp = new DataView(stripPhotoMetadata(fixture("gps.webp"), "image/webp"));
    expect(webp.getUint32(4, true)).toBe(webp.byteLength - 8);
  });

  it("refuses a broken JPEG and leaves files of another kind alone", () => {
    const broken = fixture("gps.jpg").slice(0, 200);
    expect(() => stripPhotoMetadata(broken, "image/jpeg")).toThrow();
    const other = new Uint8Array([1, 2, 3]).buffer;
    expect(stripPhotoMetadata(other, "image/jpeg")).toBe(other);
  });

  it("is applied when any photo is stored (posts, cars, avatars, groups, Market)", async () => {
    const items = new Map<string, ArrayBuffer>();
    const r2 = {
      put: async (key: string, value: ArrayBuffer) => void items.set(key, value),
    } as unknown as R2Bucket;
    const id = await photoStore({ PHOTOS_R2: r2, PHOTOS: {} as KVNamespace }).put(
      fixture("gps.jpg"),
      "image/jpeg",
    );
    expect(hasSecret(items.get(`photos/${id}`)!)).toBe(false);
  });

  it("is applied to chat photos, also without Cloudflare Images", async () => {
    const clean = await cleanChatPhoto({} as Env, fixture("gps.jpg"), "image/jpeg");
    expect(clean.type).toBe("image/jpeg");
    expect(hasSecret(clean.bytes)).toBe(false);
  });

  it("is done before the photo screening: the moderation service only gets cleaned bytes", async () => {
    // Every upload route reads photos with checkPhoto (or readPhoto) before it screens them.
    const checked = checkPhoto(fixture("gps.jpg"), "photos");
    expect(hasSecret(checked.bytes)).toBe(false);

    const sent: { bytes: ArrayBuffer; type: string }[][] = [];
    const c = {
      env: {
        MODERATION: {
          checkPhotos: async (_id: string, photos: { bytes: ArrayBuffer; type: string }[]) => {
            sent.push(photos);
            return { ok: true };
          },
        },
      },
      get: () => ({ accountId: "acc-1" }),
    } as unknown as Parameters<typeof screenPhotos>[0];
    // Even raw bytes given straight to the screening are cleaned first.
    await screenPhotos(c, "message", [{ bytes: fixture("gps.jpg"), type: "image/jpeg" }, checked]);
    expect(sent).toHaveLength(1);
    for (const photo of sent[0]!) {
      expect(hasSecret(photo.bytes)).toBe(false);
      expect(hasGpsTag(photo.bytes)).toBe(false);
    }
  });

  describe("broken or hostile files end quickly: refused, never a loop", () => {
    const u32le = (n: number) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, n >>> 24];
    const u32be = (n: number) => [n >>> 24, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
    const webp = (riffSize: number, ...chunks: number[][]) =>
      Uint8Array.from([...ascii("RIFF"), ...u32le(riffSize), ...ascii("WEBP"), ...chunks.flat()]).buffer;
    const ascii = (t: string) => [...t].map((ch) => ch.charCodeAt(0));
    const chunk = (name: string, size: number, data: number[] = []) => [
      ...ascii(name),
      ...u32le(size),
      ...data,
    ];
    const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    const png = (...chunks: number[][]) => Uint8Array.from([...PNG_SIGNATURE, ...chunks.flat()]).buffer;
    const pngChunk = (name: string, length: number, data: number[] = []) => [
      ...u32be(length),
      ...ascii(name),
      ...data,
      0,
      0,
      0,
      0,
    ];

    it("WebP: chunk sizes of 0x80000000 and more, huge, truncated, past the RIFF end", () => {
      for (const size of [0x80000000, 0xfffffff0, 0xffffffff, 0x7fffffff, 1000]) {
        expect(() => stripPhotoMetadata(webp(4 + 8, chunk("VP8 ", size)), "image/webp")).toThrow();
      }
      // RIFF size larger than the file, or too small.
      expect(() => stripPhotoMetadata(webp(1000, chunk("VP8 ", 2, [1, 2])), "image/webp")).toThrow();
      expect(() => stripPhotoMetadata(webp(0, chunk("VP8 ", 2, [1, 2])), "image/webp")).toThrow();
      // A chunk header cut in half.
      expect(() => stripPhotoMetadata(webp(4 + 4, ascii("VP8 ")), "image/webp")).toThrow();
      // Zero-length chunks are fine (and make progress).
      const zero = new Uint8Array(
        stripPhotoMetadata(webp(4 + 16, chunk("VP8 ", 0), chunk("ABCD", 0)), "image/webp"),
      );
      expect(zero.length).toBe(28);
    });

    it("WebP: data after the RIFF end is dropped, not kept or counted", () => {
      const original = new Uint8Array(fixture("gps.webp"));
      const withTail = Uint8Array.from([...original, ...ascii("EXIFGPSTRAILER-after-the-end")]);
      const clean = new Uint8Array(stripPhotoMetadata(withTail.buffer, "image/webp"));
      expect(text(clean.buffer)).not.toContain("GPSTRAILER");
      expect(new DataView(clean.buffer).getUint32(4, true)).toBe(clean.length - 8);
    });

    it("PNG: huge and negative-looking lengths, truncated chunks, zero length, trailing data", () => {
      for (const length of [0x80000000, 0xffffffff, 0x7fffffff, 100]) {
        expect(() => stripPhotoMetadata(png(pngChunk("IHDR", length)), "image/png")).toThrow();
      }
      expect(() => stripPhotoMetadata(png([0, 0, 0]), "image/png")).toThrow();
      expect(() => stripPhotoMetadata(png(pngChunk("IHDR", 0)), "image/png")).toThrow(); // no IEND
      const clean = stripPhotoMetadata(
        png(pngChunk("abcd", 0), pngChunk("IEND", 0), ascii("tEXtGPSTRAILER")),
        "image/png",
      );
      expect(clean.byteLength).toBe(8 + 12 + 12);
    });

    it("JPEG: a JFXX thumbnail goes, and the JFIF thumbnail is removed", () => {
      const jfif = [0xff, 0xe0, 0, 16 + 6, ...ascii("JFIF\0"), 1, 1, 0, 0, 1, 0, 1, 1, 2, 7, 7, 7, 7, 7, 7];
      const jfxx = [0xff, 0xe0, 0, 2 + 9, ...ascii("JFXX\0"), 0x10, 0xaa, 0xbb, 0xcc];
      const jpeg = Uint8Array.from([0xff, 0xd8, ...jfif, ...jfxx, 0xff, 0xd9]).buffer;
      const clean = [...new Uint8Array(stripPhotoMetadata(jpeg, "image/jpeg"))];
      expect(clean).toEqual([
        0xff,
        0xd8,
        0xff,
        0xe0,
        0,
        16,
        ...ascii("JFIF\0"),
        1,
        1,
        0,
        0,
        1,
        0,
        1,
        0,
        0,
        0xff,
        0xd9,
      ]);
    });

    it("fuzz: thousands of damaged photos of all three kinds finish fast and never grow", () => {
      let seed = 12345;
      const random = () => {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        return seed / 0x7fffffff;
      };
      const started = Date.now();
      for (const [name, type] of [
        ["gps.jpg", "image/jpeg"],
        ["gps.png", "image/png"],
        ["gps.webp", "image/webp"],
      ] as const) {
        const original = new Uint8Array(fixture(name));
        for (let n = 0; n < 1500; n++) {
          const bytes = original.slice(
            0,
            n % 7 === 0 ? Math.floor(random() * original.length) : original.length,
          );
          // Damage a few bytes, often the size bytes near the start of a chunk.
          for (let k = 0; k < 1 + Math.floor(random() * 4); k++) {
            const at = 2 + Math.floor(random() * Math.max(1, bytes.length - 2));
            bytes[at] = random() < 0.5 ? 0xff : Math.floor(random() * 256);
          }
          try {
            const clean = stripPhotoMetadata(bytes.buffer, type);
            expect(clean.byteLength).toBeLessThanOrEqual(bytes.length + 64);
          } catch (error) {
            expect(error).toMatchObject({ status: 400 });
          }
        }
      }
      expect(Date.now() - started).toBeLessThan(10_000);
    });
  });
});
