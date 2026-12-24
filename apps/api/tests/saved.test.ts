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

async function post(client: Client, body: string) {
  const form = new FormData();
  form.set("body", body);
  const res = await fetch(`${BASE}/posts`, {
    method: "POST",
    headers: { Cookie: client.cookie, [CLIENT_HEADER]: CLIENT_HEADER_VALUE },
    body: form,
  });
  return ((await res.json()) as { id: string }).id;
}

describe("saved", () => {
  it("saves and unsaves posts, privately", async () => {
    const [me, author, other] = await Promise.all([
      person("Saver"),
      person("Author"),
      person("Someone Else"),
    ]);
    const postId = await post(author.client, "Worth keeping");
    const saved = await me.client.call("PUT", `/posts/${postId}/save`);
    expect(saved.body).toEqual({ savedByMe: true });
    expect((await me.client.call("GET", `/posts/${postId}`)).body.savedByMe).toBe(true);
    // Only for me.
    expect((await other.client.call("GET", `/posts/${postId}`)).body.savedByMe).toBe(false);
    expect((await me.client.call("GET", "/posts/saved")).body.items.map((p: { id: string }) => p.id)).toEqual(
      [postId],
    );
    expect((await other.client.call("GET", "/posts/saved")).body.items).toEqual([]);
    // Unsave.
    expect((await me.client.call("DELETE", `/posts/${postId}/save`)).body).toEqual({ savedByMe: false });
    expect((await me.client.call("GET", "/posts/saved")).body.items).toEqual([]);
  });

  it("drops a saved post once it's deleted", async () => {
    const [me, author] = await Promise.all([person("Saver Two"), person("Deleter")]);
    const postId = await post(author.client, "Here today");
    await me.client.call("PUT", `/posts/${postId}/save`);
    await author.client.call("DELETE", `/posts/${postId}`);
    expect((await me.client.call("GET", "/posts/saved")).body.items).toEqual([]);
  });

  it("saves Market listings, newest saved first", async () => {
    const [me, seller] = await Promise.all([person("Listing Saver"), person("Seller Saved")]);
    const make = async (title: string) =>
      (
        await seller.client.call("POST", "/market/listings", {
          category: "part",
          title,
          partType: "wheels",
          condition: "used",
          price: 100,
          currency: "JOD",
          city: "Amman",
        })
      ).body.id as string;
    const first = await make("Rims set");
    const second = await make("Tyres");
    await me.client.call("PUT", `/market/listings/${first}/save`);
    await me.client.call("PUT", `/market/listings/${second}/save`);
    const list = await me.client.call("GET", "/market/saved");
    expect(list.body.listings.map((l: { id: string }) => l.id)).toEqual([second, first]);
    await me.client.call("DELETE", `/market/listings/${first}/save`);
    expect(
      (await me.client.call("GET", "/market/saved")).body.listings.map((l: { id: string }) => l.id),
    ).toEqual([second]);
    expect((await me.client.call("PUT", "/market/listings/nope/save")).status).toBe(404);
  });
});
