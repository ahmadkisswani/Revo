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
});
