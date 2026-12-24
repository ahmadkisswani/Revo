import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from "@revo/contracts";
import { describe, expect, it } from "vitest";
import { BASE, Client, eventually, uniqueEmail } from "./helpers";

/** Sharing posts and Market listings into groups, and the share sheet's list (ADR 0051). */

async function person(name: string) {
  const client = new Client(true, 1990);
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
  return ((await res.json()) as { id: string }).id;
}

async function group(owner: Client, name: string, visibility: "public" | "private" = "public") {
  return ((await owner.call("POST", "/groups", { name, visibility })).body as { id: string }).id;
}

type Shared = { kind: string; id: string; url: string; available: boolean } | null;
type FeedPost = { id: string; body: string | null; author: { id: string }; shared?: Shared };
const groupFeed = async (client: Client, groupId: string) =>
  ((await client.call("GET", `/groups/${groupId}/posts`)).body as { items: FeedPost[] }).items;

const share = (client: Client, body: Record<string, unknown>) => client.call("POST", "/chats/share", body);

describe("share into groups", () => {
  it("a member shares a post into a group and to a person in one call; the group gets a post with a card", async () => {
    const [me, owner, friend] = await Promise.all([
      person("Group Sharer"),
      person("Group Owner"),
      person("Group Friend"),
    ]);
    const g = await group(owner.client, "E46 Share Club");
    await me.client.call("POST", `/groups/${g}/join`);
    const original = await post(owner.client, "Track day photos");

    const res = await share(me.client, {
      kind: "post",
      id: original,
      to: [friend.id],
      groups: [g],
      note: "Look at this one",
    });
    expect(res.status).toBe(200);
    expect(res.body.sent).toEqual([friend.id]);
    expect(res.body.groups).toEqual({ sent: [g], failed: [] });

    const items = await groupFeed(owner.client, g);
    const shared = items.find((p) => p.author.id === me.id)!;
    expect(shared.body).toBe("Look at this one");
    expect(shared.shared).toEqual({ kind: "post", id: original, url: `/posts/${original}`, available: true });

    // Normal posts say nothing about sharing.
    const plain = (await owner.client.call("GET", `/posts/${original}`)).body as FeedPost;
    expect(plain.shared ?? null).toBeNull();
  });

  it("shares a Market listing into a group without a note", async () => {
    const [seller, owner] = await Promise.all([person("Group Seller"), person("Listing Group Owner")]);
    const g = await group(owner.client, "Parts Club");
    await seller.client.call("POST", `/groups/${g}/join`);
    const listing = (
      await seller.client.call("POST", "/market/listings", {
        category: "part",
        title: "BBS wheels",
        partType: "wheels",
        condition: "used",
        price: 900,
        currency: "JOD",
        city: "Amman",
      })
    ).body as { id: string };
    const res = await share(seller.client, { kind: "listing", id: listing.id, groups: [g] });
    expect(res.body.groups).toEqual({ sent: [g], failed: [] });
    const shared = (await groupFeed(owner.client, g)).find((p) => p.author.id === seller.id)!;
    expect(shared.body).toBeNull();
    expect(shared.shared).toMatchObject({ kind: "listing", id: listing.id, available: true });
  });

  it("refuses groups you're not in, are muted in or are banned from", async () => {
    const [me, owner] = await Promise.all([person("Refused Sharer"), person("Refusing Owner")]);
    const [outside, muted, banned] = await Promise.all([
      group(owner.client, "Not Mine Club"),
      group(owner.client, "Muted Club"),
      group(owner.client, "Banned Club"),
    ]);
    for (const g of [muted, banned]) await me.client.call("POST", `/groups/${g}/join`);
    await owner.client.call("POST", `/groups/${muted}/members/${me.id}`, { action: "mute", hours: 2 });
    await owner.client.call("POST", `/groups/${banned}/members/${me.id}`, { action: "ban" });
    const original = await post(me.client, "Something nice");

    const res = await share(me.client, { kind: "post", id: original, groups: [outside, muted, banned] });
    expect(res.status).toBe(200);
    expect(res.body.groups.sent).toEqual([]);
    expect([...res.body.groups.failed].sort()).toEqual([outside, muted, banned].sort());
    for (const g of [outside, muted]) expect(await groupFeed(owner.client, g)).toEqual([]);

    // The share sheet only offers groups you may post in.
    const targets = (await me.client.call("GET", "/chats/share/targets")).body as {
      groups: { id: string }[];
    };
    const ids = targets.groups.map((t) => t.id);
    expect(ids).not.toContain(outside);
    expect(ids).not.toContain(muted);
    expect(ids).not.toContain(banned);
  });

  it("a post in a private group can't leave that group", async () => {
    const [me, owner, friend] = await Promise.all([
      person("Private Sharer"),
      person("Private Owner"),
      person("Private Friend"),
    ]);
    const secret = await group(owner.client, "Secret Supra Club", "private");
    const other = await group(me.client, "My Open Club");
    await owner.client.call("POST", `/groups/${secret}/members/${me.id}`, { action: "invite" });
    await me.client.call("POST", `/groups/${secret}/join`);
    const inside = await post(owner.client, "Members only photo", secret);

    const out = await share(me.client, { kind: "post", id: inside, to: [friend.id], groups: [other] });
    expect(out.status).toBe(200);
    expect(out.body.sent).toEqual([]);
    expect(out.body.failed).toEqual([friend.id]);
    expect(out.body.groups).toEqual({ sent: [], failed: [other] });
    expect(await groupFeed(me.client, other)).toEqual([]);

    // Into the same group is fine.
    const same = await share(me.client, { kind: "post", id: inside, groups: [secret] });
    expect(same.body.groups).toEqual({ sent: [secret], failed: [] });

    // The sheet is told: only this group, no people.
    const targets = (await me.client.call("GET", `/chats/share/targets?kind=post&id=${inside}`)).body as {
      people: unknown[];
      groups: { id: string }[];
      onlyGroup: string | null;
    };
    expect(targets.onlyGroup).toBe(secret);
    expect(targets.people).toEqual([]);
    expect(targets.groups.map((g) => g.id)).toEqual([secret]);
  });

  it("the card says unavailable when the original is deleted", async () => {
    const [me, author] = await Promise.all([person("Gone Sharer"), person("Gone Author")]);
    const g = await group(me.client, "Gone Club");
    const original = await post(author.client, "Soon deleted");
    await share(me.client, { kind: "post", id: original, groups: [g], note: "Nice" });
    expect((await author.client.call("DELETE", `/posts/${original}`)).status).toBe(204);
    const shared = (await groupFeed(me.client, g)).find((p) => p.author.id === me.id)!;
    expect(shared.shared).toEqual({
      kind: "post",
      id: original,
      url: `/posts/${original}`,
      available: false,
    });
  });

  it("the same thing isn't posted twice into the same group", async () => {
    const me = await person("Twice Sharer");
    const g = await group(me.client, "Twice Club");
    const original = await post(me.client, "Once is enough");
    expect((await share(me.client, { kind: "post", id: original, groups: [g] })).body.groups.sent).toEqual([
      g,
    ]);
    const again = await share(me.client, { kind: "post", id: original, groups: [g] });
    expect(again.body.groups).toEqual({ sent: [], failed: [g] });
    expect((await groupFeed(me.client, g)).filter((p) => p.shared).length).toBe(1);
  });

  it("checks the note like any post, and needs someone or some group", async () => {
    const me = await person("Note Sharer");
    const g = await group(me.client, "Note Club");
    const original = await post(me.client, "Clean post");
    const bad = await share(me.client, { kind: "post", id: original, groups: [g], note: "fuck this" });
    expect(bad.status).toBe(422);
    expect(await groupFeed(me.client, g)).toEqual([]);
    expect((await share(me.client, { kind: "post", id: original })).status).toBe(400);
  });
});

describe("share sheet targets", () => {
  it("lists my groups and people, with people who drive the same car first and marked", async () => {
    const [me, sameCar, otherCar, noCar] = await Promise.all([
      person("Target Me"),
      person("Target Same"),
      person("Target Other"),
      person("Target None"),
    ]);
    await me.client.call("POST", "/garage/cars", { make: "BMW", model: "330i", year: 2003 });
    await sameCar.client.call("POST", "/garage/cars", { make: "bmw", model: "330I ", year: 2005 });
    await otherCar.client.call("POST", "/garage/cars", { make: "Toyota", model: "Supra", year: 1998 });
    // Followed in this order, so without the car mark "Same" would come last.
    for (const p of [sameCar, otherCar, noCar]) await me.client.call("PUT", `/people/id/${p.id}/follow`);
    const g = await group(me.client, "Target Club");

    const targets = (await me.client.call("GET", "/chats/share/targets")).body as {
      people: { id: string; name: string; sameCar: string | null }[];
      groups: { id: string; name: string }[];
      onlyGroup: string | null;
    };
    expect(targets.onlyGroup).toBeNull();
    expect(targets.groups.map((x) => x.id)).toContain(g);
    const ids = targets.people.map((p) => p.id);
    expect(ids).not.toContain(me.id);
    expect(ids[0]).toBe(sameCar.id);
    expect(targets.people[0]!.sameCar).toBe("BMW 330i");
    expect(targets.people.find((p) => p.id === otherCar.id)!.sameCar).toBeNull();
    expect(targets.people.find((p) => p.id === noCar.id)!.sameCar).toBeNull();

    // Searching finds people by name and my groups by name.
    const found = (await me.client.call("GET", "/chats/share/targets?q=Target%20Oth")).body as {
      people: { id: string }[];
      groups: { id: string }[];
    };
    expect(found.people.map((p) => p.id)).toEqual([otherCar.id]);
    expect(found.groups).toEqual([]);
    const club = (await me.client.call("GET", "/chats/share/targets?q=target%20cl")).body as {
      groups: { id: string }[];
    };
    expect(club.groups.map((x) => x.id)).toEqual([g]);
  });
});
