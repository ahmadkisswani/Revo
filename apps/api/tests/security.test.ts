import { describe, expect, it } from "vitest";
import { BASE, Client, eventually, uniqueEmail } from "./helpers";
import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from "@revo/contracts";

async function person(name: string) {
  const client = new Client();
  const res = await client.call("POST", "/auth/sign-up", {
    displayName: name,
    email: uniqueEmail(),
    password: "correct-horse-battery",
  });
  expect(res.status).toBe(201);
  await eventually(async () => ((await client.call("GET", "/people/me")).status === 200 ? true : undefined));
  return { client, id: res.body.id as string };
}

describe("a blocked person can't reach the blocker's posts another way", () => {
  it("can't like, read comments of, or like comments on the blocker's post", async () => {
    const lina = await person("Lina Safe");
    const troll = await person("Troll Sneaky");
    const post = await lina.client.call("POST", "/posts", { body: "My E30 restoration" });
    const comment = await lina.client.call("POST", `/posts/${post.body.id}/comments`, { body: "Day one" });
    await lina.client.call("PUT", `/people/id/${troll.id}/block`);
    // Blocks reach the posts module through an event.
    await eventually(async () =>
      (await troll.client.call("GET", `/posts/${post.body.id}`)).status === 404 ? true : undefined,
    );

    expect((await troll.client.call("PUT", `/posts/${post.body.id}/like`)).status).toBe(404);
    expect((await troll.client.call("GET", `/posts/${post.body.id}/comments`)).status).toBe(404);
    expect(
      (await troll.client.call("PUT", `/posts/${post.body.id}/comments/${comment.body.id}/like`)).status,
    ).toBe(404);
    // Nothing reached Lina.
    expect((await lina.client.call("GET", `/posts/${post.body.id}`)).body.likeCount).toBe(0);
  });
});

describe("request checks", () => {
  it("refuses a write with a broken Origin with 403, not a server error", async () => {
    const response = await fetch(`${BASE}/auth/sign-in`, {
      method: "POST",
      headers: { "Content-Type": "application/json", [CLIENT_HEADER]: CLIENT_HEADER_VALUE, Origin: "null" },
      body: JSON.stringify({ email: "a@b.co", password: "x".repeat(12) }),
    });
    expect(response.status).toBe(403);
  });
});

describe("page security reports (ADR 0036)", () => {
  it("takes a CSP report from the browser without a session or our client header", async () => {
    const res = await fetch(`${BASE}/csp-report`, {
      method: "POST",
      headers: { "Content-Type": "application/csp-report" },
      body: JSON.stringify({
        "csp-report": {
          "document-uri": "https://revo.example/home?x=1",
          "effective-directive": "script-src-elem",
          "blocked-uri": "https://evil.example/x.js",
        },
      }),
    });
    expect(res.status).toBe(204);
    // Anything that isn't a report is ignored, not an error.
    expect((await fetch(`${BASE}/csp-report`, { method: "POST", body: "nonsense" })).status).toBe(204);
  });
});
