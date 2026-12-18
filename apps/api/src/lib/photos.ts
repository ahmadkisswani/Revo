import { MAX_PHOTO_BYTES } from "@revo/contracts";
import { newId } from "./crypto";
import { ApiError } from "./errors";

export type PhotoType = "image/jpeg" | "image/png" | "image/webp";

/**
 * Where photos live. Today Workers KV (R2 is not enabled on the account yet); swapping to R2
 * means a second implementation of this interface, nothing else changes. See ADR 0005.
 */
export interface PhotoStore {
  put(bytes: ArrayBuffer, type: PhotoType): Promise<string>;
  get(id: string): Promise<{ bytes: ArrayBuffer; type: string } | null>;
  delete(id: string): Promise<void>;
}

export function kvPhotoStore(kv: KVNamespace): PhotoStore {
  return {
    async put(bytes, type) {
      const id = newId();
      await kv.put(`photo:${id}`, bytes, { metadata: { type } });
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
  return { bytes, type };
}

export async function readPhoto(request: Request): Promise<{ bytes: ArrayBuffer; type: PhotoType }> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_PHOTO_BYTES) throw ApiError.validation({ photo: "photo.tooBig" });
  return checkPhoto(await request.arrayBuffer());
}
