import { describe, expect, it } from "vitest";
import { Client, DEV_CODE, eventually, uniqueEmail } from "./helpers";

async function person(name: string) {
  const client = new Client();
  const res = await client.call("POST", "/auth/sign-up", {
    displayName: name,
    email: uniqueEmail(),
    password: "correct-horse-battery",
  });
  expect(res.status).toBe(201);
  const id = res.body.id as string;
  // The profile is made from the sign-up event, a moment later.
  await eventually(async () => ((await client.call("GET", "/people/me")).status === 200 ? true : undefined));
  return { client, id };
}

describe("blocking", () => {
  it("hides each other's posts and comments, ends follows, and stops comments both ways", async () => {
    const lina = await person("Lina Blocker");
    const troll = await person("Troll Blocked");
    const linaPost = await lina.client.call("POST", "/posts", { body: "My E30 restoration" });
    const trollPost = await troll.client.call("POST", "/posts", { body: "Rude post" });
    await troll.client.call("POST", `/posts/${linaPost.body.id}/comments`, { body: "first!" });
    await lina.client.call("PUT", `/people/id/${troll.id}/follow`);
    await troll.client.call("PUT", `/people/id/${lina.id}/follow`);

    const blocked = await lina.client.call("PUT", `/people/id/${troll.id}/block`);
    expect(blocked.body).toEqual({ blockedByMe: true });

    // Lina sees "blocked" on their profile; to them, Lina looks like she doesn't exist.
    const theirs = await lina.client.call("GET", `/people/id/${troll.id}`);
    expect(theirs.body).toMatchObject({ blockedByMe: true, followedByMe: false });
    expect((await troll.client.call("GET", `/people/id/${lina.id}`)).status).toBe(404);

    // Feeds, the post page and comments hide them (the posts module learns through an event).
    await eventually(async () => {
      const feed = await lina.client.call("GET", "/posts/feed");
      return feed.body.items.some((p: { id: string }) => p.id === trollPost.body.id) ? undefined : true;
    });
    expect((await lina.client.call("GET", `/posts/${trollPost.body.id}`)).status).toBe(404);
    const comments = await lina.client.call("GET", `/posts/${linaPost.body.id}/comments`);
    expect(comments.body.items).toHaveLength(0);
    const theirFeed = await troll.client.call("GET", "/posts/feed");
    expect(theirFeed.body.items.some((p: { id: string }) => p.id === linaPost.body.id)).toBe(false);

    // No comments, no follows, either way.
    const comment = await troll.client.call("POST", `/posts/${linaPost.body.id}/comments`, { body: "hey" });
    expect(comment.status).toBe(404);
    const back = await lina.client.call("POST", `/posts/${trollPost.body.id}/comments`, { body: "hey" });
    expect(back.status).toBe(404);
    const follow = await troll.client.call("PUT", `/people/id/${lina.id}/follow`);
    expect(follow.status).toBe(403);
    expect(follow.body.fields.person).toBe("person.blocked");

    // Unblocking shows them again.
    await lina.client.call("DELETE", `/people/id/${troll.id}/block`);
    await eventually(async () => {
      const feed = await lina.client.call("GET", "/posts/feed");
      return feed.body.items.some((p: { id: string }) => p.id === trollPost.body.id) ? true : undefined;
    });
  });

  it("stops marketplace messages either way", async () => {
    const seller = await person("Seller Blocks");
    const buyer = await person("Buyer Blocked");
    const listing = await seller.client.call("POST", "/market/listings", {
      category: "part",
      title: "Recaro seats pair",
      partType: "interior",
      condition: "used",
      price: 400,
      currency: "JOD",
      city: "Amman",
    });
    const first = await buyer.client.call("POST", `/market/listings/${listing.body.id}/messages`, {
      body: "Still for sale?",
    });
    expect(first.status).toBe(201);

    await seller.client.call("PUT", `/people/id/${buyer.id}/block`);
    const again = await buyer.client.call("POST", `/market/conversations/${first.body.id}/messages`, {
      body: "Hello?",
    });
    expect(again.status).toBe(403);
    // A new message about the listing: it looks like it doesn't exist (404, the same answer as for a
    // missing listing), not "blocked", both ways.
    const missing = await buyer.client.call("POST", `/market/listings/${crypto.randomUUID()}/messages`, {
      body: "Hi",
    });
    const fresh = await buyer.client.call("POST", `/market/listings/${listing.body.id}/messages`, {
      body: "Hi",
    });
    expect(fresh.status).toBe(404);
    const strip = (body: Record<string, unknown>) => ({ ...body, requestId: undefined });
    expect(strip(fresh.body)).toEqual(strip(missing.body));
    await seller.client.call("DELETE", `/people/id/${buyer.id}/block`);
    await buyer.client.call("PUT", `/people/id/${seller.id}/block`);
    const other = await buyer.client.call("POST", `/market/listings/${listing.body.id}/messages`, {
      body: "Hi",
    });
    expect(other.status).toBe(404);
  });

  it("can't block yourself", async () => {
    const me = await person("Self Blocker");
    expect((await me.client.call("PUT", `/people/id/${me.id}/block`)).status).toBe(400);
  });
});

describe("blocking hides market listings both ways", () => {
  it("takes the blocked person's listing out of the market and its page", async () => {
    const seller = await person("Seller Block");
    const buyer = await person("Buyer Block");
    const listing = (
      await seller.client.call("POST", "/market/listings", {
        kind: "sale",
        category: "part",
        title: "Blocktest rims 18",
        partType: "wheels",
        condition: "used",
        price: 300,
        currency: "JOD",
        city: "Amman",
      })
    ).body as { id: string };
    await eventually(async () =>
      (await buyer.client.call("PUT", `/people/id/${seller.id}/block`)).status === 200 ? true : undefined,
    );
    const browse = (await buyer.client.call("GET", "/market/listings?category=part")).body as {
      items: { id: string }[];
    };
    expect(browse.items.map((item) => item.id)).not.toContain(listing.id);
    expect((await buyer.client.call("GET", `/market/listings/${listing.id}`)).status).toBe(404);
    expect((await seller.client.call("GET", `/market/listings/${listing.id}`)).status).toBe(200);
  });
});

describe("the people you blocked (Settings)", () => {
  it("lists them, newest first, only to you, and unblocking takes them off", async () => {
    const make = async (name: string) => {
      const client = new Client();
      const res = await client.call("POST", "/auth/sign-up", {
        displayName: name,
        email: uniqueEmail(),
        password: "correct-horse-battery",
      });
      await eventually(async () =>
        (await client.call("GET", "/people/me")).status === 200 ? true : undefined,
      );
      return { client, id: res.body.id as string };
    };
    const [me, a, b] = await Promise.all([make("Blocker Me"), make("Blocked A"), make("Blocked B")]);
    await me.client.call("PUT", `/people/id/${a.id}/block`);
    await me.client.call("PUT", `/people/id/${b.id}/block`);
    const list = await me.client.call("GET", "/people/me/blocked");
    expect(list.status).toBe(200);
    expect(list.body.people.map((p: { id: string }) => p.id)).toEqual([b.id, a.id]);
    expect(list.body.people[0]).toMatchObject({ id: b.id, displayName: "Blocked B" });
    // Someone else's list doesn't show mine.
    expect((await a.client.call("GET", "/people/me/blocked")).body.people).toEqual([]);
    await me.client.call("DELETE", `/people/id/${a.id}/block`);
    expect(
      (await me.client.call("GET", "/people/me/blocked")).body.people.map((p: { id: string }) => p.id),
    ).toEqual([b.id]);
  });
});

describe("a block hides the person everywhere, both ways (ADR 0063)", () => {
  type Person = Awaited<ReturnType<typeof person>> & { username: string; car: string; listing: string };
  const ids = (list: { id: string }[]) => list.map((p) => p.id);

  async function seller(name: string): Promise<Person> {
    const p = await person(name);
    const me = await p.client.call("GET", "/people/me");
    await p.client.call("PUT", "/people/me/details", { birthYear: 1990 });
    const car = await p.client.call("POST", "/garage/cars", { make: "Nissan", model: "Silvia", year: 1999 });
    expect(car.status).toBe(201);
    const listing = await p.client.call("POST", "/market/listings", {
      kind: "sale",
      category: "part",
      title: "Exhaust for drifting",
      partType: "engine",
      condition: "used",
      price: 250,
      currency: "JOD",
      city: "Amman",
    });
    expect(listing.status).toBe(201);
    return { ...p, username: me.body.username as string, car: car.body.id, listing: listing.body.id };
  }

  /** What `viewer` can see of `other`, in every place that shows a person. */
  async function seen(viewer: Person, other: Person, friendId: string, tag: string) {
    const c = viewer.client;
    const [byName, mention, search, theirFollowers, theirFollowing, garage, car, listings] =
      await Promise.all([
        c.call("GET", `/people/${other.username}`),
        c.call("GET", `/people/search?q=${encodeURIComponent(tag)}`),
        c.call("GET", `/search?q=${encodeURIComponent(tag)}&tab=people`),
        c.call("GET", `/people/id/${friendId}/followers`),
        c.call("GET", `/people/id/${friendId}/following`),
        c.call("GET", `/garage/people/${other.id}`),
        c.call("GET", `/garage/cars/${other.car}`),
        c.call("GET", `/market/people/${other.id}/listings`),
      ]);
    const [followersOfOther, followingOfOther] = await Promise.all([
      c.call("GET", `/people/id/${other.id}/followers`),
      c.call("GET", `/people/id/${other.id}/following`),
    ]);
    return {
      byName: byName.status,
      byNameBody: byName.body,
      inMention: ids(mention.body).includes(other.id),
      inSearch: ids(search.body.people ?? []).includes(other.id),
      inFriendsFollowers: ids(theirFollowers.body.items).includes(other.id),
      inFriendsFollowing: ids(theirFollowing.body.items).includes(other.id),
      followersOfOther: followersOfOther.body,
      followingOfOther: followingOfOther.body,
      garage: garage.body,
      car: car.status,
      listings: listings.body,
    };
  }

  it("hides profile, search, follow lists, garage, cars and listings, and unblocking shows them again", async () => {
    const tag = `bk${Math.random().toString(36).slice(2, 7)}`;
    const [lina, troll, friend] = await Promise.all([
      seller(`${tag} Lina`),
      seller(`${tag} Troll`),
      person("Common Friend"),
    ]);
    // The friend follows both, and both follow the friend.
    for (const p of [lina, troll]) {
      await friend.client.call("PUT", `/people/id/${p.id}/follow`);
      await p.client.call("PUT", `/people/id/${friend.id}/follow`);
    }
    // Before the block, each sees the other everywhere (search fills a moment later).
    await eventually(async () => {
      const [a, b] = await Promise.all([
        seen(lina, troll, friend.id, tag),
        seen(troll, lina, friend.id, tag),
      ]);
      return a.inSearch && b.inSearch ? true : undefined;
    });
    for (const [viewer, other] of [
      [lina, troll],
      [troll, lina],
    ] as const) {
      expect(await seen(viewer, other, friend.id, tag)).toMatchObject({
        byName: 200,
        inMention: true,
        inSearch: true,
        inFriendsFollowers: true,
        inFriendsFollowing: true,
        followersOfOther: { items: [{ id: friend.id }] },
        followingOfOther: { items: [{ id: friend.id }] },
        garage: [{ id: other.car }],
        car: 200,
        listings: [{ id: other.listing }],
      });
    }

    expect((await lina.client.call("PUT", `/people/id/${troll.id}/block`)).status).toBe(200);

    // A blocked person looks exactly like someone who doesn't exist: a car page is 404, and the
    // lists are empty, as they are for an id nobody has (a 404 there would tell them of the block).
    const nobody = crypto.randomUUID();
    const empty = { items: [], nextCursor: null };
    for (const path of [`/garage/people/${nobody}`, `/market/people/${nobody}/listings`])
      expect((await troll.client.call("GET", path)).body).toEqual([]);
    expect((await troll.client.call("GET", `/people/id/${nobody}/followers`)).body).toEqual(empty);
    const hidden = {
      inMention: false,
      inSearch: false,
      inFriendsFollowers: false,
      inFriendsFollowing: false,
      followersOfOther: empty,
      followingOfOther: empty,
      garage: [],
      car: 404,
      listings: [],
    };
    // To the blocked person, the blocker doesn't exist.
    expect(await seen(troll, lina, friend.id, tag)).toMatchObject({ ...hidden, byName: 404 });
    // The blocker still finds the profile by username to unblock (like /people/id/:id), and nothing else.
    const linaSees = await seen(lina, troll, friend.id, tag);
    expect(linaSees).toMatchObject({ ...hidden, byName: 200 });
    expect(linaSees.byNameBody).toMatchObject({ id: troll.id, blockedByMe: true, followedByMe: false });
    // Other people still see both.
    const friendSees = await seen(friend as Person, lina, friend.id, tag);
    expect(friendSees).toMatchObject({
      byName: 200,
      garage: [{ id: lina.car }],
      car: 200,
      listings: [{ id: lina.listing }],
    });

    await lina.client.call("DELETE", `/people/id/${troll.id}/block`);
    expect(await seen(troll, lina, friend.id, tag)).toMatchObject({
      byName: 200,
      inMention: true,
      inSearch: true,
      inFriendsFollowers: true,
      garage: [{ id: lina.car }],
      car: 200,
      listings: [{ id: lina.listing }],
    });
  }, 60_000);
});

describe("follow lists with a bad cursor", () => {
  it("start from the first page instead of failing", async () => {
    const me = await person("Cursor Checker");
    for (const direction of ["followers", "following"]) {
      const res = await me.client.call("GET", `/people/id/${me.id}/${direction}?cursor=%25%25not-base64`);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ items: [], nextCursor: null });
    }
  });
});

describe("a block also hides the person in search, group members, saved and shared listings", () => {
  async function member(name: string, tag: string) {
    const p = await person(name);
    await p.client.call("PUT", "/people/me/details", { birthYear: 1990 });
    const listing = await p.client.call("POST", "/market/listings", {
      kind: "sale",
      category: "part",
      title: `${tag} coilovers`,
      partType: "other",
      condition: "used",
      price: 500,
      currency: "JOD",
      city: "Amman",
    });
    expect(listing.status).toBe(201);
    return { ...p, listing: listing.body.id as string };
  }
  type Member = Awaited<ReturnType<typeof member>>;
  type Card = { author: { id: string }; shared?: { id: string; available: boolean } | null };
  const ids = (list: { id: string }[]) => list.map((item) => item.id);

  /** What `viewer` sees of `other`: search (listings tab and "All"), members, saved, shared cards. */
  async function sees(viewer: Member, other: Member, groupId: string, tag: string) {
    const q = encodeURIComponent(tag);
    const [search, all, members, saved, posts] = await Promise.all([
      viewer.client.call("GET", `/search?q=${q}&tab=listings`),
      viewer.client.call("GET", `/search?q=${q}&tab=all`),
      viewer.client.call("GET", `/groups/${groupId}/members`),
      viewer.client.call("GET", "/market/saved"),
      viewer.client.call("GET", `/groups/${groupId}/posts`),
    ]);
    for (const res of [search, all, members, saved, posts]) expect(res.status).toBe(200);
    const card = (posts.body.items as Card[]).find((p) => p.shared?.id === other.listing);
    return {
      inSearch: ids(search.body.listings).includes(other.listing),
      inAllListings: ids(all.body.listings).includes(other.listing),
      inAllPeople: ids(all.body.people).includes(other.id),
      inMembers: ids(members.body.members).includes(other.id),
      inSaved: ids(saved.body.listings).includes(other.listing),
      cardAvailable: card?.shared?.available ?? null,
    };
  }
  const all = {
    inSearch: true,
    inAllListings: true,
    inAllPeople: true,
    inMembers: true,
    inSaved: true,
    cardAvailable: true,
  };
  const none = { ...all, inSearch: false, inAllListings: false, inAllPeople: false, inSaved: false };

  for (const who of ["the group owner", "the other person"] as const) {
    it(`hides them both ways when ${who} blocks, and unblocking shows them again`, async () => {
      const tag = `bl${Math.random().toString(36).slice(2, 8)}`;
      const [lina, troll, friend] = await Promise.all([
        member(`${tag} Lina`, tag),
        member(`${tag} Troll`, tag),
        member(`${tag} Friend`, tag),
      ]);
      // Lina owns the group (a moderator); Troll and the friend are plain members.
      const group = await lina.client.call("POST", "/groups", { name: `${tag} club`, visibility: "public" });
      expect(group.status).toBe(201);
      const groupId = group.body.id as string;
      for (const p of [troll, friend]) await p.client.call("POST", `/groups/${groupId}/join`);
      // Each saves the other's listing, and the friend shares both into the group, before the block.
      await lina.client.call("PUT", `/market/listings/${troll.listing}/save`);
      await troll.client.call("PUT", `/market/listings/${lina.listing}/save`);
      for (const p of [lina, troll]) {
        await friend.client.call("PUT", `/market/listings/${p.listing}/save`);
        const shared = await friend.client.call("POST", "/chats/share", {
          kind: "listing",
          id: p.listing,
          groups: [groupId],
        });
        expect(shared.body.groups).toEqual({ sent: [groupId], failed: [] });
      }
      // Search fills a moment later.
      await eventually(async () => {
        const [a, b] = await Promise.all([sees(lina, troll, groupId, tag), sees(troll, lina, groupId, tag)]);
        return a.inSearch && b.inSearch && a.inAllPeople && b.inAllPeople ? true : undefined;
      });
      expect(await sees(lina, troll, groupId, tag)).toEqual(all);
      expect(await sees(troll, lina, groupId, tag)).toEqual(all);

      const [blocker, blocked] = who === "the group owner" ? [lina, troll] : [troll, lina];
      expect((await blocker.client.call("PUT", `/people/id/${blocked.id}/block`)).status).toBe(200);
      // Troll (not a moderator) doesn't see Lina anywhere; a shared card of her listing is unavailable.
      expect(await sees(troll, lina, groupId, tag)).toEqual({
        ...none,
        inMembers: false,
        cardAvailable: false,
      });
      // Lina is a moderator, so Troll stays in her members list (to remove or ban); nothing else.
      expect(await sees(lina, troll, groupId, tag)).toEqual({ ...none, cardAvailable: false });
      // Other people still see both.
      expect(await sees(friend, lina, groupId, tag)).toEqual(all);
      expect(await sees(friend, troll, groupId, tag)).toEqual(all);
      // Saving or sharing the other one's listing looks like it doesn't exist (404), both ways.
      for (const [me, other] of [
        [lina, troll],
        [troll, lina],
      ] as const) {
        expect((await me.client.call("PUT", `/market/listings/${other.listing}/save`)).status).toBe(404);
        const targets = await me.client.call("GET", `/chats/share/targets?kind=listing&id=${other.listing}`);
        expect(targets.status).toBe(404);
        for (const target of [{ groups: [groupId] }, { to: [friend.id] }])
          expect(
            (await me.client.call("POST", "/chats/share", { kind: "listing", id: other.listing, ...target }))
              .status,
          ).toBe(404);
      }

      await blocker.client.call("DELETE", `/people/id/${blocked.id}/block`);
      expect(await sees(lina, troll, groupId, tag)).toEqual(all);
      expect(await sees(troll, lina, groupId, tag)).toEqual(all);
    }, 60_000);
  }

  it("moderators still see and handle people they have a block with: requests, members and bans", async () => {
    for (const ownerBlocks of [true, false]) {
      const [owner, troll] = await Promise.all([person("Mod Owner"), person("Mod Troll")]);
      const group = await owner.client.call("POST", "/groups", {
        name: `Private ${Math.random().toString(36).slice(2, 7)}`,
        visibility: "private",
      });
      const groupId = group.body.id as string;
      const list = async (client: Client, which: string) =>
        ids((await client.call("GET", `/groups/${groupId}/members?which=${which}`)).body.members ?? []);
      const act = (action: string) =>
        owner.client.call("POST", `/groups/${groupId}/members/${troll.id}`, { action });

      expect((await troll.client.call("POST", `/groups/${groupId}/join`)).body.me.status).toBe("pending");
      const [blocker, blocked] = ownerBlocks ? [owner, troll] : [troll, owner];
      expect((await blocker.client.call("PUT", `/people/id/${blocked.id}/block`)).status).toBe(200);

      // The request is still in the moderator's list, and can be approved.
      expect(await list(owner.client, "pending")).toContain(troll.id);
      expect((await act("approve")).status).toBeLessThan(300);
      expect(await list(owner.client, "active")).toContain(troll.id);
      // Troll, a plain member, doesn't see the owner in the members list.
      const theirs = await list(troll.client, "active");
      expect(theirs).toContain(troll.id);
      expect(theirs).not.toContain(owner.id);
      // Banned: still in the moderator's banned list, and can be unbanned.
      expect((await act("ban")).status).toBeLessThan(300);
      expect(await list(owner.client, "banned")).toContain(troll.id);
      expect((await act("unban")).status).toBeLessThan(300);
      expect(await list(owner.client, "banned")).not.toContain(troll.id);
    }
  }, 60_000);

  it("co-moderators see them too, and so does a member made moderator later", async () => {
    for (const modBlocks of [true, false]) {
      const [owner, comod, later, troll] = await Promise.all([
        person("Group Owner"),
        person("Co Moderator"),
        person("Later Moderator"),
        person("Group Troll"),
      ]);
      const group = await owner.client.call("POST", "/groups", {
        name: `Private ${Math.random().toString(36).slice(2, 7)}`,
        visibility: "private",
      });
      const groupId = group.body.id as string;
      const list = async (client: Client, which: string) =>
        ids((await client.call("GET", `/groups/${groupId}/members?which=${which}`)).body.members ?? []);
      const act = (client: Client, target: string, action: string) =>
        client.call("POST", `/groups/${groupId}/members/${target}`, { action });
      for (const p of [comod, later]) {
        await p.client.call("POST", `/groups/${groupId}/join`);
        expect((await act(owner.client, p.id, "approve")).status).toBeLessThan(300);
      }
      expect((await act(owner.client, comod.id, "moderator")).status).toBeLessThan(300);
      await troll.client.call("POST", `/groups/${groupId}/join`);
      // Both the co-moderator and the later one have a block with the troll (one way or the other).
      for (const p of [comod, later]) {
        const [blocker, blocked] = modBlocks ? [p, troll] : [troll, p];
        expect((await blocker.client.call("PUT", `/people/id/${blocked.id}/block`)).status).toBe(200);
      }

      // The co-moderator (role moderator, not owner) sees the request and approves it.
      expect(await list(comod.client, "pending")).toContain(troll.id);
      expect((await act(comod.client, troll.id, "approve")).status).toBeLessThan(300);
      expect(await list(comod.client, "active")).toContain(troll.id);
      // A plain member doesn't see the troll, and the troll sees neither of them.
      expect(await list(later.client, "active")).not.toContain(troll.id);
      const trolls = await list(troll.client, "active");
      expect(trolls).not.toContain(comod.id);
      expect(trolls).not.toContain(later.id);
      // Made moderator later: now they see the troll.
      expect((await act(owner.client, later.id, "moderator")).status).toBeLessThan(300);
      expect(await list(later.client, "active")).toContain(troll.id);
      // Banned and unbanned by a co-moderator; both moderators see the ban.
      expect((await act(comod.client, troll.id, "ban")).status).toBeLessThan(300);
      expect(await list(comod.client, "banned")).toContain(troll.id);
      expect(await list(later.client, "banned")).toContain(troll.id);
      expect((await act(later.client, troll.id, "unban")).status).toBeLessThan(300);
      expect(await list(comod.client, "banned")).not.toContain(troll.id);
    }
  }, 60_000);
});

describe("follow lists leave out hidden accounts", () => {
  it("someone waiting for deletion is not in anyone's followers or following, and comes back if they return", async () => {
    const leaving = new Client();
    const email = uniqueEmail();
    const res = await leaving.call("POST", "/auth/sign-up", {
      displayName: "Leaving Follower",
      email,
      password: "correct-horse-battery",
    });
    const leavingId = res.body.id as string;
    await eventually(async () =>
      (await leaving.call("GET", "/people/me")).status === 200 ? true : undefined,
    );
    const star = await person("Followed Star");
    const fan = await person("Other Viewer");
    await leaving.call("PUT", `/people/id/${star.id}/follow`);
    await star.client.call("PUT", `/people/id/${leavingId}/follow`);
    const lists = async () => {
      const [followers, following] = await Promise.all([
        fan.client.call("GET", `/people/id/${star.id}/followers`),
        fan.client.call("GET", `/people/id/${star.id}/following`),
      ]);
      return {
        inFollowers: followers.body.items.some((p: { id: string }) => p.id === leavingId),
        inFollowing: following.body.items.some((p: { id: string }) => p.id === leavingId),
      };
    };
    expect(await lists()).toEqual({ inFollowers: true, inFollowing: true });

    await leaving.call("POST", "/auth/delete/code");
    expect((await leaving.call("POST", "/auth/delete", { code: DEV_CODE })).status).toBe(200);
    await eventually(async () =>
      (await fan.client.call("GET", `/people/id/${leavingId}`)).status === 404 ? true : undefined,
    );
    expect(await lists()).toEqual({ inFollowers: false, inFollowing: false });
    // The person's own lists from the star's side too.
    const starOwn = await star.client.call("GET", `/people/id/${star.id}/followers`);
    expect(starOwn.body.items.some((p: { id: string }) => p.id === leavingId)).toBe(false);

    // Signing in again within 30 days cancels the deletion: they show again.
    await new Client().call("POST", "/auth/sign-in", { email, password: "correct-horse-battery" });
    await eventually(async () =>
      (await fan.client.call("GET", `/people/id/${leavingId}`)).status === 200 ? true : undefined,
    );
    expect(await lists()).toEqual({ inFollowers: true, inFollowing: true });
  });
});
