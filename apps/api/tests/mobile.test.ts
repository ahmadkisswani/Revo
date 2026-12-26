import { describe, expect, it } from "vitest";
import { BASE, uniqueEmail } from "./helpers";

const json = { "Content-Type": "application/json" };

describe("mobile apps: sign-in tokens instead of cookies", () => {
  it("gets tokens, uses the access token without cookies or the web header, and signs out", async () => {
    const signUp = await fetch(`${BASE}/auth/sign-up`, {
      method: "POST",
      headers: {
        ...json,
        "X-Revo-Client": "web",
        "X-Revo-Session": "token",
        "X-Revo-Device-Id": "phone-12345678",
      },
      body: JSON.stringify({
        displayName: "Phone User",
        email: uniqueEmail(),
        password: "correct-horse-battery",
      }),
    });
    expect(signUp.status).toBe(201);
    const token = ((await signUp.json()) as { tokens: { accessToken: string } }).tokens.accessToken;
    expect(token).toBeTruthy();
    expect(signUp.headers.get("Set-Cookie") ?? "").not.toContain("revo_session");

    const auth = { Authorization: `Bearer ${token}` };
    const me = await fetch(`${BASE}/auth/session`, { headers: auth });
    expect(me.status).toBe(200);

    // A phone app sends no browser header: a token can't be sent by another website, so no CSRF check.
    expect((await fetch(`${BASE}/auth/sign-out`, { method: "POST", headers: auth })).status).toBe(204);
    expect((await fetch(`${BASE}/auth/session`, { headers: auth })).status).toBe(401);
  });

  it("refuses a made-up token", async () => {
    expect((await fetch(`${BASE}/auth/session`, { headers: { Authorization: "Bearer nope" } })).status).toBe(
      401,
    );
  });

  it("lists every endpoint for app developers", async () => {
    const doc = (await (await fetch(`${BASE}/openapi.json`)).json()) as {
      openapi: string;
      paths: Record<string, object>;
    };
    expect(doc.openapi).toMatch(/^3\./);
    expect(doc.paths["/api/v1/posts/feed"]).toHaveProperty("get");
    expect(doc.paths["/api/v1/auth/sign-in"]).toHaveProperty("post");
  });

  it("shows the Swagger page", async () => {
    const page = await fetch(`${BASE}/docs`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("swagger-ui-bundle.js");
    expect(page.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
  });
});
