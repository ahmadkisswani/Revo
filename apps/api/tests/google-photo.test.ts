import { readFileSync } from "node:fs";
import { SignJWT, importJWK, type JWK } from "jose";
import { describe, expect, it } from "vitest";
import { FAKE_GIPHY_PORT, TEST_FIREBASE_PROJECT, TEST_KEY_FILE } from "./global-setup";
import { BASE, Client, eventually, uniqueEmail } from "./helpers";

// The fake server stands in for Google's photo host, so tests never call Google.
const FAKE_PHOTO = `http://127.0.0.1:${FAKE_GIPHY_PORT}/google-photo.png=s96-c`;

async function googleToken(claims: Record<string, unknown>) {
  const jwk = JSON.parse(readFileSync(TEST_KEY_FILE, "utf8")) as JWK;
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    email: uniqueEmail(),
    email_verified: true,
    name: "Photo Person",
    auth_time: now,
    firebase: { sign_in_provider: "google.com" },
    ...claims,
  })
    .setProtectedHeader({ alg: "RS256", kid: jwk.kid! })
    .setIssuer(`https://securetoken.google.com/${TEST_FIREBASE_PROJECT}`)
    .setAudience(TEST_FIREBASE_PROJECT)
    .setSubject(`google-${crypto.randomUUID()}`)
    .setIssuedAt(now)
    .setExpirationTime("1h")
    .sign(await importJWK(jwk, "RS256"));
}

async function googleUser(picture?: string) {
  const client = new Client();
  const res = await client.call("POST", "/auth/google", {
    idToken: await googleToken(picture ? { picture } : {}),
  });
  expect(res.status).toBeLessThan(300);
  await eventually(async () => ((await client.call("GET", "/people/me")).status === 200 ? true : undefined));
  return client;
}

describe("Google photo", () => {
  it("is offered, previewed, and used only when the person says so", async () => {
    const client = await googleUser(FAKE_PHOTO);
    // Not applied by itself.
    expect((await client.call("GET", "/people/me")).body.avatarUrl).toBeNull();
    const offer = await client.call("GET", "/people/me/google-photo");
    expect(offer.body).toEqual({ available: true });
    const preview = await fetch(`${BASE}/people/me/google-photo/image`, {
      headers: { Cookie: client.cookie, "X-Revo-Client": "web" },
    });
    expect(preview.status).toBe(200);
    expect(preview.headers.get("content-type")).toBe("image/png");

    const used = await client.call("POST", "/people/me/avatar/google");
    expect(used.status).toBe(200);
    expect(used.body.avatarUrl).toBeTruthy();
  });

  it("has nothing to offer without a Google photo", async () => {
    const client = await googleUser();
    expect((await client.call("GET", "/people/me/google-photo")).body).toEqual({ available: false });
    expect((await client.call("POST", "/people/me/avatar/google")).status).toBe(404);
  });

  it("ignores a photo address that isn't Google's", async () => {
    const client = await googleUser("https://evil.example.com/me.png");
    expect((await client.call("GET", "/people/me/google-photo")).body).toEqual({ available: false });
  });
});
