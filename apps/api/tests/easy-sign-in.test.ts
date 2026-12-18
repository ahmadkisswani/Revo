import { readFileSync } from "node:fs";
import { SignJWT, importJWK, type JWK } from "jose";
import { describe, expect, it } from "vitest";
import { TEST_FIREBASE_PROJECT, TEST_KEY_FILE } from "./global-setup";
import { BASE, Client, uniqueEmail } from "./helpers";

const ISSUER = `https://securetoken.google.com/${TEST_FIREBASE_PROJECT}`;

/** Signs a token shaped like a Firebase ID token with the test key the Worker trusts locally. */
async function googleToken(
  claims: Record<string, unknown> = {},
  options: { issuer?: string; audience?: string; expiresIn?: string | number } = {},
) {
  const jwk = JSON.parse(readFileSync(TEST_KEY_FILE, "utf8")) as JWK;
  const key = await importJWK(jwk, "RS256");
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    email: uniqueEmail(),
    email_verified: true,
    name: "Hala Google",
    auth_time: now,
    firebase: { sign_in_provider: "google.com" },
    ...claims,
  })
    .setProtectedHeader({ alg: "RS256", kid: jwk.kid! })
    .setIssuer(options.issuer ?? ISSUER)
    .setAudience(options.audience ?? TEST_FIREBASE_PROJECT)
    .setSubject((claims.sub as string) ?? `google-${crypto.randomUUID()}`)
    .setIssuedAt(now)
    .setExpirationTime(options.expiresIn ?? "1h")
    .sign(key);
}

describe("sign-in settings", () => {
  it("tells the app how to start Google sign-in", async () => {
    const res = await fetch(`${BASE}/auth/config`);
    expect(res.headers.get("cache-control")).toContain("max-age=300");
    expect(((await res.json()) as { google: { projectId: string } }).google.projectId).toBe(
      TEST_FIREBASE_PROJECT,
    );
  });
});

describe("Google sign-in", () => {
  it("creates an account the first time and signs in to it after that", async () => {
    const sub = `google-${crypto.randomUUID()}`;
    const email = uniqueEmail();

    const first = await new Client().call("POST", "/auth/google", {
      idToken: await googleToken({ sub, email }),
    });
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ email, displayName: "Hala Google" });

    const again = new Client();
    const second = await again.call("POST", "/auth/google", { idToken: await googleToken({ sub, email }) });
    expect(second.status).toBe(200);
    expect(second.body.id).toBe(first.body.id);
    expect((await again.call("GET", "/auth/session")).body.id).toBe(first.body.id);
  });

  it("never takes over an existing account with the same email", async () => {
    const email = uniqueEmail();
    const original = new Client();
    await original.call("POST", "/auth/sign-up", {
      displayName: "Same Email",
      email,
      password: "correct-horse-battery",
    });

    const res = await new Client().call("POST", "/auth/google", { idToken: await googleToken({ email }) });
    expect(res.status).toBe(409);
    expect(res.body.fields).toEqual({ google: "google.accountExists" });

    // The owner keeps their session and password.
    expect((await original.call("GET", "/auth/session")).status).toBe(200);
    const password = await new Client().call("POST", "/auth/sign-in", {
      email,
      password: "correct-horse-battery",
    });
    expect(password.status).toBe(200);
  });

  it("lets a signed-in person connect Google, then sign in with it", async () => {
    const email = uniqueEmail();
    const sub = `google-${crypto.randomUUID()}`;
    const owner = new Client();
    const signUp = await owner.call("POST", "/auth/sign-up", {
      displayName: "Connector",
      email,
      password: "correct-horse-battery",
    });

    expect((await owner.call("GET", "/auth/google")).body).toEqual({ google: null });
    const linked = await owner.call("POST", "/auth/google/link", {
      idToken: await googleToken({ sub, email }),
    });
    expect(linked.status).toBe(200);
    expect((await owner.call("GET", "/auth/google")).body).toEqual({ google: { email } });

    const viaGoogle = await new Client().call("POST", "/auth/google", {
      idToken: await googleToken({ sub, email }),
    });
    expect(viaGoogle.body.id).toBe(signUp.body.id);
    // The password still works too.
    expect(
      (await new Client().call("POST", "/auth/sign-in", { email, password: "correct-horse-battery" })).status,
    ).toBe(200);
  });

  it("refuses to connect a Google account that belongs to someone else", async () => {
    const sub = `google-${crypto.randomUUID()}`;
    await new Client().call("POST", "/auth/google", { idToken: await googleToken({ sub }) });

    const other = new Client();
    await other.call("POST", "/auth/sign-up", {
      displayName: "Other",
      email: uniqueEmail(),
      password: "correct-horse-battery",
    });
    const res = await other.call("POST", "/auth/google/link", { idToken: await googleToken({ sub }) });
    expect(res.status).toBe(409);
    expect(res.body.fields).toEqual({ google: "google.linkedElsewhere" });
  });

  it("needs a session to connect Google", async () => {
    const res = await new Client().call("POST", "/auth/google/link", { idToken: await googleToken() });
    expect(res.status).toBe(401);
  });

  it.each([
    ["a token for another app", { audience: "someone-else" }, {}],
    ["a token from another issuer", { issuer: "https://securetoken.google.com/someone-else" }, {}],
    ["an expired token", { expiresIn: Math.floor(Date.now() / 1000) - 10 }, {}],
    ["a sign-in that was not through Google", {}, { firebase: { sign_in_provider: "password" } }],
  ])("refuses %s", async (_name, options, claims) => {
    const res = await new Client().call("POST", "/auth/google", {
      idToken: await googleToken(claims, options),
    });
    expect(res.status).toBe(400);
    expect(res.body.fields).toEqual({ google: "google.failed" });
  });

  it("refuses an email Google has not verified", async () => {
    const res = await new Client().call("POST", "/auth/google", {
      idToken: await googleToken({ email_verified: false }),
    });
    expect(res.body.fields).toEqual({ google: "google.emailNotVerified" });
  });

  it("refuses a token that is not signed by a trusted key", async () => {
    const token = await googleToken();
    const [header, payload] = token.split(".");
    const res = await new Client().call("POST", "/auth/google", {
      idToken: `${header}.${payload}.forged-signature-here`,
    });
    expect(res.body.fields).toEqual({ google: "google.failed" });
  });
});

describe("passkeys", () => {
  it("gives sign-in options with a fresh challenge and no email needed", async () => {
    const client = new Client();
    const res = await client.call("POST", "/auth/passkeys/sign-in/options");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ rpId: "127.0.0.1", userVerification: "required" });
    expect(res.body.challenge.length).toBeGreaterThan(20);
    expect(client.cookie).toContain("revo_passkey=");
  });

  it("uses each challenge once", async () => {
    const client = new Client();
    await client.call("POST", "/auth/passkeys/sign-in/options");
    const fake = { id: "AAAA", rawId: "AAAA", type: "public-key", response: {}, clientExtensionResults: {} };

    const first = await client.call("POST", "/auth/passkeys/sign-in/verify", { response: fake });
    expect(first.body.fields).toEqual({ passkey: "passkey.unknown" });

    // The first try used the challenge up, so a second try with the same one fails.
    const second = await client.call("POST", "/auth/passkeys/sign-in/verify", { response: fake });
    expect(second.body.fields).toEqual({ passkey: "passkey.expired" });
  });

  it("refuses a sign-in with no challenge at all", async () => {
    const fake = { id: "AAAA", rawId: "AAAA", type: "public-key", response: {} };
    const res = await new Client().call("POST", "/auth/passkeys/sign-in/verify", { response: fake });
    expect(res.body.fields).toEqual({ passkey: "passkey.expired" });
  });

  it("only lets signed-in people add, list or remove passkeys, and only their own", async () => {
    const guest = new Client();
    expect((await guest.call("POST", "/auth/passkeys/register/options")).status).toBe(401);
    expect((await guest.call("GET", "/auth/passkeys")).status).toBe(401);

    const driver = new Client();
    await driver.call("POST", "/auth/sign-up", {
      displayName: "Passkey Owner",
      email: uniqueEmail(),
      password: "correct-horse-battery",
    });
    const options = await driver.call("POST", "/auth/passkeys/register/options");
    expect(options.body).toMatchObject({
      rp: { name: "Revo", id: "127.0.0.1" },
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
    });
    expect((await driver.call("GET", "/auth/passkeys")).body).toEqual([]);
    expect((await driver.call("DELETE", "/auth/passkeys/someone-elses-key")).status).toBe(404);
  });
});
