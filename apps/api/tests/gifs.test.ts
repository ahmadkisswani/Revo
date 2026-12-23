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

describe("GIFs", () => {
  it("searches through Revo and only shows clean GIFs, with our own addresses", async () => {
    const { client } = await person("Gif Fan");
    expect((await new Client().call("GET", "/gifs")).status).toBe(401);
    const res = await client.call("GET", "/gifs?q=drift");
    expect(res.status).toBe(200);
    const body = res.body as { enabled: boolean; items: { id: string; url: string; width: number }[] };
    expect(body.enabled).toBe(true);
    expect(body.items.map((g) => g.id)).toEqual(["carGif01"]); // the adult one is left out
    expect(body.items[0]).toMatchObject({
      url: "https://media.giphy.com/media/carGif01/giphy.webp",
      width: 200,
    });
    expect(JSON.stringify(res.body)).not.toContain("test-giphy-key");
    const stickers = (await client.call("GET", "/gifs?type=stickers")).body as { items: { id: string }[] };
    expect(stickers.items.map((g) => g.id)).toEqual(["carGif01"]);
  });

  it("adds a GIF to a comment, and refuses adult or unknown ones", async () => {
    const { client } = await person("Commenter");
    const post = (await client.call("POST", "/posts", { body: "New exhaust!" })).body as { id: string };
    const ok = await client.call("POST", `/posts/${post.id}/comments`, { body: "", gif: "carGif01" });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({
      body: "",
      gif: { url: "https://media.giphy.com/media/carGif01/giphy.webp", width: 200, height: 112 },
    });
    expect(
      (await client.call("POST", `/posts/${post.id}/comments`, { body: "", gif: "adultGif9" })).status,
    ).toBe(400);
    expect(
      (await client.call("POST", `/posts/${post.id}/comments`, { body: "", gif: "missing1" })).status,
    ).toBe(400);
    expect(
      (await client.call("POST", `/posts/${post.id}/comments`, { body: "", gif: "../../evil" })).status,
    ).toBe(400);
    expect((await client.call("POST", `/posts/${post.id}/comments`, { body: "  " })).status).toBe(400);
    const list = (await client.call("GET", `/posts/${post.id}/comments`)).body as {
      items: { gif?: { url: string } | null }[];
    };
    expect(list.items[0]?.gif?.url).toContain("carGif01");
  });

  it("sends a GIF in a chat", async () => {
    const a = await person("Sender");
    const b = await person("Receiver");
    const chat = (await a.client.call("POST", "/chats", { to: b.id })).body as { id: string };
    const form = new FormData();
    form.set("gif", "carGif01");
    const res = await fetch(`${BASE}/chats/${chat.id}/messages`, {
      method: "POST",
      headers: { Cookie: a.client.cookie, [CLIENT_HEADER]: CLIENT_HEADER_VALUE },
      body: form,
    });
    expect(res.status).toBe(201);
    const message = (await res.json()) as { media: { kind: string; url: string; width: number }[] };
    expect(message.media).toEqual([
      { kind: "gif", url: "https://media.giphy.com/media/carGif01/giphy.webp", width: 200, height: 112 },
    ]);
    const inbox = (
      (await b.client.call("GET", "/chats?box=requests")).body as { chats: { id: string; preview: string }[] }
    ).chats;
    expect(inbox.find((c) => c.id === chat.id)?.preview).toBe("[gif]");
  });
});
