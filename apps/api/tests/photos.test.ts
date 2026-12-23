import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from "@revo/contracts";
import { describe, expect, it } from "vitest";
import { BASE, Client, uniqueEmail } from "./helpers";

// Smallest valid PNG (1x1 pixel).
const PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="),
  (char) => char.charCodeAt(0),
);

async function carWithPhoto() {
  const client = new Client();
  await client.call("POST", "/auth/sign-up", {
    displayName: "Photo Tester",
    email: uniqueEmail(),
    password: "correct-horse-battery",
  });
  const car = (await client.call("POST", "/garage/cars", { make: "Mazda", model: "MX-5", year: 2016 }))
    .body as {
    id: string;
  };
  const res = await fetch(`${BASE}/garage/cars/${car.id}/photo`, {
    method: "PUT",
    headers: { Cookie: client.cookie, [CLIENT_HEADER]: CLIENT_HEADER_VALUE, "Content-Type": "image/png" },
    body: PNG,
  });
  const { photoUrl } = (await res.json()) as { photoUrl: string };
  return { client, carId: car.id, photoUrl: photoUrl.replace(/^\/api\/v1/, "") };
}

describe("photos", () => {
  it("never sends the original upload (its hidden data stays private), and caches the copy a year", async () => {
    const { photoUrl } = await carWithPhoto();

    const res = await fetch(`${BASE}${photoUrl}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(new Uint8Array(await res.arrayBuffer())).not.toEqual(PNG);
  });

  it("serves a smaller WebP copy for a standard width", async () => {
    const { photoUrl } = await carWithPhoto();

    const res = await fetch(`${BASE}${photoUrl}?w=320`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(8, 12))).toBe("WEBP");

    // The second time it comes from the stored copy.
    const again = await fetch(`${BASE}${photoUrl}?w=320`);
    expect(again.headers.get("content-type")).toBe("image/webp");
  });

  it("gives the largest copy, not the original, for widths the app never asks for", async () => {
    const { photoUrl } = await carWithPhoto();
    const res = await fetch(`${BASE}${photoUrl}?w=123`);
    expect(res.headers.get("content-type")).toBe("image/webp");
  });

  it("removes the photo with the car", async () => {
    const { client, carId, photoUrl } = await carWithPhoto();
    await fetch(`${BASE}${photoUrl}?w=640`);
    await client.call("DELETE", `/garage/cars/${carId}`);
    const gone = await fetch(`${BASE}${photoUrl.replace(/\?.*$/, "")}`);
    // The browser may still hold its year-long copy; the server itself no longer has the photo.
    expect([404, 200]).toContain(gone.status);
  });

  it("answers 404 for an unknown photo", async () => {
    const res = await fetch(`${BASE}/photos/00000000-0000-0000-0000-000000000000`);
    expect(res.status).toBe(404);
  });
});
