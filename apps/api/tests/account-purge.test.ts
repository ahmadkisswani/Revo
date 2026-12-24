import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from "@revo/contracts";
import { describe, expect, it } from "vitest";
import { BASE, Client, DEV_CODE, eventually, uniqueEmail } from "./helpers";

const PASSWORD = "correct-horse-battery";

async function person(name: string, email = uniqueEmail()) {
  const client = new Client();
  const res = await client.call("POST", "/auth/sign-up", { displayName: name, email, password: PASSWORD });
  if (res.status !== 201) {
    // The admin address may exist from an earlier run.
    await client.call("POST", "/auth/sign-in", { email, password: PASSWORD });
  }
  await eventually(async () => ((await client.call("GET", "/people/me")).status === 200 ? true : undefined));
  const me = await client.call("GET", "/auth/session");
  return { client, id: me.body.id as string, email };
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

describe("deleting an account for good (after the 30 days)", () => {
  it("erases the person and their things, keeps others' chats and counts right", async () => {
    const admin = await person("Revo Admin", "admin@test.revo");
    const leaving = await person("Leaving Forever");
    const friend = await person("Friend Who Stays");

    // What the leaving person has done.
    const theirPost = await post(leaving.client, "Erase me please");
    const friendPost = await post(friend.client, "Friend's own post");
    await leaving.client.call("PUT", `/posts/${friendPost}/like`);
    await leaving.client.call("POST", `/posts/${friendPost}/comments`, { body: "A comment to erase" });
    await leaving.client.call("PUT", `/people/id/${friend.id}/follow`);
    await friend.client.call("PUT", `/people/id/${leaving.id}/follow`);
    const chat = (await friend.client.call("POST", "/chats", { to: leaving.id })).body as { id: string };
    const message = new FormData();
    message.set("body", "hi");
    const sent = await fetch(`${BASE}/chats/${chat.id}/messages`, {
      method: "POST",
      headers: { Cookie: friend.client.cookie, [CLIENT_HEADER]: CLIENT_HEADER_VALUE },
      body: message,
    });
    expect(sent.status).toBe(201);
    const group = (
      await leaving.client.call("POST", "/groups", { name: `Purge club ${Date.now()}`, visibility: "public" })
    ).body as { id: string };
    await friend.client.call("POST", `/groups/${group.id}/join`);
    await leaving.client.call("PUT", "/people/me/details", { city: "Zarqa" });

    // Asks to delete, then the wait is over (the test forces it; the nightly job does it for real).
    await leaving.client.call("POST", "/auth/delete/code");
    await leaving.client.call("POST", "/auth/delete", { code: DEV_CODE });
    const purge = await admin.client.call("POST", "/admin/purge-accounts", { force: leaving.id });
    expect(purge.status).toBe(200);
    expect(purge.body.deleted).toEqual([leaving.id]);

    // Gone: can't sign in, no profile, no post.
    expect(
      (await new Client().call("POST", "/auth/sign-in", { email: leaving.email, password: PASSWORD })).status,
    ).toBe(401);
    expect((await friend.client.call("GET", `/people/id/${leaving.id}`)).status).toBe(404);
    expect((await friend.client.call("GET", `/posts/${theirPost}`)).status).toBe(404);

    // The friend's post: like and comment removed, counts right.
    const fp = (await friend.client.call("GET", `/posts/${friendPost}`)).body as {
      likeCount: number;
      commentCount: number;
    };
    expect(fp).toMatchObject({ likeCount: 0, commentCount: 0 });
    // The friend's counts: no longer followed by or following the deleted person.
    const me = (await friend.client.call("GET", "/people/me")).body as {
      followersCount: number;
      followingCount: number;
    };
    expect(me).toMatchObject({ followersCount: 0, followingCount: 0 });
    // The chat stays for the friend, as "Deleted account" (empty name from the API).
    const chats = (await friend.client.call("GET", "/chats")).body.chats as {
      id: string;
      with: { name: string };
    }[];
    expect(chats.find((c) => c.id === chat.id)?.with.name).toBe("");
    // The group passed to the friend instead of disappearing.
    const g = await friend.client.call("GET", `/groups/${group.id}`);
    expect(g.status).toBe(200);
    expect(g.body.me?.role).toBe("owner");

    // Running it again does nothing (safe to repeat).
    expect((await admin.client.call("POST", "/admin/purge-accounts", {})).body.deleted).toEqual([]);
  });

  it("only deletes accounts whose 30 days are over, and only admins can run it", async () => {
    const admin = await person("Revo Admin", "admin@test.revo");
    const waiting = await person("Still Waiting");
    await waiting.client.call("POST", "/auth/delete/code");
    await waiting.client.call("POST", "/auth/delete", { code: DEV_CODE });
    expect((await admin.client.call("POST", "/admin/purge-accounts", {})).body.deleted).not.toContain(
      waiting.id,
    );
    const someone = await person("Not Admin");
    expect((await someone.client.call("POST", "/admin/purge-accounts", {})).status).toBe(404);
    // Forcing an account that never asked to be deleted is refused.
    expect(
      (await admin.client.call("POST", "/admin/purge-accounts", { force: someone.id })).body.deleted,
    ).toEqual([]);
  });
});
