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
  return { status: res.status, id: ((await res.json().catch(() => ({}))) as { id?: string }).id };
}

const act = (client: Client, groupId: string, target: string, action: string, hours?: number) =>
  client.call("POST", `/groups/${groupId}/members/${target}`, { action, hours });

describe("groups", () => {
  it("public: anyone joins and reads; only members post; group posts stay out of the main feed", async () => {
    const owner = await person("Owner Pub");
    const fan = await person("Fan Pub");
    const group = (
      await owner.client.call("POST", "/groups", {
        name: "BMW E46 Jordan",
        visibility: "public",
        make: "BMW",
        model: "E46",
      })
    ).body as { id: string };
    expect((await post(fan.client, "hi", group.id)).status).toBe(403);
    expect(
      ((await fan.client.call("POST", `/groups/${group.id}/join`)).body as { me: { status: string } }).me
        .status,
    ).toBe("active");
    const made = await post(fan.client, "My E46 at the track", group.id);
    expect(made.status).toBe(201);
    const posts = (await owner.client.call("GET", `/groups/${group.id}/posts`)).body as {
      items: { id: string }[];
    };
    expect(posts.items.map((p) => p.id)).toContain(made.id);
    const feed = (await owner.client.call("GET", "/posts/feed?scope=everyone&limit=20")).body as {
      items: { id: string }[];
    };
    expect(feed.items.map((p) => p.id)).not.toContain(made.id);
    const found = (await fan.client.call("GET", "/groups?q=e46")).body as { groups: { id: string }[] };
    expect(found.groups.map((g) => g.id)).toContain(group.id);
  });

  it("private: join asks first; outsiders can't see posts, members or the post page", async () => {
    const owner = await person("Owner Priv");
    const asker = await person("Asker Priv");
    const group = (
      await owner.client.call("POST", "/groups", { name: "Supra Owners Club", visibility: "private" })
    ).body as { id: string };
    const secret = await post(owner.client, "Members-only meet location", group.id);
    expect(
      ((await asker.client.call("POST", `/groups/${group.id}/join`)).body as { me: { status: string } }).me
        .status,
    ).toBe("pending");
    expect((await asker.client.call("GET", `/groups/${group.id}/posts`)).status).toBe(404);
    expect((await asker.client.call("GET", `/groups/${group.id}/members`)).status).toBe(404);
    expect((await asker.client.call("GET", `/posts/${secret.id}`)).status).toBe(404);
    expect((await asker.client.call("PUT", `/posts/${secret.id}/like`)).status).toBe(404);
    // Outsiders can't comment either (ADR 0030: one visibility check for every read and write).
    expect(
      (await asker.client.call("POST", `/posts/${secret.id}/comments`, { body: "I found it" })).status,
    ).toBe(404);
    expect(
      ((await owner.client.call("GET", `/posts/${secret.id}`)).body as { commentCount: number }).commentCount,
    ).toBe(0);

    const requests = (await owner.client.call("GET", `/groups/${group.id}/members?which=pending`)).body as {
      members: { id: string }[];
    };
    expect(requests.members.map((m) => m.id)).toContain(asker.id);
    expect((await act(owner.client, group.id, asker.id, "approve")).status).toBe(204);
    expect((await asker.client.call("GET", `/posts/${secret.id}`)).status).toBe(200);
  });

  it("moderators remove posts, mute and ban; only the owner manages moderators", async () => {
    const owner = await person("Owner Mod");
    const mod = await person("Mod Mod");
    const member = await person("Member Mod");
    const group = (
      await owner.client.call("POST", "/groups", { name: "Civic Type R Fans", visibility: "public" })
    ).body as { id: string };
    for (const p of [mod, member]) await p.client.call("POST", `/groups/${group.id}/join`);
    expect((await act(mod.client, group.id, member.id, "moderator")).status).toBe(404);
    expect((await act(owner.client, group.id, mod.id, "moderator")).status).toBe(204);
    expect((await act(mod.client, group.id, owner.id, "remove")).status).toBe(403);

    const bad = await post(member.client, "off-topic spam", group.id);
    expect((await mod.client.call("DELETE", `/posts/${bad.id}`)).status).toBe(204);

    expect((await act(mod.client, group.id, member.id, "mute", 2)).status).toBe(204);
    expect((await post(member.client, "can I post?", group.id)).status).toBe(403);

    expect((await act(mod.client, group.id, member.id, "ban")).status).toBe(204);
    expect((await member.client.call("POST", `/groups/${group.id}/join`)).status).toBe(403);
    expect((await owner.client.call("POST", `/groups/${group.id}/leave`)).status).toBe(409);
  });

  it("puts join requests and invites in Alerts, with the group's name (ADR 0035)", async () => {
    const owner = await person("Owner Alerts");
    const asker = await person("Asker Alerts");
    const friend = await person("Friend Alerts");
    const group = (
      await owner.client.call("POST", "/groups", { name: "Mustang Club", visibility: "private" })
    ).body as { id: string };
    type Page = {
      items: { kind: string; actor: { name: string }; group?: { id: string; name: string } | null }[];
    };

    expect((await asker.client.call("POST", `/groups/${group.id}/join`)).status).toBe(200);
    // Asking again doesn't add a second alert.
    await asker.client.call("POST", `/groups/${group.id}/leave`);
    await asker.client.call("POST", `/groups/${group.id}/join`);
    const ownerAlerts = await eventually(async () => {
      const body = (await owner.client.call("GET", "/alerts")).body as Page;
      return body.items.some((a) => a.kind === "group_request") ? body : undefined;
    });
    expect(ownerAlerts.items.filter((a) => a.kind === "group_request")).toEqual([
      expect.objectContaining({
        actor: expect.objectContaining({ name: "Asker Alerts" }),
        group: { id: group.id, name: "Mustang Club" },
      }),
    ]);

    expect((await act(owner.client, group.id, friend.id, "invite")).status).toBe(204);
    const friendAlerts = await eventually(async () => {
      const body = (await friend.client.call("GET", "/alerts")).body as Page;
      return body.items.length ? body : undefined;
    });
    expect(friendAlerts.items[0]).toMatchObject({
      kind: "group_invite",
      actor: expect.objectContaining({ name: "Owner Alerts" }),
      group: { name: "Mustang Club" },
    });
    expect((await friend.client.call("GET", "/alerts/unread")).body).toMatchObject({ count: 1 });
    await friend.client.call("POST", "/alerts/read");
    expect((await friend.client.call("GET", "/alerts/unread")).body).toMatchObject({ count: 0 });
  });
});

describe("mentions in private groups", () => {
  it("a mention in a private group only alerts members, never outsiders (ADR 0030)", async () => {
    const owner = await person("Owner Mention");
    const member = await person("Member Mention");
    const outsider = await person("Outsider Mention");
    const group = (
      await owner.client.call("POST", "/groups", { name: "Skyline Club", visibility: "private" })
    ).body as { id: string };
    await member.client.call("POST", `/groups/${group.id}/join`);
    expect((await act(owner.client, group.id, member.id, "approve")).status).toBe(204);
    const secret = await post(owner.client, "Members-only meet", group.id);

    const comment = await owner.client.call("POST", `/posts/${secret.id}/comments`, {
      body: "Meet at the old gas station",
      mentions: [member.id, outsider.id],
    });
    expect(comment.status).toBe(201);

    type Page = { items: { kind: string; snippet: string | null }[] };
    // The member's alert comes from the same comment, so once it is there the outsider's would be too.
    await eventually(async () => {
      const body = (await member.client.call("GET", "/alerts")).body as Page;
      return body.items.some((a) => a.kind === "mention") ? true : undefined;
    });
    const outsiderAlerts = (await outsider.client.call("GET", "/alerts")).body as Page;
    expect(outsiderAlerts.items).toEqual([]);
  });
});

describe("group photo", () => {
  const PNG = Uint8Array.from(
    atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="),
    (char) => char.charCodeAt(0),
  );
  const upload = (client: Client, groupId: string) =>
    fetch(`${BASE}/groups/${groupId}/photo`, {
      method: "PUT",
      headers: { Cookie: client.cookie, [CLIENT_HEADER]: CLIENT_HEADER_VALUE, "Content-Type": "image/png" },
      body: PNG,
    });

  it("the owner and moderators set, replace and remove it; members can't", async () => {
    const owner = await person("Photo Owner");
    const mod = await person("Photo Mod");
    const member = await person("Photo Member");
    const group = (await owner.client.call("POST", "/groups", { name: "Photo Club", visibility: "public" }))
      .body as { id: string };
    for (const p of [mod, member]) await p.client.call("POST", `/groups/${group.id}/join`);
    await act(owner.client, group.id, mod.id, "moderator");

    // A member (not a moderator) can't change it.
    expect((await upload(member.client, group.id)).status).toBe(404);

    const first = (await (await upload(owner.client, group.id)).json()) as { photoUrl: string | null };
    expect(first.photoUrl).toMatch(/^\/api\/v1\/photos\//);

    // A moderator replaces it; the old picture is deleted.
    const second = (await (await upload(mod.client, group.id)).json()) as { photoUrl: string | null };
    expect(second.photoUrl).not.toBe(first.photoUrl);
    expect((await fetch(`${BASE.replace("/api/v1", "")}${first.photoUrl}`)).status).toBe(404);

    // Everyone sees it; a member can't remove it; a moderator can.
    expect(
      ((await member.client.call("GET", `/groups/${group.id}`)).body as { photoUrl: string }).photoUrl,
    ).toBe(second.photoUrl);
    expect((await member.client.call("DELETE", `/groups/${group.id}/photo`)).status).toBe(404);
    const removed = await mod.client.call("DELETE", `/groups/${group.id}/photo`);
    expect(removed.status).toBe(200);
    expect((removed.body as { photoUrl: string | null }).photoUrl).toBeNull();
  });
});
