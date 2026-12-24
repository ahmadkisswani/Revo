import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from "@revo/contracts";
import { describe, expect, it } from "vitest";
import { BASE, Client, eventually, uniqueEmail } from "./helpers";

/** The server says "is this mine / what may I do", so no app compares ids (ADR 0054). */

async function person(name: string) {
  const client = new Client();
  const res = await client.call("POST", "/auth/sign-up", {
    displayName: name,
    email: uniqueEmail(),
    password: "correct-horse-battery",
  });
  const id = res.body.id as string;
  await eventually(async () => ((await client.call("GET", "/people/me")).status === 200 ? true : undefined));
  return { client, id };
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
  return (await res.json()) as { id: string; mine: boolean; canEdit: boolean; canDelete: boolean };
}

async function send(client: Client, chatId: string, body: string) {
  const form = new FormData();
  form.set("body", body);
  const res = await fetch(`${BASE}/chats/${chatId}/messages`, {
    method: "POST",
    headers: { Cookie: client.cookie, [CLIENT_HEADER]: CLIENT_HEADER_VALUE },
    body: form,
  });
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string; mine: boolean };
}

const follow = (client: Client, id: string) =>
  eventually(async () =>
    (await client.call("PUT", `/people/id/${id}/follow`)).status === 200 ? true : undefined,
  );

type Rights = { mine: boolean; canEdit: boolean; canDelete: boolean };
const rights = (p: Rights) => ({ mine: p.mine, canEdit: p.canEdit, canDelete: p.canDelete });

describe("posts say what I may do", () => {
  it("author: mine, edit, delete; someone else: nothing", async () => {
    const author = await person("Author Owned");
    const other = await person("Other Owned");
    const made = await post(author.client, "My GT86 build");
    expect(rights(made)).toEqual({ mine: true, canEdit: true, canDelete: true });
    expect(rights((await author.client.call("GET", `/posts/${made.id}`)).body)).toEqual({
      mine: true,
      canEdit: true,
      canDelete: true,
    });
    expect(rights((await other.client.call("GET", `/posts/${made.id}`)).body)).toEqual({
      mine: false,
      canEdit: false,
      canDelete: false,
    });
    // Lists carry the same fields.
    const theirs = (await other.client.call("GET", `/posts/people/${author.id}`)).body as {
      items: (Rights & { id: string })[];
    };
    expect(rights(theirs.items.find((p) => p.id === made.id)!)).toEqual({
      mine: false,
      canEdit: false,
      canDelete: false,
    });
  });

  it("group moderators may delete (not edit) posts in their group; plain members may not", async () => {
    const owner = await person("Owner Owned");
    const mod = await person("Mod Owned");
    const member = await person("Member Owned");
    const writer = await person("Writer Owned");
    const group = (
      await owner.client.call("POST", "/groups", { name: "Owned Rights Club", visibility: "public" })
    ).body as { id: string };
    for (const p of [mod, member, writer]) await p.client.call("POST", `/groups/${group.id}/join`);
    expect(
      (await owner.client.call("POST", `/groups/${group.id}/members/${mod.id}`, { action: "moderator" }))
        .status,
    ).toBe(204);
    const made = await post(writer.client, "Meet on Friday", group.id);

    const asMod = (await mod.client.call("GET", `/posts/${made.id}`)).body;
    expect(rights(asMod)).toEqual({ mine: false, canEdit: false, canDelete: true });
    const asOwner = (await owner.client.call("GET", `/groups/${group.id}/posts`)).body as {
      items: (Rights & { id: string })[];
    };
    expect(rights(asOwner.items.find((p) => p.id === made.id)!)).toEqual({
      mine: false,
      canEdit: false,
      canDelete: true,
    });
    expect(rights((await member.client.call("GET", `/posts/${made.id}`)).body)).toEqual({
      mine: false,
      canEdit: false,
      canDelete: false,
    });
    // The field matches what the server allows.
    expect((await member.client.call("DELETE", `/posts/${made.id}`)).status).toBe(404);
    expect((await mod.client.call("DELETE", `/posts/${made.id}`)).status).toBe(204);
  });
});

describe("listings, cars and profiles say if they are mine", () => {
  it("listing: mine for the seller only, on the page and in the (shared-cache) browse list", async () => {
    const seller = await person("Seller Owned");
    const buyer = await person("Buyer Owned");
    const listing = (
      await seller.client.call("POST", "/market/listings", {
        category: "part",
        title: "Owned test exhaust",
        partType: "wheels",
        condition: "used",
        price: 300,
        currency: "JOD",
        city: "Amman",
      })
    ).body as { id: string; mine: boolean };
    expect(listing.mine).toBe(true);
    expect((await seller.client.call("GET", `/market/listings/${listing.id}`)).body.mine).toBe(true);
    expect((await buyer.client.call("GET", `/market/listings/${listing.id}`)).body.mine).toBe(false);

    type Page = { items: { id: string; mine: boolean }[] };
    const browse = async (c: Client) =>
      ((await c.call("GET", "/market/listings?q=owned%20test%20exhaust")).body as Page).items.find(
        (l) => l.id === listing.id,
      );
    expect((await browse(buyer.client))?.mine).toBe(false);
    expect((await browse(seller.client))?.mine).toBe(true);
    expect(
      (
        (await buyer.client.call("GET", `/market/people/${seller.id}/listings`)).body as {
          id: string;
          mine: boolean;
        }[]
      )[0]?.mine,
    ).toBe(false);
    expect(
      ((await seller.client.call("GET", "/market/listings/mine")).body as { mine: boolean }[]).every(
        (l) => l.mine,
      ),
    ).toBe(true);
  });

  it("car: mine for the owner only", async () => {
    const owner = await person("Car Owner Owned");
    const other = await person("Car Viewer Owned");
    const car = (
      await owner.client.call("POST", "/garage/cars", { make: "Mazda", model: "MX-5", year: 1995 })
    ).body as { id: string; mine: boolean };
    expect(car.mine).toBe(true);
    expect((await owner.client.call("GET", `/garage/cars/${car.id}`)).body.mine).toBe(true);
    expect((await other.client.call("GET", `/garage/cars/${car.id}`)).body.mine).toBe(false);
    expect(
      ((await other.client.call("GET", `/garage/people/${owner.id}`)).body as { mine: boolean }[])[0]?.mine,
    ).toBe(false);
    expect(((await owner.client.call("GET", "/garage/me")).body as { mine: boolean }[])[0]?.mine).toBe(true);
  });

  it("profile: isMe on my own profile only", async () => {
    const me = await person("Me Owned");
    const other = await person("Them Owned");
    expect((await me.client.call("GET", "/people/me")).body.isMe).toBe(true);
    expect((await me.client.call("GET", `/people/id/${me.id}`)).body.isMe).toBe(true);
    expect((await me.client.call("GET", `/people/id/${other.id}`)).body.isMe).toBe(false);
  });

  it("chat messages: mine for the sender only", async () => {
    const a = await person("Chat A Owned");
    const b = await person("Chat B Owned");
    await follow(b.client, a.id);
    const chat = (await a.client.call("POST", "/chats", { to: b.id })).body as { id: string };
    const sent = await send(a.client, chat.id, "hello");
    expect(sent.mine).toBe(true);
    await b.client.call("PUT", `/chats/${chat.id}/messages/${sent.id}/reaction`, { emoji: "👍" });
    type T = { items: { mine: boolean; myReaction: string | null }[] };
    const seen = (await b.client.call("GET", `/chats/${chat.id}`)).body as T;
    expect(seen.items.map((m) => [m.mine, m.myReaction])).toEqual([[false, "👍"]]);
    const mine = (await a.client.call("GET", `/chats/${chat.id}`)).body as T;
    expect(mine.items.map((m) => [m.mine, m.myReaction])).toEqual([[true, null]]);
  });

  it("group members: the actions I may take follow the owner/moderator rules; muted is decided here", async () => {
    const owner = await person("G Owner Owned");
    const mod = await person("G Mod Owned");
    const member = await person("G Member Owned");
    const group = (
      await owner.client.call("POST", "/groups", { name: "Owned Members Club", visibility: "public" })
    ).body as { id: string; me: { muted: boolean } };
    expect(group.me.muted).toBe(false);
    for (const p of [mod, member]) await p.client.call("POST", `/groups/${group.id}/join`);
    await owner.client.call("POST", `/groups/${group.id}/members/${mod.id}`, { action: "moderator" });
    await owner.client.call("POST", `/groups/${group.id}/members/${member.id}`, { action: "mute", hours: 2 });

    type M = { id: string; actions: string[]; muted: boolean };
    const list = async (c: Client) =>
      new Map(
        ((await c.call("GET", `/groups/${group.id}/members`)).body as { members: M[] }).members.map((m) => [
          m.id,
          m,
        ]),
      );
    const byOwner = await list(owner.client);
    expect(byOwner.get(owner.id)?.actions).toEqual([]); // not yourself
    expect(byOwner.get(mod.id)?.actions).toEqual(["mute", "remove", "ban", "member", "owner"]);
    expect(byOwner.get(member.id)).toMatchObject({
      actions: ["unmute", "remove", "ban", "moderator", "owner"],
      muted: true,
    });
    const byMod = await list(mod.client);
    expect(byMod.get(owner.id)?.actions).toEqual([]);
    expect(byMod.get(mod.id)?.actions).toEqual([]);
    expect(byMod.get(member.id)?.actions).toEqual(["unmute", "remove", "ban"]);
    const byMember = await list(member.client);
    expect([...byMember.values()].every((m) => m.actions.length === 0)).toBe(true);
    expect((await member.client.call("GET", `/groups/${group.id}`)).body.me).toMatchObject({
      muted: true,
      canModerate: false,
    });
    expect((await mod.client.call("GET", `/groups/${group.id}`)).body.me.canModerate).toBe(true);
    expect((await owner.client.call("GET", `/groups/${group.id}`)).body.me.canModerate).toBe(true);
  });

  it("group requests: moderators may approve or reject", async () => {
    const owner = await person("Req Owner Owned");
    const asker = await person("Req Asker Owned");
    const group = (
      await owner.client.call("POST", "/groups", { name: "Owned Private Club", visibility: "private" })
    ).body as { id: string };
    await asker.client.call("POST", `/groups/${group.id}/join`);
    const pending = (await owner.client.call("GET", `/groups/${group.id}/members?which=pending`)).body as {
      members: { id: string; actions: string[] }[];
    };
    expect(pending.members.find((m) => m.id === asker.id)?.actions).toEqual(["approve", "reject"]);
  });

  it("group suggestions leave out groups I'm already in; search still finds them", async () => {
    const owner = await person("Sugg Owner Owned");
    const fan = await person("Sugg Fan Owned");
    const group = (
      await owner.client.call("POST", "/groups", { name: "Owned Suggest Club", visibility: "public" })
    ).body as { id: string };
    type L = { groups: { id: string }[] };
    expect(((await owner.client.call("GET", "/groups")).body as L).groups.map((g) => g.id)).not.toContain(
      group.id,
    );
    expect(
      ((await owner.client.call("GET", "/groups?q=owned%20suggest")).body as L).groups.map((g) => g.id),
    ).toContain(group.id);
    await fan.client.call("POST", `/groups/${group.id}/join`);
    expect(((await fan.client.call("GET", "/groups")).body as L).groups.map((g) => g.id)).not.toContain(
      group.id,
    );
  });
});

describe("one inbox from the API", () => {
  type Item = {
    type: "chat" | "market";
    at: string;
    unread: boolean;
    chat?: { id: string };
    conversation?: { id: string };
  };
  type Inbox = { items: Item[]; unreadCount: number; requests: { count: number; preview: { id: string }[] } };

  it("merges chats and market chats newest first, counts unread, keeps requests apart, hides blocked", async () => {
    const me = await person("Inbox Me Owned");
    const friend = await person("Inbox Friend Owned");
    const seller = await person("Inbox Seller Owned");
    const stranger = await person("Inbox Stranger Owned");
    const troll = await person("Inbox Troll Owned");

    // 1. A chat with a friend (I follow them, so their chat opens), they write last: unread.
    await follow(me.client, friend.id);
    const chat = (await friend.client.call("POST", "/chats", { to: me.id })).body as { id: string };
    await send(friend.client, chat.id, "Coffee?");

    // 2. A market chat: I ask about a listing, the seller answers: unread, and newer.
    const listing = (
      await seller.client.call("POST", "/market/listings", {
        category: "part",
        title: "Inbox test seats",
        partType: "interior",
        condition: "used",
        price: 200,
        currency: "JOD",
        city: "Amman",
      })
    ).body as { id: string };
    const conv = (
      await me.client.call("POST", `/market/listings/${listing.id}/messages`, { body: "Still there?" })
    ).body as { id: string };
    await seller.client.call("POST", `/market/conversations/${conv.id}/messages`, { body: "Yes" });

    // 3. A request from a stranger: not in the list, counted apart.
    const request = (await stranger.client.call("POST", "/chats", { to: me.id })).body as { id: string };
    await send(stranger.client, request.id, "Hi, nice car");

    // 4. A chat with someone I then block: gone from the inbox.
    await follow(me.client, troll.id);
    const bad = (await troll.client.call("POST", "/chats", { to: me.id })).body as { id: string };
    await send(troll.client, bad.id, "hey");
    await me.client.call("PUT", `/people/id/${troll.id}/block`);

    const inbox = (await me.client.call("GET", "/inbox")).body as Inbox;
    const keys = inbox.items.map((i) =>
      i.type === "chat" ? `chat:${i.chat!.id}` : `market:${i.conversation!.id}`,
    );
    expect(keys).toEqual([`market:${conv.id}`, `chat:${chat.id}`]);
    const ats = inbox.items.map((i) => i.at);
    expect([...ats].sort().reverse()).toEqual(ats);
    expect(inbox.items.every((i) => i.unread)).toBe(true);
    expect(inbox.unreadCount).toBe(2);
    expect(inbox.requests.count).toBe(1);
    expect(inbox.requests.preview.map((r) => r.id)).toEqual([request.id]);

    // The tab badge: unread chats + market chats + waiting requests.
    expect((await me.client.call("GET", "/inbox/badge")).body).toEqual({ count: 3 });

    // Reading the market chat clears its unread.
    await me.client.call("GET", `/market/conversations/${conv.id}/messages`);
    const after = (await me.client.call("GET", "/inbox")).body as Inbox;
    expect(after.unreadCount).toBe(1);
    expect(after.items.find((i) => i.type === "market")?.unread).toBe(false);

    // The old endpoints keep working.
    expect((await me.client.call("GET", "/chats?box=inbox")).status).toBe(200);
    expect((await me.client.call("GET", "/market/conversations")).status).toBe(200);
    expect((await me.client.call("GET", "/inbox")).headers.get("cache-control") ?? "").not.toContain(
      "public",
    );
  });

  it("needs a session", async () => {
    expect((await new Client().call("GET", "/inbox")).status).toBe(401);
  });
});
