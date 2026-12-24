import { describe, expect, it } from "vitest";
import { Client, eventually, uniqueEmail } from "./helpers";

async function person(name: string) {
  const client = new Client();
  const res = await client.call("POST", "/auth/sign-up", {
    displayName: name,
    email: uniqueEmail(),
    password: "correct-horse-battery",
  });
  expect(res.status).toBe(201);
  const id = res.body.id as string;
  // The profile is made from the sign-up event, a moment later.
  await eventually(async () => ((await client.call("GET", "/people/me")).status === 200 ? true : undefined));
  return { client, id };
}

describe("blocking", () => {
  it("hides each other's posts and comments, ends follows, and stops comments both ways", async () => {
    const lina = await person("Lina Blocker");
    const troll = await person("Troll Blocked");
    const linaPost = await lina.client.call("POST", "/posts", { body: "My E30 restoration" });
    const trollPost = await troll.client.call("POST", "/posts", { body: "Rude post" });
    await troll.client.call("POST", `/posts/${linaPost.body.id}/comments`, { body: "first!" });
    await lina.client.call("PUT", `/people/id/${troll.id}/follow`);
    await troll.client.call("PUT", `/people/id/${lina.id}/follow`);

    const blocked = await lina.client.call("PUT", `/people/id/${troll.id}/block`);
    expect(blocked.body).toEqual({ blockedByMe: true });

    // Lina sees "blocked" on their profile; to them, Lina looks like she doesn't exist.
    const theirs = await lina.client.call("GET", `/people/id/${troll.id}`);
    expect(theirs.body).toMatchObject({ blockedByMe: true, followedByMe: false });
    expect((await troll.client.call("GET", `/people/id/${lina.id}`)).status).toBe(404);

    // Feeds, the post page and comments hide them (the posts module learns through an event).
    await eventually(async () => {
      const feed = await lina.client.call("GET", "/posts/feed");
      return feed.body.items.some((p: { id: string }) => p.id === trollPost.body.id) ? undefined : true;
    });
    expect((await lina.client.call("GET", `/posts/${trollPost.body.id}`)).status).toBe(404);
    const comments = await lina.client.call("GET", `/posts/${linaPost.body.id}/comments`);
    expect(comments.body.items).toHaveLength(0);
    const theirFeed = await troll.client.call("GET", "/posts/feed");
    expect(theirFeed.body.items.some((p: { id: string }) => p.id === linaPost.body.id)).toBe(false);

    // No comments, no follows, either way.
    const comment = await troll.client.call("POST", `/posts/${linaPost.body.id}/comments`, { body: "hey" });
    expect(comment.status).toBe(404);
    const back = await lina.client.call("POST", `/posts/${trollPost.body.id}/comments`, { body: "hey" });
    expect(back.status).toBe(404);
    const follow = await troll.client.call("PUT", `/people/id/${lina.id}/follow`);
    expect(follow.status).toBe(403);
    expect(follow.body.fields.person).toBe("person.blocked");

    // Unblocking shows them again.
    await lina.client.call("DELETE", `/people/id/${troll.id}/block`);
    await eventually(async () => {
      const feed = await lina.client.call("GET", "/posts/feed");
      return feed.body.items.some((p: { id: string }) => p.id === trollPost.body.id) ? true : undefined;
    });
  });

  it("stops marketplace messages either way", async () => {
    const seller = await person("Seller Blocks");
    const buyer = await person("Buyer Blocked");
    const listing = await seller.client.call("POST", "/market/listings", {
      category: "part",
      title: "Recaro seats pair",
      partType: "interior",
      condition: "used",
      price: 400,
      currency: "JOD",
      city: "Amman",
    });
    const first = await buyer.client.call("POST", `/market/listings/${listing.body.id}/messages`, {
      body: "Still for sale?",
    });
    expect(first.status).toBe(201);

    await seller.client.call("PUT", `/people/id/${buyer.id}/block`);
    const again = await buyer.client.call("POST", `/market/conversations/${first.body.id}/messages`, {
      body: "Hello?",
    });
    expect(again.status).toBe(403);
    const fresh = await buyer.client.call("POST", `/market/listings/${listing.body.id}/messages`, {
      body: "Hi",
    });
    expect(fresh.status).toBe(403);
  });

  it("can't block yourself", async () => {
    const me = await person("Self Blocker");
    expect((await me.client.call("PUT", `/people/id/${me.id}/block`)).status).toBe(400);
  });
});

describe("blocking hides market listings both ways", () => {
  it("takes the blocked person's listing out of the market and its page", async () => {
    const seller = await person("Seller Block");
    const buyer = await person("Buyer Block");
    const listing = (
      await seller.client.call("POST", "/market/listings", {
        kind: "sale",
        category: "part",
        title: "Blocktest rims 18",
        partType: "wheels",
        condition: "used",
        price: 300,
        currency: "JOD",
        city: "Amman",
      })
    ).body as { id: string };
    await eventually(async () =>
      (await buyer.client.call("PUT", `/people/id/${seller.id}/block`)).status === 200 ? true : undefined,
    );
    const browse = (await buyer.client.call("GET", "/market/listings?category=part")).body as {
      items: { id: string }[];
    };
    expect(browse.items.map((item) => item.id)).not.toContain(listing.id);
    expect((await buyer.client.call("GET", `/market/listings/${listing.id}`)).status).toBe(404);
    expect((await seller.client.call("GET", `/market/listings/${listing.id}`)).status).toBe(200);
  });
});

describe("the people you blocked (Settings)", () => {
  it("lists them, newest first, only to you, and unblocking takes them off", async () => {
    const make = async (name: string) => {
      const client = new Client();
      const res = await client.call("POST", "/auth/sign-up", {
        displayName: name,
        email: uniqueEmail(),
        password: "correct-horse-battery",
      });
      await eventually(async () =>
        (await client.call("GET", "/people/me")).status === 200 ? true : undefined,
      );
      return { client, id: res.body.id as string };
    };
    const [me, a, b] = await Promise.all([make("Blocker Me"), make("Blocked A"), make("Blocked B")]);
    await me.client.call("PUT", `/people/id/${a.id}/block`);
    await me.client.call("PUT", `/people/id/${b.id}/block`);
    const list = await me.client.call("GET", "/people/me/blocked");
    expect(list.status).toBe(200);
    expect(list.body.people.map((p: { id: string }) => p.id)).toEqual([b.id, a.id]);
    expect(list.body.people[0]).toMatchObject({ id: b.id, displayName: "Blocked B" });
    // Someone else's list doesn't show mine.
    expect((await a.client.call("GET", "/people/me/blocked")).body.people).toEqual([]);
    await me.client.call("DELETE", `/people/id/${a.id}/block`);
    expect(
      (await me.client.call("GET", "/people/me/blocked")).body.people.map((p: { id: string }) => p.id),
    ).toEqual([b.id]);
  });
});
