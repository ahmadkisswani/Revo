import { describe, expect, it } from "vitest";
import { photoAtWidth, photoStore } from "../src/lib/photos";

/** A tiny in-memory stand-in for an R2 bucket. */
function bucket() {
  const items = new Map<string, ArrayBuffer>();
  return {
    items,
    async put(key: string, value: ArrayBuffer) {
      items.set(key, value);
    },
    async get(key: string) {
      const value = items.get(key);
      return value
        ? {
            body: new Response(value).body,
            arrayBuffer: async () => value,
            httpMetadata: { contentType: "image/jpeg" },
          }
        : null;
    },
    async delete(keys: string | string[]) {
      for (const key of [keys].flat()) items.delete(key);
    },
  } as unknown as R2Bucket & { items: Map<string, ArrayBuffer> };
}

const images = {
  input: () => ({
    transform: () => ({ output: async () => ({ response: () => new Response(new Uint8Array([9, 9])) }) }),
  }),
} as unknown as ImagesBinding;
const kv = { get: async () => null, delete: async () => undefined } as unknown as KVNamespace;

describe("photo buckets", () => {
  it("keeps originals private and puts resized copies in the public bucket", async () => {
    const privateBucket = bucket();
    const publicBucket = bucket();
    const env = { PHOTOS_R2: privateBucket, PHOTOS_PUBLIC_R2: publicBucket, PHOTOS: kv, IMAGES: images };
    const id = await photoStore(env).put(new Uint8Array([1, 2, 3]).buffer, "image/jpeg");
    const pending: Promise<unknown>[] = [];
    await photoAtWidth(env, id, 640, (work) => pending.push(work));
    await Promise.all(pending);

    expect([...privateBucket.items.keys()]).toEqual([`photos/${id}`]);
    expect([...publicBucket.items.keys()]).toEqual([`variants/${id}/640.webp`]);

    await photoStore(env).delete(id);
    expect(privateBucket.items.size + publicBucket.items.size).toBe(0);
  });
});
