import { describe, expect, it } from "vitest";
import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from "@revo/contracts";
import { BASE, Client, eventually, uniqueEmail } from "./helpers";

async function person(name: string) {
  const client = new Client();
  const res = await client.call("POST", "/auth/sign-up", {
    displayName: name,
    email: uniqueEmail(),
    password: "correct-horse-battery",
  });
  const id = (res.body as { id: string }).id;
  // The profile is made from the user.registered event.
  await eventually(async () => (await client.call("GET", "/people/me")).status === 200 || undefined);
  return { client, id };
}

describe("following", () => {
  it("follows and unfollows, with counts on both profiles, and doing it twice changes nothing", async () => {
    const rami = await person("Rami");
    const dana = await person("Dana");

    const first = await rami.client.call("PUT", `/people/id/${dana.id}/follow`);
    const again = await rami.client.call("PUT", `/people/id/${dana.id}/follow`);
    expect(first.body).toEqual({ followersCount: 1, followedByMe: true });
    expect(again.body).toEqual({ followersCount: 1, followedByMe: true });

    expect((await rami.client.call("GET", `/people/id/${dana.id}`)).body).toMatchObject({
      displayName: "Dana",
      followersCount: 1,
      followingCount: 0,
      followedByMe: true,
    });
    expect((await dana.client.call("GET", `/people/id/${rami.id}`)).body).toMatchObject({
      followingCount: 1,
      followedByMe: false,
    });

    const followers = await dana.client.call("GET", `/people/id/${dana.id}/followers`);
    expect(followers.body.items).toEqual([
      { id: rami.id, username: expect.any(String), displayName: "Rami" },
    ]);
    const following = await dana.client.call("GET", `/people/id/${rami.id}/following`);
    expect(following.body.items.map((p: { id: string }) => p.id)).toEqual([dana.id]);

    const off = await rami.client.call("DELETE", `/people/id/${dana.id}/follow`);
    expect(off.body).toEqual({ followersCount: 0, followedByMe: false });
    expect((await rami.client.call("DELETE", `/people/id/${dana.id}/follow`)).body.followersCount).toBe(0);
    expect((await dana.client.call("GET", `/people/id/${rami.id}`)).body).toMatchObject({
      followersCount: 0,
      followingCount: 0,
    });
  });

  it("cannot follow yourself or someone who does not exist", async () => {
    const lina = await person("Lina");
    const self = await lina.client.call("PUT", `/people/id/${lina.id}/follow`);
    expect(self.status).toBe(400);
    expect(self.body.fields).toEqual({ person: "follow.self" });
    expect(
      (await lina.client.call("PUT", "/people/id/00000000-0000-0000-0000-000000000000/follow")).status,
    ).toBe(404);
  });

  it("shows only followed people (and me) in the Following feed", async () => {
    const me = await person("Me");
    const followed = await person("Followed");
    const stranger = await person("Stranger");
    const tag = `follow-${Date.now()}`;
    await followed.client.call("POST", "/posts", { body: `${tag} from followed` });
    await stranger.client.call("POST", "/posts", { body: `${tag} from stranger` });
    await me.client.call("POST", "/posts", { body: `${tag} from me` });

    await me.client.call("PUT", `/people/id/${followed.id}/follow`);

    const bodies = async () =>
      ((await me.client.call("GET", "/posts/feed?scope=following")).body.items as { body: string }[])
        .map((post) => post.body)
        .filter((body) => body?.startsWith(tag));
    // The posts module learns about the follow through the queue.
    await eventually(async () => (await bodies()).length === 2 || undefined);
    expect((await bodies()).sort()).toEqual([`${tag} from followed`, `${tag} from me`]);

    const everyone = (await me.client.call("GET", "/posts/feed")).body.items as { body: string }[];
    expect(everyone.filter((post) => post.body?.startsWith(tag))).toHaveLength(3);

    await me.client.call("DELETE", `/people/id/${followed.id}/follow`);
    await eventually(async () => (await bodies()).length === 1 || undefined);
  });

  it("lists what a person has for sale on their profile", async () => {
    const seller = await person("Seller");
    const viewer = await person("Viewer");
    await seller.client.call("POST", "/market/listings", {
      category: "part",
      title: "Brake pads",
      partType: "other",
      condition: "new",
      price: 40,
      currency: "JOD",
      city: "Amman",
    });
    const listings = await viewer.client.call("GET", `/market/people/${seller.id}/listings`);
    expect(listings.body.map((l: { title: string }) => l.title)).toEqual(["Brake pads"]);
  });
});

describe("profile pictures", () => {
  const PNG = Uint8Array.from(
    atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="),
    (char) => char.charCodeAt(0),
  );
  const upload = (client: Client) =>
    fetch(`${BASE}/people/me/avatar`, {
      method: "PUT",
      headers: { Cookie: client.cookie, [CLIENT_HEADER]: CLIENT_HEADER_VALUE, "Content-Type": "image/png" },
      body: PNG,
    });

  it("sets, shows and removes a profile picture", async () => {
    const me = await person("Face");
    const other = await person("Viewer");

    const noAvatar = await fetch(`${BASE}/avatars/${me.id}`, { redirect: "manual" });
    expect(noAvatar.status).toBe(404);

    const res = await upload(me.client);
    const profile = (await res.json()) as { avatarUrl: string };
    expect(profile.avatarUrl).toMatch(/^\/api\/v1\/photos\//);
    expect((await other.client.call("GET", `/people/id/${me.id}`)).body.avatarUrl).toBe(profile.avatarUrl);

    const link = await fetch(`${BASE}/avatars/${me.id}`, { redirect: "manual" });
    expect(link.status).toBe(302);
    expect(link.headers.get("location")).toBe(`${profile.avatarUrl}?w=320`);

    const removed = await me.client.call("DELETE", "/people/me/avatar");
    expect(removed.body.avatarUrl).toBeNull();
    expect((await fetch(`${BASE}/avatars/${me.id}`, { redirect: "manual" })).status).toBe(404);
  });

  it("refuses a file that is not a photo", async () => {
    const me = await person("Sneaky");
    const res = await fetch(`${BASE}/people/me/avatar`, {
      method: "PUT",
      headers: {
        Cookie: me.client.cookie,
        [CLIENT_HEADER]: CLIENT_HEADER_VALUE,
        "Content-Type": "image/png",
      },
      body: "<svg onload=alert(1)>",
    });
    expect(res.status).toBe(400);
  });
});
