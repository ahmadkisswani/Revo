import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it } from "vitest";
import { memoryStore } from "./idb";
import { CACHE_KEY, forgetCache, MAX_AGE_MS, persistable, persistCache, restoreCache } from "./persist";

const me = { id: "u1", username: "lina", displayName: "Lina", email: "l@x.y", emailVerified: true };
const feed = (n: number) => ({
  pages: Array.from({ length: n }, (_, i) => ({ items: [{ id: `p${i}` }], nextCursor: `c${i}` })),
  pageParams: Array.from({ length: n }, (_, i) => (i ? `c${i - 1}` : "")),
});

function signedIn() {
  const client = new QueryClient();
  client.setQueryData(["session"], me);
  return client;
}

let stops: (() => void)[] = [];
afterEach(() => {
  stops.forEach((stop) => stop());
  stops = [];
});
function start(client: QueryClient, store = memoryStore(), buster = "b1") {
  const persister = persistCache(client, store, { buster, delayMs: 0 });
  stops.push(persister.stop);
  return { store, persister };
}

describe("which data is kept on the phone", () => {
  it("keeps the feed, inbox, my profile, alerts, saved and notes", () => {
    for (const key of [
      ["session"],
      ["posts", "feed", "foryou"],
      ["inbox", "list"],
      ["people", "me"],
      ["alerts", "sections"],
      ["posts", "saved"],
      ["people", "notes"],
    ])
      expect(persistable(key)).toBe(true);
  });

  it("never keeps admin, chats, passkeys, birth year or search", () => {
    for (const key of [
      ["admin", "reports"],
      ["chats", "thread", "c1"],
      ["market", "thread", "t1"],
      ["auth", "passkeys"],
      ["people", "details"],
      ["search", "posts", "bmw"],
      ["push", "state"],
    ])
      expect(persistable(key)).toBe(false);
  });
});

describe("saving and restoring", () => {
  it("shows the saved feed after a reload, first page only, marked as old so it refreshes", async () => {
    const client = signedIn();
    client.setQueryData(["posts", "feed", "foryou"], feed(3));
    client.setQueryData(["admin", "reports"], { secret: true });
    const { store, persister } = start(client);
    await persister.flush();

    const next = new QueryClient();
    expect(await restoreCache(next, store, { buster: "b1" })).toBe(true);
    const restored = next.getQueryData<ReturnType<typeof feed>>(["posts", "feed", "foryou"]);
    expect(restored?.pages).toHaveLength(1);
    expect(restored?.pageParams).toEqual([""]);
    expect(next.getQueryData(["admin", "reports"])).toBeUndefined();
    expect(next.getQueryState(["posts", "feed", "foryou"])?.isInvalidated).toBe(true);
    expect(next.getQueryState(["session"])?.isInvalidated).toBe(true);
    expect(next.getQueryData(["session"])).toEqual(me);
  });

  it("drops the saved copy after a change of data shapes (buster)", async () => {
    const client = signedIn();
    client.setQueryData(["people", "me"], { id: "u1" });
    const { store, persister } = start(client, memoryStore(), "old-shapes");
    await persister.flush();
    const next = new QueryClient();
    expect(await restoreCache(next, store, { buster: "new-shapes" })).toBe(false);
    expect(next.getQueryData(["people", "me"])).toBeUndefined();
    expect(store.data.has(CACHE_KEY)).toBe(false);
  });

  it("drops entries older than a week", async () => {
    const client = signedIn();
    client.setQueryData(["people", "me"], { id: "u1" });
    const { store, persister } = start(client);
    await persister.flush();
    const next = new QueryClient();
    expect(await restoreCache(next, store, { buster: "b1", now: Date.now() + MAX_AGE_MS + 1000 })).toBe(
      false,
    );
    expect(next.getQueryData(["people", "me"])).toBeUndefined();
  });

  it("saves nothing when nobody is signed in", async () => {
    const client = new QueryClient();
    client.setQueryData(["session"], null);
    client.setQueryData(["auth", "config"], { photoCdn: null });
    const { store, persister } = start(client);
    await persister.flush();
    expect(store.data.has(CACHE_KEY)).toBe(false);
  });

  it("stays under the size cap by leaving out the least important data", async () => {
    const client = signedIn();
    client.setQueryData(["people", "me"], { id: "u1" });
    client.setQueryData(["people", "notes"], { big: "x".repeat(3_000_000) });
    const { store, persister } = start(client);
    await persister.flush();
    const next = new QueryClient();
    await restoreCache(next, store, { buster: "b1" });
    expect(next.getQueryData(["people", "me"])).toEqual({ id: "u1" });
    expect(next.getQueryData(["people", "notes"])).toBeUndefined();
  });

  it("writes a new session at once (a reload right after email confirmation shows the new state)", async () => {
    const client = signedIn();
    const store = memoryStore();
    stops.push(persistCache(client, store, { buster: "b1", delayMs: 60_000 }).stop);
    client.setQueryData(["session"], { ...me, emailVerified: false });
    client.setQueryData(["session"], { ...me, emailVerified: true });
    await new Promise((done) => setTimeout(done, 10));
    const next = new QueryClient();
    await restoreCache(next, store, { buster: "b1" });
    expect(next.getQueryData(["session"])).toMatchObject({ emailVerified: true });
  });
});

describe("clearing", () => {
  it("signing out removes the saved copy", async () => {
    const client = signedIn();
    client.setQueryData(["people", "me"], { id: "u1" });
    const { store, persister } = start(client);
    await persister.flush();
    expect(store.data.has(CACHE_KEY)).toBe(true);
    await forgetCache(client);
    expect(store.data.has(CACHE_KEY)).toBe(false);
    expect(client.getQueryData(["people", "me"])).toBeUndefined();
  });

  it("a session that ends (401 → null) removes the data of the person who was signed in", async () => {
    const client = signedIn();
    client.setQueryData(["people", "me"], { id: "u1" });
    const { store, persister } = start(client);
    await persister.flush();
    client.setQueryData(["session"], null);
    await new Promise((done) => setTimeout(done, 10));
    expect(store.data.has(CACHE_KEY)).toBe(false);
    expect(client.getQueryData(["people", "me"])).toBeUndefined();
  });

  it("another account signing in never sees the first account's data", async () => {
    const client = signedIn();
    client.setQueryData(["inbox", "list"], { items: ["private"] });
    const { store, persister } = start(client);
    await persister.flush();
    client.setQueryData(["session"], { ...me, id: "u2" });
    await new Promise((done) => setTimeout(done, 10));
    expect(client.getQueryData(["inbox", "list"])).toBeUndefined();
    await persister.flush();
    const next = new QueryClient();
    await restoreCache(next, store, { buster: "b1" });
    expect(next.getQueryData(["inbox", "list"])).toBeUndefined();
  });

  it("never writes a password or token field", async () => {
    const client = signedIn();
    client.setQueryData(["people", "me"], { id: "u1", token: "t", password: "p" });
    const { store, persister } = start(client);
    await persister.flush();
    expect(store.data.get(CACHE_KEY)).not.toMatch(/"token"|"password"/);
  });
});
