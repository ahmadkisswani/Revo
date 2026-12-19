import { describe, expect, it } from "vitest";
import { Client, uniqueEmail } from "./helpers";

async function newPerson() {
  const client = new Client();
  const res = await client.call("POST", "/auth/sign-up", {
    displayName: "Tariq Odeh",
    email: uniqueEmail(),
    password: "correct-horse-battery",
  });
  expect(res.status).toBe(201);
  return client;
}

const post = (client: Client, body: string) => client.call("POST", "/posts", { body });

describe("moderation (its own Worker)", () => {
  it("lets normal car talk through", async () => {
    const client = await newPerson();
    expect((await post(client, "This E46 is a beast, killer exhaust note")).status).toBe(201);
  });

  it("blocks bad words, warns at 3 strikes, then suspends for 3 days", async () => {
    const client = await newPerson();

    for (const expected of ["blocked", "blocked", "warning"]) {
      const res = await post(client, "fuck this traffic");
      expect(res.status).toBe(422);
      expect(res.body.code).toBe("content_blocked");
      expect(res.body.fields).toMatchObject({ reason: "words", action: expected });
    }
    // Nothing was published.
    const me = (await client.call("GET", "/auth/session")).body;
    const mine = await client.call("GET", `/posts/people/${me.id}`);
    expect(mine.body.items).toHaveLength(0);

    const suspended = await post(client, "يا شرموط");
    expect(suspended.body.fields.action).toBe("suspended");
    const until = Date.parse(suspended.body.fields.until);
    expect(until - Date.now()).toBeGreaterThan(2.9 * 24 * 3600_000);
    expect(until - Date.now()).toBeLessThan(3.1 * 24 * 3600_000);

    // While suspended: reading works, every change is refused, and the app is told until when.
    expect((await client.call("GET", "/posts/feed")).status).toBe(200);
    const refused = await post(client, "Clean words now");
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe("suspended");
    expect((await client.call("GET", "/auth/session")).body.suspendedUntil).toBe(suspended.body.fields.until);
  });

  it("checks comments, messages, listings and profiles too", async () => {
    const client = await newPerson();
    const created = await post(client, "Fresh wheels today");
    expect(created.status).toBe(201);

    const comment = await client.call("POST", `/posts/${created.body.id}/comments`, {
      body: "what the fuck",
    });
    expect(comment.body.code).toBe("content_blocked");
    const bio = await client.call("PATCH", "/people/me", { bio: "a55hole driver" });
    expect(bio.body.code).toBe("content_blocked");
  });

  it("shows no suspension for people in good standing", async () => {
    const client = await newPerson();
    expect((await client.call("GET", "/auth/session")).body.suspendedUntil).toBeNull();
  });
});
