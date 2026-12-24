import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from "@revo/contracts";
import { describe, expect, it } from "vitest";
import { BASE, Client, eventually, uniqueEmail } from "./helpers";

async function driver(name: string) {
  const client = new Client();
  const res = await client.call("POST", "/auth/sign-up", {
    displayName: name,
    email: uniqueEmail(),
    password: "correct-horse-battery",
  });
  return { client, id: (res.body as { id: string }).id };
}

async function post(client: Client, body: string, carId?: string) {
  const form = new FormData();
  form.set("body", body);
  if (carId) form.set("carId", carId);
  const response = await fetch(`${BASE}/posts`, {
    method: "POST",
    headers: { Cookie: client.cookie, [CLIENT_HEADER]: CLIENT_HEADER_VALUE },
    body: form,
  });
  return ((await response.json()) as { id: string }).id;
}

describe("time on screen (views)", () => {
  it("refuses more than 100 views or a bad time", async () => {
    const { client } = await driver("Hana");
    const many = Array.from({ length: 101 }, (_, i) => ({ postId: `p${i}`, ms: 3000 }));
    expect((await client.call("POST", "/foryou/views", { views: many })).status).toBe(400);
    expect((await client.call("POST", "/foryou/views", { views: [{ postId: "x", ms: -1 }] })).status).toBe(
      400,
    );
  });

  it("accepts views, ignoring posts that don't exist", async () => {
    const { client } = await driver("Hana");
    const author = await driver("Basel");
    const id = await post(author.client, "Fresh clay bar and wax today");
    const res = await client.call("POST", "/foryou/views", {
      views: [
        { postId: id, ms: 4000 },
        { postId: "no-such-post", ms: 9000 },
      ],
    });
    expect(res.status).toBe(204);
  });
});

describe("your interests", () => {
  it("learns the car from a liked post, and Reset forgets it", async () => {
    const author = await driver("Laith");
    const car = (
      await author.client.call("POST", "/garage/cars", { make: "Toyota", model: "Supra", year: 1998 })
    ).body as { id: string };
    const id = await post(author.client, "2JZ on the dyno", car.id);
    const { client } = await driver("Maya");
    await client.call("PUT", `/posts/${id}/like`);

    const learned = await eventually(async () => {
      const res = await client.call("GET", "/foryou/interests");
      const tags = (res.body as { interests: string[] }).interests;
      return tags.includes("toyota supra") ? tags : undefined;
    });
    expect(learned).toContain("toyota");

    expect((await client.call("DELETE", "/foryou/interests")).status).toBe(204);
    expect((await client.call("GET", "/foryou/interests")).body).toEqual({ interests: [] });
  });
});

describe("For you feed", () => {
  type Page = { items: { id: string; author: { id: string } }[]; nextCursor: string | null };
  const forYou = async (client: Client, cursor?: string) =>
    (
      await client.call(
        "GET",
        `/posts/feed?scope=foryou&limit=5${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
      )
    ).body as Page;

  it("shows a new person others' posts, never their own or a blocked person's", async () => {
    const me = await driver("Rania");
    const friend = await driver("Omar");
    const rude = await driver("Troll");
    const good = await post(friend.client, "Sunset drive on the Dead Sea road");
    const bad = await post(rude.client, "Look at my car");
    await post(me.client, "My own post");
    // Profiles are made from the sign-up event, so wait until the blocked person exists.
    await eventually(async () => {
      const res = await me.client.call("PUT", `/people/id/${rude.id}/block`);
      return res.status === 200 ? true : undefined;
    });
    // Blocks reach the posts module through an event: wait until the newest-posts feed hides them.
    await eventually(async () => {
      const page = (await me.client.call("GET", "/posts/feed?limit=20")).body as Page;
      return page.items.some((item) => item.id === bad) ? undefined : true;
    });

    const seen: string[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 40; i++) {
      const page = await forYou(me.client, cursor);
      seen.push(...page.items.map((item) => item.id));
      for (const item of page.items) expect(item.author.id).not.toBe(me.id);
      if (!page.nextCursor || seen.includes(good)) break;
      cursor = page.nextCursor;
    }
    expect(seen).toContain(good);
    expect(seen).not.toContain(bad);
  });

  it("keeps going past the For you list into newest posts without repeats", async () => {
    const me = await driver("Yara");
    const author = await driver("Sami");
    for (let i = 0; i < 4; i++) await post(author.client, `Track day photo ${i}`);
    const ids: string[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 30; i++) {
      const page = await forYou(me.client, cursor);
      ids.push(...page.items.map((item) => item.id));
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
    expect(ids.length).toBeGreaterThan(5);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("people to follow", () => {
  type Suggestion = { id: string; reason: { kind: string; via?: string; car?: string } };
  const suggestions = async (client: Client) =>
    ((await client.call("GET", "/people/suggestions")).body as { people: Suggestion[] }).people;
  const follow = (client: Client, id: string) =>
    eventually(async () =>
      (await client.call("PUT", `/people/id/${id}/follow`)).status === 200 ? true : undefined,
    );

  it("suggests people your friends follow, saying who", async () => {
    const me = await driver("Dana");
    const friend = await driver("Karim");
    const theirFriend = await driver("Lubna");
    await follow(me.client, friend.id);
    await follow(friend.client, theirFriend.id);
    const people = await suggestions(me.client);
    const found = people.find((p) => p.id === theirFriend.id);
    expect(found?.reason).toMatchObject({ kind: "friends", via: "Karim" });
    expect(people.map((p) => p.id)).not.toContain(me.id);
    expect(people.map((p) => p.id)).not.toContain(friend.id);
  });

  it("suggests owners of the same make, and never blocked people", async () => {
    const me = await driver("Fadi");
    await me.client.call("POST", "/garage/cars", { make: "Nissan", model: "Patrol", year: 2019 });
    const owner = await driver("Hamza");
    await owner.client.call("POST", "/garage/cars", { make: "Nissan", model: "GT-R", year: 2017 });
    const blocked = await driver("Spam");
    await blocked.client.call("POST", "/garage/cars", { make: "Nissan", model: "Sunny", year: 2010 });
    await eventually(async () =>
      (await me.client.call("PUT", `/people/id/${blocked.id}/block`)).status === 200 ? true : undefined,
    );

    const people = await eventually(async () => {
      const list = await suggestions(me.client);
      return list.some((p) => p.id === owner.id) ? list : undefined;
    });
    expect(people.find((p) => p.id === owner.id)?.reason).toEqual({ kind: "car", car: "Nissan GT-R" });
    expect(people.map((p) => p.id)).not.toContain(blocked.id);
  });

  it("puts people with the same car before friends of friends", async () => {
    const me = await driver("Same Car Me");
    await me.client.call("POST", "/garage/cars", { make: "Mazda", model: "MX-5", year: 2016 });
    const friend = await driver("Middle Friend");
    const theirFriend = await driver("Friend Of Friend");
    const owner = await driver("Mazda Owner");
    await owner.client.call("POST", "/garage/cars", { make: "Mazda", model: "RX-7", year: 1993 });
    await follow(me.client, friend.id);
    await follow(friend.client, theirFriend.id);
    const people = await eventually(async () => {
      const list = await suggestions(me.client);
      return list.some((p) => p.id === owner.id) && list.some((p) => p.id === theirFriend.id)
        ? list
        : undefined;
    });
    const ids = people.map((p) => p.id);
    expect(ids.indexOf(owner.id)).toBeLessThan(ids.indexOf(theirFriend.id));
  });

  it("✕ hides someone from your suggestions for good", async () => {
    const me = await driver("Dismisser");
    const friend = await driver("Dismiss Middle");
    const notInterested = await driver("Not Interested");
    await follow(me.client, friend.id);
    await follow(friend.client, notInterested.id);
    await eventually(async () =>
      (await suggestions(me.client)).some((p) => p.id === notInterested.id) ? true : undefined,
    );
    expect((await me.client.call("PUT", `/people/suggestions/${notInterested.id}/hide`)).status).toBe(204);
    expect((await suggestions(me.client)).map((p) => p.id)).not.toContain(notInterested.id);
  });

  it("suggests someone to a person who follows nobody", async () => {
    const me = await driver("Newbie");
    await driver("Somebody");
    // Profiles appear from the sign-up event, a moment later.
    const people = await eventually(async () => {
      const list = await suggestions(me.client);
      return list.length > 0 ? list : undefined;
    });
    expect(people.map((p) => p.id)).not.toContain(me.id);
  });
});
