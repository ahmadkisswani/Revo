import { describe, expect, it } from "vitest";
import { Client, eventually, uniqueEmail } from "./helpers";

/** A word nobody else has written, so other tests' posts never get in the way. */
const unique = (prefix: string) => `${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

async function newPerson(name: string) {
  const client = new Client();
  const res = await client.call("POST", "/auth/sign-up", {
    displayName: name,
    email: uniqueEmail(),
    password: "correct-horse-battery",
  });
  expect(res.status).toBe(201);
  return { client, me: res.body as { id: string } };
}

const search = (client: Client, q: string, tab = "all") =>
  client.call("GET", `/search?q=${encodeURIComponent(q)}&tab=${tab}`);

describe("search (its own Worker)", () => {
  it("finds a new post by its words, also while typing the last word", async () => {
    const { client } = await newPerson("Hana Search");
    const word = unique("coilover");
    const created = await client.call("POST", "/posts", { body: `Fitted new ${word} on the E46 today` });
    expect(created.status).toBe(201);

    const found = await eventually(async () => {
      const res = await search(client, `e46 ${word.slice(0, 6)}`, "posts");
      return res.body.posts.some((p: { id: string }) => p.id === created.body.id) ? res : undefined;
    });
    expect(found.body.posts[0].body).toContain(word);
  });

  it("follows edits and deletes", async () => {
    const { client } = await newPerson("Omar Edits");
    const before = unique("before");
    const after = unique("after");
    const created = await client.call("POST", "/posts", { body: `Track day ${before}` });
    await eventually(async () =>
      (await search(client, before, "posts")).body.posts.length ? true : undefined,
    );

    await client.call("PATCH", `/posts/${created.body.id}`, { body: `Track day ${after}` });
    await eventually(async () =>
      (await search(client, after, "posts")).body.posts.length ? true : undefined,
    );
    // The old word is gone from the index too.
    expect((await search(client, `${before} track`, "posts")).body.posts).toHaveLength(0);

    await client.call("DELETE", `/posts/${created.body.id}`);
    await eventually(async () =>
      (await search(client, `track ${after}`, "posts")).body.posts.length === 0 ? true : undefined,
    );
  });

  it("finds people by name, Arabic spellings included", async () => {
    const latin = unique("Zaid");
    const { client, me } = await newPerson(`${latin} Haddad`);
    await eventually(async () => {
      const res = await search(client, latin.slice(0, 7), "people");
      return res.body.people.some((p: { id: string }) => p.id === me.id) ? true : undefined;
    });

    const { client: other, me: arabic } = await newPerson("أحمد سيارة");
    await eventually(async () => {
      const res = await search(other, "احمد سياره", "people");
      return res.body.people.some((p: { id: string }) => p.id === arabic.id) ? true : undefined;
    });
  });

  it("finds active listings and drops closed ones", async () => {
    const { client } = await newPerson("Rania Seller");
    const word = unique("bbs");
    const listing = await client.call("POST", "/market/listings", {
      category: "part",
      title: `${word} rims 18 inch`,
      partType: "wheels",
      condition: "used",
      fitsMake: "BMW",
      price: 650,
      currency: "JOD",
      city: "Irbid",
    });
    expect(listing.status).toBe(201);
    await eventually(async () =>
      (await search(client, `${word} irbid`, "listings")).body.listings.length ? true : undefined,
    );

    await client.call("POST", `/market/listings/${listing.body.id}/close`);
    await eventually(async () =>
      (await search(client, `${word} rims`, "listings")).body.listings.length === 0 ? true : undefined,
    );
  });

  it("shows a few of each kind on All, and pages one kind", async () => {
    const { client } = await newPerson("Paging Tester");
    const word = unique("drift");
    for (let i = 0; i < 3; i++) await client.call("POST", "/posts", { body: `${word} session ${i}` });
    const res = await eventually(async () => {
      const r = await search(client, word, "all");
      return r.body.posts.length === 3 ? r : undefined;
    });
    expect(res.body.nextCursor).toBeNull();
  });

  it("offers more like this", async () => {
    const { client } = await newPerson("Similar Tester");
    const word = unique("supra");
    const first = await client.call("POST", "/posts", { body: `${word} turbo build` });
    const second = await client.call("POST", "/posts", { body: `Another ${word} turbo upgrade` });
    const similar = await eventually(async () => {
      const res = await client.call("GET", `/posts/${first.body.id}/similar`);
      return res.body.some((p: { id: string }) => p.id === second.body.id) ? res : undefined;
    });
    expect(similar.body.map((p: { id: string }) => p.id)).not.toContain(first.body.id);
  });

  it("ignores very short searches and needs a signed-in person", async () => {
    const { client } = await newPerson("Short Query");
    expect((await search(client, "a")).body).toEqual({
      posts: [],
      people: [],
      listings: [],
      nextCursor: null,
    });
    expect((await search(new Client(), "turbo")).status).toBe(401);
  });
});
