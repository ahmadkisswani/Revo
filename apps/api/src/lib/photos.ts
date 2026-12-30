import { MAX_PHOTO_BYTES } from "@revo/contracts";
import { newId } from "./crypto";
import { ApiError } from "./errors";
import { stripPhotoMetadata } from "./photo-metadata";

export type PhotoType = "image/jpeg" | "image/png" | "image/webp";

/** Where photos live. New photos go to R2; older ones are still read from KV. See ADR 0009. */
export interface PhotoStore {
  put(bytes: ArrayBuffer, type: PhotoType): Promise<string>;
  get(id: string): Promise<{ bytes: ArrayBuffer; type: string } | null>;
  delete(id: string): Promise<void>;
}

export function kvPhotoStore(kv: KVNamespace): PhotoStore {
  return {
    async put(bytes, type) {
      const id = newId();
      await kv.put(`photo:${id}`, stripPhotoMetadata(bytes, type), { metadata: { type } });
      return id;
    },
    async get(id) {
      const { value, metadata } = await kv.getWithMetadata<{ type: string }>(`photo:${id}`, "arrayBuffer");
      return value ? { bytes: value, type: metadata?.type ?? "application/octet-stream" } : null;
    },
    async delete(id) {
      await kv.delete(`photo:${id}`);
    },
  };
}

/**
 * The width to serve for a request. With resizing available, the original upload is never sent:
 * a re-made copy drops hidden data such as the GPS place a phone photo was taken.
 * Without resizing (local development), no width means the original.
 */
export function servedWidth(requested: string | undefined, canResize: boolean): number | null {
  const width = Number(requested);
  if ((PHOTO_WIDTHS as readonly number[]).includes(width)) return width;
  return canResize ? Math.max(...PHOTO_WIDTHS) : null;
}

/** Widths the app asks for. Anything else gets the original, so nobody can force endless resizes. */
export const PHOTO_WIDTHS = [320, 640, 960, 1600] as const;

/**
 * How long a resized copy may be kept by browsers and Cloudflare's edge when it is loaded from the
 * photo domain (PHOTO_CDN_URL). One day, so a deleted photo stops showing within a day.
 */
export const VARIANT_CACHE = "public, max-age=86400";

/** The photo domain, without a trailing slash, or null when photos come through the Worker. */
export function photoCdnUrl(env: { PHOTO_CDN_URL?: string }): string | null {
  const url = env.PHOTO_CDN_URL?.trim().replace(/\/+$/, "");
  return url && url.startsWith("https://") ? url : null;
}

/**
 * Where resized copies live: the public photo bucket when there is one (ADR 0028), so the photo
 * domain only ever serves resized copies, never originals (which can carry GPS location).
 */
export const variantBucket = (env: { PHOTOS_R2: R2Bucket; PHOTOS_PUBLIC_R2?: R2Bucket }) =>
  env.PHOTOS_PUBLIC_R2 ?? env.PHOTOS_R2;

const originalKey = (id: string) => `photos/${id}`;
const variantKey = (id: string, width: number) => `variants/${id}/${width}.webp`;

/**
 * R2 first, KV for photos uploaded before R2 was turned on. Deleting removes both, plus any
 * resized copies.
 */
export function photoStore(env: {
  PHOTOS_R2: R2Bucket;
  PHOTOS_PUBLIC_R2?: R2Bucket;
  PHOTOS: KVNamespace;
}): PhotoStore {
  const legacy = kvPhotoStore(env.PHOTOS);
  return {
    async put(bytes, type) {
      const id = newId();
      // No GPS place or other hidden data is ever kept, whichever app sent the photo (ADR 0076).
      await env.PHOTOS_R2.put(originalKey(id), stripPhotoMetadata(bytes, type), {
        httpMetadata: { contentType: type },
      });
      return id;
    },
    async get(id) {
      const object = await env.PHOTOS_R2.get(originalKey(id));
      if (object) {
        return {
          bytes: await object.arrayBuffer(),
          type: object.httpMetadata?.contentType ?? "application/octet-stream",
        };
      }
      return legacy.get(id);
    },
    async delete(id) {
      const copies = PHOTO_WIDTHS.map((width) => variantKey(id, width));
      await Promise.all([
        env.PHOTOS_R2.delete([originalKey(id), ...copies]),
        env.PHOTOS_PUBLIC_R2?.delete(copies),
        legacy.delete(id),
      ]);
    },
  };
}

/**
 * A photo at one of the standard widths, as WebP. Made once with Cloudflare Images and kept in R2,
 * so each photo and size is resized at most once. If resizing fails, "unavailable" (try again),
 * never the original. Only local development without the Images binding gets the original.
 */
export async function photoAtWidth(
  env: { PHOTOS_R2: R2Bucket; PHOTOS_PUBLIC_R2?: R2Bucket; PHOTOS: KVNamespace; IMAGES?: ImagesBinding },
  id: string,
  width: number,
  background: (work: Promise<unknown>) => void,
): Promise<{ body: ArrayBuffer | ReadableStream; type: string } | "unavailable" | null> {
  const stored = await variantBucket(env).get(variantKey(id, width));
  if (stored) return { body: stored.body, type: "image/webp" };

  const original = await photoStore(env).get(id);
  if (!original) return null;
  if (!env.IMAGES) return { body: original.bytes, type: original.type };
  try {
    const result = await env.IMAGES.input(new Blob([original.bytes]).stream())
      .transform({ width, fit: "scale-down" })
      .output({ format: "image/webp", quality: 80 });
    const resized = result.response();
    const bytes = await resized.arrayBuffer();
    background(
      variantBucket(env).put(variantKey(id, width), bytes, {
        httpMetadata: { contentType: "image/webp", cacheControl: VARIANT_CACHE },
      }),
    );
    return { body: bytes, type: "image/webp" };
  } catch (error) {
    console.error(
      JSON.stringify({
        level: "warn",
        message: "photo resize failed",
        photoId: id,
        width,
        error: String(error),
      }),
    );
    // Never the original instead: it can carry the GPS place it was taken (security review).
    // The app shows "Tap to retry" and asks again.
    return "unavailable";
  }
}

/**
 * Trusts the file's own bytes, not the Content-Type a client sends: a renamed HTML or SVG
 * file cannot be stored as a "photo" and served back from our origin.
 */
export function detectPhotoType(bytes: ArrayBuffer): PhotoType | null {
  const b = new Uint8Array(bytes.slice(0, 12));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  const riff = String.fromCharCode(...b.slice(0, 4));
  const webp = String.fromCharCode(...b.slice(8, 12));
  if (riff === "RIFF" && webp === "WEBP") return "image/webp";
  return null;
}

/** The same size and type rules for every photo, whichever way it arrives. */
export function checkPhoto(bytes: ArrayBuffer, field = "photo"): { bytes: ArrayBuffer; type: PhotoType } {
  if (bytes.byteLength > MAX_PHOTO_BYTES) throw ApiError.validation({ [field]: "photo.tooBig" });
  const type = detectPhotoType(bytes);
  if (!type) throw ApiError.validation({ [field]: "photo.type" });
  // Cleaned here, first: the photo screening (OpenAI, Llama Guard) never gets the GPS place
  // or other hidden data either, only the cleaned bytes that are also stored (ADR 0076).
  return { bytes: stripPhotoMetadata(bytes, type), type };
}

export async function readPhoto(request: Request): Promise<{ bytes: ArrayBuffer; type: PhotoType }> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_PHOTO_BYTES) throw ApiError.validation({ photo: "photo.tooBig" });
  return checkPhoto(await request.arrayBuffer());
}
