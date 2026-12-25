import { TAB_HEADER } from "@revo/contracts";
import { WebSocket } from "undici";
import { describe, expect, it } from "vitest";
import { BASE, Client, eventually, uniqueEmail } from "./helpers";

/** ADR 0069: cheap refreshes (ETag/304), live "sync" and "blocked" signals, sign-out clears. */

const ORIGIN = new URL(BASE).origin;

async function person(name: string) {
  const client = new Client();
  const res = await client.call("POST", "/auth/sign-up", {
    displayName: name,
    email: uniqueEmail(),
    password: "correct-horse-battery",
  });
  await eventually(async () => (await client.call("GET", "/people/me")).status === 200 || undefined);
  return { client, id: (res.body as { id: string }).id };
}

function connect(client: Client, tab: string) {
  const received: unknown[] = [];
  const url = `${ORIGIN.replace(/^http/, "ws")}/api/v1/live?tab=${tab}`;
  const socket = new WebSocket(url, { headers: { Cookie: client.cookie, Origin: ORIGIN } });
  const opened = new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => resolve());
    socket.addEventListener("error", () => reject(new Error("could not connect")));
  });
  socket.addEventListener("message", (event) => {
    if (event.data !== "pong") received.push(JSON.parse(String(event.data)));
  });
  return { socket, opened, received };
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

describe("cheap refreshes (ETag and 304)", () => {
  it("answers 304 with no body when nothing changed, and 200 with a new tag after a change", async () => {
    const { client } = await person("Etag Person");
    const first = await client.call("GET", "/people/me");
    expect(first.status).toBe(200);
    const tag = first.headers.get("etag");
    expect(tag).toMatch(/^"[\w-]+"$/);
    expect(first.headers.get("cache-control")).toBe("private, no-cache");
    expect(first.headers.get("vary")).toMatch(/Cookie/);

    const same = await client.call("GET", "/people/me", undefined, { "If-None-Match": tag! });
    expect(same.status).toBe(304);
    expect(same.body).toBeNull();
    expect(same.headers.get("etag")).toBe(tag);

    await client.call("PATCH", "/people/me", { bio: "Weekend track days" });
    const changed = await client.call("GET", "/people/me", undefined, { "If-None-Match": tag! });
    expect(changed.status).toBe(200);
    expect(changed.headers.get("etag")).not.toBe(tag);
  });

  it("works for the feed too, and a weak or listed tag matches", async () => {
    const { client } = await person("Feed Etag");
    const first = await client.call("GET", "/posts/feed?scope=everyone&limit=6");
    const tag = first.headers.get("etag")!;
    const again = await client.call("GET", "/posts/feed?scope=everyone&limit=6", undefined, {
      "If-None-Match": `"other", W/${tag}`,
    });
    expect(again.status).toBe(304);
  });

  it("never lets the browser keep sign-in, session, birth year, chats or admin answers", async () => {
    const { client } = await person("Private Person");
    for (const path of ["/auth/session", "/people/me/details", "/chats"]) {
      const res = await client.call("GET", path);
      expect(res.headers.get("etag"), path).toBeNull();
      expect(res.headers.get("cache-control"), path).toBe("no-store");
    }
    const admin = await client.call("GET", "/admin/stats");
    expect(admin.headers.get("cache-control")).toBe("no-store");
  });

  it("signing out tells the browser to drop what it kept", async () => {
    const { client } = await person("Leaving Person");
    const out = await client.call("POST", "/auth/sign-out");
    expect(out.status).toBe(204);
    expect(out.headers.get("clear-site-data")).toBe('"cache"');
  });
});

describe("live signals that keep saved data fresh", () => {
  it("a change tells your other windows which parts to refresh, not the window that made it", async () => {
    const me = await person("Two Windows");
    const here = connect(me.client, "aaaaaaaaaaaaaaaa");
    const there = connect(me.client, "bbbbbbbbbbbbbbbb");
    await Promise.all([here.opened, there.opened]);

    await me.client.call("PATCH", "/people/me", { bio: "New bio" }, { [TAB_HEADER]: "aaaaaaaaaaaaaaaa" });

    expect(await eventually(async () => there.received[0])).toEqual({ type: "sync", areas: ["people"] });
    await pause(500);
    expect(here.received).toEqual([]);
    here.socket.close();
    there.socket.close();
  });

  it("a failed change tells nobody", async () => {
    const me = await person("Failed Change");
    const there = connect(me.client, "cccccccccccccccc");
    await there.opened;
    const res = await me.client.call("PATCH", "/people/me", { displayName: "" });
    expect(res.status).toBe(400);
    await pause(700);
    expect(there.received).toEqual([]);
    there.socket.close();
  });

  it("blocking someone tells your other devices to remove what they show of them", async () => {
    const me = await person("Blocker");
    const other = await person("Blocked One");
    const there = connect(me.client, "dddddddddddddddd");
    await there.opened;

    await me.client.call("PUT", `/people/id/${other.id}/block`, undefined, {
      [TAB_HEADER]: "eeeeeeeeeeeeeeee",
    });

    const signals = await eventually(async () => (there.received.length >= 2 ? there.received : undefined));
    expect(signals).toContainEqual({ type: "blocked", accountId: other.id });
    expect(signals).toContainEqual({ type: "sync", areas: ["people", "posts"] });
    there.socket.close();
  });

  it("the blocked person is never told", async () => {
    const me = await person("Quiet Blocker");
    const other = await person("Not Told");
    const theirs = connect(other.client, "ffffffffffffffff");
    await theirs.opened;
    await me.client.call("PUT", `/people/id/${other.id}/block`);
    await pause(800);
    expect(theirs.received).toEqual([]);
    theirs.socket.close();
  });
});
