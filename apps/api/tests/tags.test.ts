import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from "@revo/contracts";
import { describe, expect, it } from "vitest";
import { BASE, Client, eventually, uniqueEmail } from "./helpers";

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

async function post(client: Client, body: string, groupId?: string) {
  const form = new FormData();
  form.set("body", body);
  if (groupId) form.set("groupId", groupId);
  const res = await fetch(`${BASE}/posts`, {
    method: "POST",
    headers: { Cookie: client.cookie, [CLIENT_HEADER]: CLIENT_HEADER_VALUE },
    body: form,
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

// Every run uses new tags, so runs and tests don't see each other's posts.
const run = Math.random().toString(36).slice(2, 7);
const tagged = async (client: Client, tag: string) =>
  (
    (await client.call("GET", `/posts/tags/${encodeURIComponent(tag)}`)).body as { items: { id: string }[] }
  ).items.map((p) => p.id);
const trending = async (client: Client) =>
  (
    (await client.call("GET", "/posts/tags")).body as {
      tags: { tag: string; posts: number; people: number }[];
    }
  ).tags;

describe("hashtags", () => {
  it("finds a post by its tag, in any spelling, in English and Arabic", async () => {
    const a = await person("Tag Writer");
    const id = await post(a.client, `New wheels on the #E46_${run} and #تـويـوتا${run}`);
    expect(await tagged(a.client, `e46_${run}`)).toEqual([id]);
    expect(await tagged(a.client, `E46_${run}`)).toEqual([id]);
    expect(await tagged(a.client, `#e46_${run}`)).toEqual([id]);
    expect(await tagged(a.client, `تويوتا${run}`)).toEqual([id]);
  });

  it("follows edits and deletes", async () => {
    const a = await person("Tag Editor");
    const id = await post(a.client, `Selling soon #old_${run}`);
    expect(
      (await a.client.call("PATCH", `/posts/${id}`, { body: `Changed my mind #new_${run}` })).status,
    ).toBe(200);
    expect(await tagged(a.client, `old_${run}`)).toEqual([]);
    expect(await tagged(a.client, `new_${run}`)).toEqual([id]);
    expect((await a.client.call("DELETE", `/posts/${id}`)).status).toBe(204);
    expect(await tagged(a.client, `new_${run}`)).toEqual([]);
  });

  it("keeps group posts' tags inside the group", async () => {
    const owner = await person("Group Tagger");
    const group = (
      await owner.client.call("POST", "/groups", { name: `Tag club ${run}`, visibility: "private" })
    ).body as { id: string };
    await post(owner.client, `Members-only meet #secret_${run}`, group.id);
    expect(await tagged(owner.client, `secret_${run}`)).toEqual([]);
    expect((await trending(owner.client)).some((t) => t.tag === `secret_${run}`)).toBe(false);
  });

  it("trends by how many people use a tag, not how many posts one person makes", async () => {
    const [a, b, c] = await Promise.all([person("Trend A"), person("Trend B"), person("Trend C")]);
    // Three people use #meet; one person posts #spam four times.
    for (const p of [a, b, c]) await post(p.client, `Friday night #meet_${run}`);
    for (let i = 0; i < 4; i++) await post(a.client, `Buy now #spam_${run} ${i}`);
    const tags = await trending(a.client);
    const meet = tags.find((t) => t.tag === `meet_${run}`);
    expect(meet).toMatchObject({ posts: 3, people: 3 });
    // One person alone never trends.
    expect(tags.some((t) => t.tag === `spam_${run}`)).toBe(false);
  });

  it("rejects a tag that isn't one", async () => {
    const a = await person("Bad Tag");
    expect((await a.client.call("GET", "/posts/tags/1")).status).toBe(400);
  });
});
