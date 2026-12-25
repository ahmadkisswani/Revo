import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from "@revo/contracts";
import { describe, expect, it } from "vitest";
import { BASE, Client, eventually, uniqueEmail } from "./helpers";

async function person(name: string) {
  const client = new Client();
  const email = uniqueEmail();
  const res = await client.call("POST", "/auth/sign-up", {
    displayName: name,
    email,
    password: "correct-horse-battery",
  });
  await eventually(async () => ((await client.call("GET", "/people/me")).status === 200 ? true : undefined));
  return { client, id: res.body.id as string, email };
}

describe("download my data", () => {
  it("gives a file with what you created and what Revo keeps about you, and no secrets", async () => {
    const me = await person("Export Me");
    const friend = await person("Export Friend");
    await me.client.call("PUT", "/people/me/details", { city: "Irbid", birthYear: 1991 });
    const form = new FormData();
    form.set("body", "My first post #E46");
    await fetch(`${BASE}/posts`, {
      method: "POST",
      headers: { Cookie: me.client.cookie, [CLIENT_HEADER]: CLIENT_HEADER_VALUE },
      body: form,
    });
    await me.client.call("PUT", `/people/id/${friend.id}/follow`);

    const res = await fetch(`${BASE}/people/me/export`, { headers: { Cookie: me.client.cookie } });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toMatch(
      /attachment; filename="revo-data-\d{4}-\d{2}-\d{2}\.json"/,
    );
    const text = await res.text();
    const data = JSON.parse(text);
    expect(data.account).toMatchObject({ id: me.id, email: me.email });
    expect(data.aboutYou).toMatchObject({ city: "Irbid", birth_year: 1991 });
    expect(data.posts.map((p: { body: string }) => p.body)).toContain("My first post #E46");
    expect(data.following.map((f: { followee_id: string }) => f.followee_id)).toContain(friend.id);
    // Never secrets.
    expect(text).not.toMatch(/password_hash|token_hash|public_key|\$argon|\$pbkdf2/i);
  });

  it("only ever gives your own data", async () => {
    const a = await person("Export A");
    const res = await fetch(`${BASE}/people/me/export`, { headers: { Cookie: a.client.cookie } });
    const data = JSON.parse(await res.text());
    expect(data.account.id).toBe(a.id);
    expect((await new Client().call("GET", "/people/me/export")).status).toBe(401);
  });

  it("keeps the same sections in the same order, each module giving its own part (ADR 0057)", async () => {
    const a = await person("Export Shape");
    const data = JSON.parse(
      await (await fetch(`${BASE}/people/me/export`, { headers: { Cookie: a.client.cookie } })).text(),
    );
    expect(Object.keys(data)).toEqual([
      "about",
      "exportedAt",
      "account",
      "signInMethods",
      "passkeys",
      "sessions",
      "profile",
      "aboutYou",
      "following",
      "followers",
      "blocked",
      "publicLinks",
      "cars",
      "posts",
      "comments",
      "likes",
      "listings",
      "marketMessages",
      "chatMessages",
      "groupsOwned",
      "groupMemberships",
      "activeDays",
    ]);
    expect(Object.keys(data.account)).toEqual([
      "id",
      "email",
      "username",
      "display_name",
      "email_verified",
      "created_at",
    ]);
    expect(data.sessions.length).toBeGreaterThan(0);
    expect(Object.keys(data.sessions[0])).toEqual([
      "created_at",
      "last_seen_at",
      "expires_at",
      "revoked_at",
      "user_agent",
    ]);
    expect(data.profile.id).toBe(a.id);
    expect(data.activeDays.length).toBeGreaterThan(0);
  });
});
