import { describe, expect, it } from "vitest";
import { Client, eventually, uniqueEmail } from "./helpers";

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

interface NoteList {
  notes: { author: { id: string; name: string }; text: string; mine: boolean; expiresAt: string }[];
}

describe("car notes (ADR 0049)", () => {
  it("shows my note and notes of people I follow; others and blocked people don't see it", async () => {
    const me = await person("Note Writer");
    const fan = await person("Note Fan");
    const stranger = await person("Note Stranger");
    await fan.client.call("PUT", `/people/id/${me.id}/follow`);

    // Too long or empty: refused.
    expect((await me.client.call("PUT", "/people/me/note", { text: "x".repeat(61) })).status).toBe(400);
    expect((await me.client.call("PUT", "/people/me/note", { text: "   " })).status).toBe(400);

    const set = await me.client.call("PUT", "/people/me/note", { text: "Dead Sea road tonight 🏁" });
    expect(set.status).toBe(200);
    const expires = new Date((set.body as { expiresAt: string }).expiresAt).getTime();
    expect(expires - Date.now()).toBeGreaterThan(23 * 3600_000);
    expect(expires - Date.now()).toBeLessThanOrEqual(24 * 3600_000 + 60_000);

    const mine = (await me.client.call("GET", "/people/notes")).body as NoteList;
    expect(mine.notes[0]).toMatchObject({ text: "Dead Sea road tonight 🏁", mine: true });

    // Someone who follows me sees it; a stranger doesn't.
    const seen = (await fan.client.call("GET", "/people/notes")).body as NoteList;
    expect(seen.notes.map((n) => n.author.id)).toContain(me.id);
    const notSeen = (await stranger.client.call("GET", "/people/notes")).body as NoteList;
    expect(notSeen.notes.map((n) => n.author.id)).not.toContain(me.id);

    // A new note replaces the old one; blocking hides it.
    await me.client.call("PUT", "/people/me/note", { text: "Coffee at the track" });
    const replaced = (await fan.client.call("GET", "/people/notes")).body as NoteList;
    expect(replaced.notes.filter((n) => n.author.id === me.id).map((n) => n.text)).toEqual([
      "Coffee at the track",
    ]);
    await me.client.call("PUT", `/people/id/${fan.id}/block`);
    const blocked = (await fan.client.call("GET", "/people/notes")).body as NoteList;
    expect(blocked.notes.map((n) => n.author.id)).not.toContain(me.id);

    // Removing it.
    expect((await me.client.call("DELETE", "/people/me/note")).status).toBe(204);
    expect(((await me.client.call("GET", "/people/notes")).body as NoteList).notes).toEqual([]);
  });
});
