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
  return { client, account: res.body as { id: string } };
}

// Smallest valid PNG (1x1 pixel).
const PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="),
  (char) => char.charCodeAt(0),
);

/** A new post the way the app sends it: one multipart form with the words and photos. */
async function postForm(client: Client, fields: Record<string, string>, photos: Uint8Array[] = []) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  photos.forEach((photo, i) => form.append("photos", new Blob([photo], { type: "image/png" }), `p${i}.png`));
  const response = await fetch(`${BASE}/posts`, {
    method: "POST",
    headers: { Cookie: client.cookie, [CLIENT_HEADER]: CLIENT_HEADER_VALUE },
    body: form,
  });
  return { status: response.status, body: (await response.json()) as any }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

const textPost = (client: Client, body: string) => client.call("POST", "/posts", { body });

describe("posts", () => {
  it("creates a text post and shows it at the top of the feed", async () => {
    const { client, account } = await driver("Lina");
    const res = await textPost(client, "First drive of the season");

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      kind: "post",
      author: { id: account.id, name: "Lina" },
      body: "First drive of the season",
      photoUrls: [],
      car: null,
      likeCount: 0,
      commentCount: 0,
      likedByMe: false,
      editedAt: null,
    });

    const feed = await client.call("GET", "/posts/feed");
    expect(feed.body.items[0].id).toBe(res.body.id);
  });

  it("creates a post with photos and a car from the poster's garage", async () => {
    const { client } = await driver("Omar");
    const car = (await client.call("POST", "/garage/cars", { make: "BMW", model: "330i", year: 2003 })).body;

    const res = await postForm(client, { body: "Fresh wash", carId: car.id }, [PNG, PNG]);

    expect(res.status).toBe(201);
    expect(res.body.photoUrls).toHaveLength(2);
    expect(res.body.photoUrls[0]).toMatch(/^\/api\/v1\/photos\/[0-9a-f-]{36}$/);
    expect(res.body.car).toMatchObject({ id: car.id, title: "2003 BMW 330i" });

    const photo = await fetch(`${BASE.replace("/api/v1", "")}${res.body.photoUrls[0]}`);
    expect(photo.status).toBe(200);
  });

  it("accepts photos without words", async () => {
    const { client } = await driver("Photo only");
    const res = await postForm(client, {}, [PNG]);
    expect(res.status).toBe(201);
    expect(res.body.body).toBeNull();
  });

  it("explains what is wrong with a post", async () => {
    const { client } = await driver("Rules");

    const empty = await postForm(client, { body: "   " });
    expect(empty.status).toBe(400);
    expect(empty.body.fields).toEqual({ body: "post.empty" });

    const long = await textPost(client, "x".repeat(2001));
    expect(long.body.fields).toEqual({ body: "post.body.tooLong" });

    const five = await postForm(client, { body: "too many" }, [PNG, PNG, PNG, PNG, PNG]);
    expect(five.body.fields).toEqual({ photos: "post.photos.full" });

    const notImage = await postForm(client, { body: "fake" }, [new TextEncoder().encode("<svg onload=x>")]);
    expect(notImage.body.fields).toEqual({ photos: "photo.type" });
  });

  it("only links a car from your own garage", async () => {
    const owner = await driver("Owner");
    const car = (
      await owner.client.call("POST", "/garage/cars", { make: "Mazda", model: "MX-5", year: 1994 })
    ).body;
    const stranger = await driver("Stranger");

    const res = await stranger.client.call("POST", "/posts", { body: "Look at my car", carId: car.id });

    expect(res.status).toBe(400);
    expect(res.body.fields).toEqual({ carId: "post.car.notYours" });
  });

  it("lets only the author edit or delete a post", async () => {
    const author = await driver("Author");
    const other = await driver("Other");
    const post = (await textPost(author.client, "Original")).body;

    expect((await other.client.call("PATCH", `/posts/${post.id}`, { body: "Hacked" })).status).toBe(404);
    expect((await other.client.call("DELETE", `/posts/${post.id}`)).status).toBe(404);

    const edited = await author.client.call("PATCH", `/posts/${post.id}`, { body: "Edited" });
    expect(edited.body).toMatchObject({ body: "Edited" });
    expect(edited.body.editedAt).not.toBeNull();

    const cleared = await author.client.call("PATCH", `/posts/${post.id}`, { body: "" });
    expect(cleared.body.fields).toEqual({ body: "post.empty" });

    expect((await author.client.call("DELETE", `/posts/${post.id}`)).status).toBe(204);
    expect((await other.client.call("GET", `/posts/${post.id}`)).status).toBe(404);
    const theirs = await author.client.call("GET", `/posts/people/${author.account.id}`);
    expect(theirs.body.items.map((p: { id: string }) => p.id)).not.toContain(post.id);
  });

  it("needs a session", async () => {
    expect((await new Client().call("GET", "/posts/feed")).status).toBe(401);
  });
});

describe("likes", () => {
  it("keeps one like per person, counts it, and unlikes", async () => {
    const author = await driver("Author");
    const fan = await driver("Fan");
    const second = await driver("Second fan");
    const post = (await textPost(author.client, "Like me")).body;

    expect((await fan.client.call("PUT", `/posts/${post.id}/like`)).body).toEqual({
      likeCount: 1,
      likedByMe: true,
    });
    // Liking again changes nothing.
    expect((await fan.client.call("PUT", `/posts/${post.id}/like`)).body).toEqual({
      likeCount: 1,
      likedByMe: true,
    });
    expect((await second.client.call("PUT", `/posts/${post.id}/like`)).body.likeCount).toBe(2);

    expect((await fan.client.call("GET", `/posts/${post.id}`)).body).toMatchObject({
      likeCount: 2,
      likedByMe: true,
    });
    expect((await author.client.call("GET", `/posts/${post.id}`)).body).toMatchObject({
      likeCount: 2,
      likedByMe: false,
    });

    expect((await fan.client.call("DELETE", `/posts/${post.id}/like`)).body).toEqual({
      likeCount: 1,
      likedByMe: false,
    });
    // Unliking again changes nothing either.
    expect((await fan.client.call("DELETE", `/posts/${post.id}/like`)).body.likeCount).toBe(1);
  });

  it("cannot like a post that does not exist", async () => {
    const { client } = await driver("Nobody");
    expect((await client.call("PUT", "/posts/missing/like")).status).toBe(404);
  });
});

describe("comments", () => {
  it("lists comments oldest first and keeps the count", async () => {
    const author = await driver("Author");
    const friend = await driver("Friend");
    const post = (await textPost(author.client, "Which wheels?")).body;

    const first = await friend.client.call("POST", `/posts/${post.id}/comments`, { body: "BBS for sure" });
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ body: "BBS for sure", author: { name: "Friend" }, canDelete: true });
    await author.client.call("POST", `/posts/${post.id}/comments`, { body: "Thanks!" });

    const list = await friend.client.call("GET", `/posts/${post.id}/comments`);
    expect(list.body.items.map((c: { body: string }) => c.body)).toEqual(["BBS for sure", "Thanks!"]);
    expect(list.body.items.map((c: { canDelete: boolean }) => c.canDelete)).toEqual([true, false]);
    expect(list.body.nextCursor).toBeNull();
    expect((await friend.client.call("GET", `/posts/${post.id}`)).body.commentCount).toBe(2);

    const blank = await friend.client.call("POST", `/posts/${post.id}/comments`, { body: " " });
    expect(blank.body.fields).toEqual({ body: "comment.required" });
    const long = await friend.client.call("POST", `/posts/${post.id}/comments`, { body: "x".repeat(1001) });
    expect(long.body.fields).toEqual({ body: "comment.tooLong" });
  });

  it("lets the writer or the post's author delete a comment, nobody else", async () => {
    const author = await driver("Author");
    const writer = await driver("Writer");
    const stranger = await driver("Stranger");
    const post = (await textPost(author.client, "Rules")).body;
    const a = (await writer.client.call("POST", `/posts/${post.id}/comments`, { body: "one" })).body;
    const b = (await writer.client.call("POST", `/posts/${post.id}/comments`, { body: "two" })).body;

    expect((await stranger.client.call("DELETE", `/posts/${post.id}/comments/${a.id}`)).status).toBe(404);
    expect((await writer.client.call("DELETE", `/posts/${post.id}/comments/${a.id}`)).status).toBe(204);
    expect((await author.client.call("DELETE", `/posts/${post.id}/comments/${b.id}`)).status).toBe(204);

    expect((await author.client.call("GET", `/posts/${post.id}/comments`)).body.items).toHaveLength(0);
    expect((await author.client.call("GET", `/posts/${post.id}`)).body.commentCount).toBe(0);
  });
});

describe("feed", () => {
  it("pages newest first with no gaps or repeats, and knows what I liked", async () => {
    const author = await driver("Prolific");
    const reader = await driver("Reader");
    const ids: string[] = [];
    for (let i = 0; i < 23; i++) ids.push((await textPost(author.client, `post ${i}`)).body.id);
    await reader.client.call("PUT", `/posts/${ids[22]}/like`);
    await reader.client.call("PUT", `/posts/${ids[1]}/like`);

    // One person's posts: a stable list for this test even while other tests post too.
    const first = await reader.client.call("GET", `/posts/people/${author.account.id}`);
    expect(first.body.items).toHaveLength(20);
    expect(first.body.nextCursor).toEqual(expect.any(String));
    const second = await reader.client.call(
      "GET",
      `/posts/people/${author.account.id}?cursor=${encodeURIComponent(first.body.nextCursor)}`,
    );
    expect(second.body.nextCursor).toBeNull();

    const seen = [...first.body.items, ...second.body.items] as { id: string; likedByMe: boolean }[];
    expect(seen.map((p) => p.id)).toEqual([...ids].reverse());
    expect(seen.filter((p) => p.likedByMe).map((p) => p.id)).toEqual([ids[22], ids[1]]);

    // The everyone feed pages the same way.
    const feed = await reader.client.call("GET", "/posts/feed");
    expect(feed.body.items).toHaveLength(20);
    const next = await reader.client.call(
      "GET",
      `/posts/feed?cursor=${encodeURIComponent(feed.body.nextCursor)}`,
    );
    const feedIds = new Set(feed.body.items.map((p: { id: string }) => p.id));
    expect(next.body.items.some((p: { id: string }) => feedIds.has(p.id))).toBe(false);
  });
});

describe("automatic posts", () => {
  it("posts once when someone adds a car to their garage", async () => {
    const { client, account } = await driver("New owner");
    const car = (await client.call("POST", "/garage/cars", { make: "Toyota", model: "Supra", year: 1998 }))
      .body;

    const auto = await eventually(async () => {
      const res = await client.call("GET", `/posts/people/${account.id}`);
      return res.body.items.length > 0 ? res.body.items : undefined;
    });
    expect(auto).toHaveLength(1);
    expect(auto[0]).toMatchObject({
      kind: "car_added",
      author: { id: account.id, name: "New owner" },
      body: null,
      car: { id: car.id, title: "1998 Toyota Supra" },
    });
  });
});
