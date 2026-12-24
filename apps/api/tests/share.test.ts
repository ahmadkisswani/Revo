import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from "@revo/contracts";
import { describe, expect, it } from "vitest";
import { BASE, Client, eventually, uniqueEmail } from "./helpers";

async function person(name: string, birthYear: number | null = 1990) {
  const client = new Client(true, birthYear);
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

type Media = { kind: string; id?: string; url: string };
const lastMessage = async (client: Client, chatId: string) => {
  const items = (await client.call("GET", `/chats/${chatId}`)).body.items as {
    body: string;
    media: Media[];
  }[];
  return items.at(-1)!;
};
const chatWith = async (client: Client, other: string) =>
  (
    (await client.call("GET", "/chats")).body.chats as { id: string; with: { id: string }; preview: string }[]
  ).find((c) => c.with.id === other);

describe("share to chats", () => {
  it("sends a post to several people at once, with a note, as a card in each chat", async () => {
    const [me, sara, omar] = await Promise.all([
      person("Sharer"),
      person("Sara Share"),
      person("Omar Share"),
    ]);
    const postId = await post(me.client, "Look at this E46");
    const res = await me.client.call("POST", "/chats/share", {
      kind: "post",
      id: postId,
      to: [sara.id, omar.id],
      note: "What do you think?",
    });
    expect(res.status).toBe(200);
    expect(res.body.sent.sort()).toEqual([sara.id, omar.id].sort());

    // Sara sees it as a request (she doesn't follow me), with the card and the note.
    const chat = await chatWith(sara.client, me.id);
    expect(chat).toBeUndefined(); // requests are in the other box
    const requests = (await sara.client.call("GET", "/chats?box=requests")).body.chats as {
      id: string;
      with: { id: string };
    }[];
    const req = requests.find((c) => c.with.id === me.id)!;
    const message = await lastMessage(sara.client, req.id);
    expect(message.body).toBe("What do you think?");
    expect(message.media).toEqual([{ kind: "post", id: postId, url: `/posts/${postId}` }]);
  });

  it("shares a Market listing", async () => {
    const [seller, friend] = await Promise.all([person("Seller Share"), person("Friend Share")]);
    const listing = (
      await seller.client.call("POST", "/market/listings", {
        category: "part",
        title: "Recaro seats",
        partType: "wheels",
        condition: "used",
        price: 300,
        currency: "JOD",
        city: "Amman",
      })
    ).body as { id: string };
    const res = await seller.client.call("POST", "/chats/share", {
      kind: "listing",
      id: listing.id,
      to: [friend.id],
    });
    expect(res.body.sent).toEqual([friend.id]);
    const chat = await chatWith(seller.client, friend.id);
    expect(chat?.preview).toBe("[listing]");
    const message = await lastMessage(seller.client, chat!.id);
    expect(message.media[0]).toEqual({ kind: "listing", id: listing.id, url: `/market/${listing.id}` });
  });

  it("skips people who blocked you and refuses things that don't exist", async () => {
    const [me, blocker, ok] = await Promise.all([
      person("Share Me"),
      person("Share Blocker"),
      person("Share Ok"),
    ]);
    await blocker.client.call("PUT", `/people/id/${me.id}/block`);
    const postId = await post(me.client, "Hello");
    const res = await me.client.call("POST", "/chats/share", {
      kind: "post",
      id: postId,
      to: [blocker.id, ok.id],
    });
    expect(res.body).toEqual({ sent: [ok.id], failed: [blocker.id] });
    expect(
      (await me.client.call("POST", "/chats/share", { kind: "post", id: "nope", to: [ok.id] })).status,
    ).toBe(404);
  });

  it("never stops to ask for a birth year: without one, only new people are skipped", async () => {
    const me = await person("No Year Sharer", null);
    const [friend, stranger] = await Promise.all([person("Share Friend"), person("Share Stranger")]);
    await friend.client.call("PUT", `/people/id/${me.id}/follow`);
    const postId = await post(me.client, "Hi all");
    const res = await me.client.call("POST", "/chats/share", {
      kind: "post",
      id: postId,
      to: [friend.id, stranger.id],
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ sent: [friend.id], failed: [stranger.id] });
  });

  it("limits how many people at once", async () => {
    const me = await person("Share Limit");
    const to = Array.from({ length: 11 }, (_, i) => `someone${i}`);
    expect((await me.client.call("POST", "/chats/share", { kind: "post", id: "x", to })).status).toBe(400);
  });
});
