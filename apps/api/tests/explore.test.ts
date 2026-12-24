import { CLIENT_HEADER, CLIENT_HEADER_VALUE, type ExplorePage } from "@revo/contracts";
import { describe, expect, it } from "vitest";
import { BASE, Client, eventually, uniqueEmail } from "./helpers";

// Explore (ADR 0050, 0059): popular recent public posts with photos, by topic, not your own.

async function person(name: string) {
  const client = new Client();
  const res = await client.call("POST", "/auth/sign-up", {
    displayName: name,
    email: uniqueEmail(),
    password: "correct-horse-battery",
  });
  await eventually(async () => ((await client.call("GET", "/people/me")).status === 200 ? true : undefined));
  return { client, id: res.body.id as string };
}

// Smallest valid PNG (1x1 pixel).
const PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="),
  (char) => char.charCodeAt(0),
);

async function post(client: Client, body: string, photos = 1, groupId?: string) {
  const form = new FormData();
  form.set("body", body);
  if (groupId) form.set("groupId", groupId);
  for (let i = 0; i < photos; i++) form.append("photos", new Blob([PNG], { type: "image/png" }), `p${i}.png`);
  const res = await fetch(`${BASE}/posts`, {
    method: "POST",
    headers: { Cookie: client.cookie, [CLIENT_HEADER]: CLIENT_HEADER_VALUE },
    body: form,
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

const explore = async (client: Client, query = "") => {
  const res = await client.call("GET", `/posts/explore${query ? `?${query}` : ""}`);
  expect(res.status).toBe(200);
  return res.body as ExplorePage;
};

/** Every page of Explore for a topic, in order. */
async function exploreAll(client: Client, topic?: string) {
  const ids: string[] = [];
  let cursor: string | null = null;
  for (let pages = 0; pages < 50; pages++) {
    const params = new URLSearchParams({ limit: "5" });
    if (topic) params.set("topic", topic);
    if (cursor) params.set("cursor", cursor);
    const page = await explore(client, params.toString());
    ids.push(...page.items.map((item) => item.postId));
    cursor = page.nextCursor;
    if (!cursor) break;
  }
  return ids;
}

describe("explore", () => {
  it("lists the topics with English and Arabic labels, All first", async () => {
    const me = await person("Topic Reader");
    const res = await me.client.call("GET", "/posts/explore/topics");
    expect(res.status).toBe(200);
    const topics = res.body.topics as ExplorePage["topics"] & object;
    expect(topics[0]).toMatchObject({ id: "all" });
    expect(topics.map((t) => t.id)).toEqual(expect.arrayContaining(["jdm", "bmw", "drift", "classic"]));
    for (const topic of topics) {
      expect(topic.label.en.length).toBeGreaterThan(0);
      expect(topic.label.ar).toMatch(/[\u0600-\u06FF]/);
    }
    // The first page carries the topics too, so an app needs one call; later pages don't.
    const first = await explore(me.client);
    expect(first.topics).toEqual(topics);
  });

  it("shows photo posts only, by engagement (likes + 2 × comments), with the first photo and count", async () => {
    const author = await person("Explore Author");
    const fans = await Promise.all([person("Fan A"), person("Fan B"), person("Fan C")]);
    const quiet = await post(author.client, "Quiet one", 1);
    const liked = await post(author.client, "Two likes", 3);
    const talked = await post(author.client, "One like and one comment", 1);
    const words = await post(author.client, "No photo here", 0);
    for (const fan of fans.slice(0, 2)) await fan.client.call("PUT", `/posts/${liked}/like`);
    await fans[2]!.client.call("PUT", `/posts/${talked}/like`);
    await fans[2]!.client.call("POST", `/posts/${talked}/comments`, { body: "Clean!" });

    const ids = await exploreAll(fans[0]!.client);
    expect(ids).not.toContain(words);
    const order = ids.filter((id) => [quiet, liked, talked].includes(id));
    // talked: 1 + 2 = 3, liked: 2, quiet: 0 (all posted moments apart).
    expect(order).toEqual([talked, liked, quiet]);

    const page = await explore(fans[0]!.client, "limit=30");
    const item = page.items.find((i) => i.postId === liked);
    expect(item).toMatchObject({ postId: liked, photoCount: 3, likeCount: 2 });
    expect(item!.photoUrl).toMatch(/^\/api\/v1\/photos\//);
  });

  it("pages with a stable cursor: no repeats, no gaps", async () => {
    const author = await person("Pager");
    for (let i = 0; i < 7; i++) await post(author.client, `Page photo ${i}`);
    const viewer = await person("Page Viewer");
    const paged = await exploreAll(viewer.client);
    expect(new Set(paged).size).toBe(paged.length);
    const all = (await explore(viewer.client, "limit=30")).items.map((i) => i.postId);
    expect(paged.slice(0, all.length)).toEqual(all);
    expect((await viewer.client.call("GET", "/posts/explore?cursor=nonsense")).status).toBe(400);
  });

  it("filters by topic, by hashtag and by words, in English and Arabic", async () => {
    const a = await person("Drifter");
    const tagged = await post(a.client, "Sunday session #Drift");
    const worded = await post(a.client, "Learning to drift at the track");
    const arabic = await post(a.client, "تفحيط اليوم بالحلبة");
    const other = await post(a.client, "Wash day");
    const benzine = await post(a.client, "سعر البنزين اليوم");
    const viewer = await person("Drift Fan");
    const ids = await exploreAll(viewer.client, "drift");
    expect(ids).toEqual(expect.arrayContaining([tagged, worded, arabic]));
    expect(ids).not.toContain(other);
    // Arabic spellings people use, and a short word that must not match inside another word.
    const modded = await post(a.client, "تعديلات جديدة على مارسيدس");
    const mods = await exploreAll(viewer.client, "mods");
    expect(mods).toContain(modded);
    expect(await exploreAll(viewer.client, "mercedes")).toContain(modded);
    expect(await exploreAll(viewer.client, "mercedes")).not.toContain(benzine);
    expect((await a.client.call("GET", "/posts/explore?topic=nope")).status).toBe(400);
  });

  it("matches a post's new words after an edit, and stops matching its old ones (ADR 0060)", async () => {
    const a = await person("Editor");
    const id = await post(a.client, "رحت للفحص اليوم");
    const viewer = await person("Edit Fan");
    expect(await exploreAll(viewer.client, "maintenance")).toContain(id);
    expect((await a.client.call("PATCH", `/posts/${id}`, { body: "والبنز جاهز" })).status).toBe(200);
    expect(await exploreAll(viewer.client, "maintenance")).not.toContain(id);
    expect(await exploreAll(viewer.client, "mercedes")).toContain(id);
  });

  it("never shows your own posts, but keeps posts of people you follow", async () => {
    const me = await person("Self Viewer");
    const friend = await person("Followed Poster");
    const mine = await post(me.client, "My own build");
    const theirs = await post(friend.client, "Friend's build");
    expect((await me.client.call("PUT", `/people/id/${friend.id}/follow`)).status).toBeLessThan(300);
    await eventually(async () => {
      const ids = await exploreAll(me.client);
      return ids.includes(theirs) ? ids : undefined;
    });
    expect(await exploreAll(me.client)).not.toContain(mine);
    expect(await exploreAll(friend.client)).toContain(mine);
  });

  it("leaves out group posts, blocked people (both ways) and hidden accounts' posts", async () => {
    const me = await person("Careful Viewer");
    const troll = await person("Blocked Poster");
    const blocker = await person("Blocks Me");
    const owner = await person("Group Owner");
    const group = (
      await owner.client.call("POST", "/groups", { name: `Explore club ${Date.now()}`, visibility: "public" })
    ).body as { id: string };
    const inGroup = await post(owner.client, "Members only meet", 1, group.id);
    const fromTroll = await post(troll.client, "Look at me");
    const fromBlocker = await post(blocker.client, "You can't see this");
    const leaving = await person("Leaving Poster");
    const fromLeaving = await post(leaving.client, "Bye");

    // Seen before blocking.
    expect(await exploreAll(me.client)).toEqual(expect.arrayContaining([fromTroll, fromBlocker]));
    await me.client.call("PUT", `/people/id/${troll.id}/block`);
    await blocker.client.call("PUT", `/people/id/${me.id}/block`);
    await leaving.client.call("POST", "/auth/delete/code");
    await leaving.client.call("POST", "/auth/delete", { code: "123456" });

    await eventually(async () => {
      const ids = await exploreAll(me.client);
      return [fromTroll, fromBlocker, fromLeaving].every((id) => !ids.includes(id)) ? true : undefined;
    });
    expect(await exploreAll(me.client)).not.toContain(inGroup);
    expect(await exploreAll(owner.client)).not.toContain(inGroup);
  });
});
