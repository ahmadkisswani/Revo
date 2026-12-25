import { QueryClient, type InfiniteData } from "@tanstack/react-query";
import type { Post, PostPage } from "@revo/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiRequestError } from "./client";
import { applySignal, onQueryError, purgePerson, refreshAfterReconnect } from "./live-cache";

const post = (id: string, author: string): Post =>
  ({ id, author: { id: author, name: author }, photoUrls: [`/api/v1/photos/${id}`] }) as unknown as Post;
const list = (...posts: Post[]): InfiniteData<PostPage> => ({
  pages: [{ items: posts, nextCursor: null }],
  pageParams: [""],
});
const ids = (client: QueryClient, key: unknown[]) =>
  client.getQueryData<InfiniteData<PostPage>>(key)!.pages.flatMap((page) => page.items.map((p) => p.id));
const stale = (client: QueryClient, key: unknown[]) => client.getQueryState(key)?.isInvalidated;

const sw = { postMessage: vi.fn() };
Object.defineProperty(navigator, "serviceWorker", { value: { controller: sw }, configurable: true });
afterEach(() => sw.postMessage.mockReset());

function client() {
  const c = new QueryClient();
  c.setQueryData(["session"], { id: "me" });
  c.setQueryData(["posts", "feed", "foryou"], list(post("p1", "sara"), post("p2", "omar")));
  c.setQueryData(["groups", "posts", "g1"], list(post("p3", "sara")));
  c.setQueryData(["posts", "person", "sara"], list(post("p1", "sara")));
  c.setQueryData(["people", "me"], { id: "me" });
  c.setQueryData(["alerts", "sections"], { sections: [] });
  c.setQueryData(["inbox", "list"], { items: [] });
  c.setQueryData(["chats", "list", "all"], []);
  c.setQueryData(["market", "browse", {}], { items: [] });
  return c;
}

describe("live signal → cache", () => {
  it("blocked: the person's posts leave every list, their pages and photos are dropped", () => {
    const c = client();
    applySignal(c, { type: "blocked", accountId: "sara" });
    expect(ids(c, ["posts", "feed", "foryou"])).toEqual(["p2"]);
    expect(ids(c, ["groups", "posts", "g1"])).toEqual([]);
    expect(c.getQueryData(["posts", "person", "sara"])).toBeUndefined();
    expect(sw.postMessage).toHaveBeenCalledWith({
      type: "forget-photos",
      urls: ["/api/v1/photos/p1", "/api/v1/photos/p3"],
    });
  });

  it("sync: refreshes only the areas the server names", () => {
    const c = client();
    applySignal(c, { type: "sync", areas: ["posts"] });
    expect(stale(c, ["posts", "feed", "foryou"])).toBe(true);
    expect(stale(c, ["groups", "posts", "g1"])).toBe(true);
    expect(stale(c, ["people", "me"])).toBe(false);
    expect(stale(c, ["market", "browse", {}])).toBe(false);
  });

  it("sync of chats refreshes the chats and the inbox", () => {
    const c = client();
    applySignal(c, { type: "sync", areas: ["chats"] });
    expect(stale(c, ["chats", "list", "all"])).toBe(true);
    expect(stale(c, ["inbox", "list"])).toBe(true);
    expect(stale(c, ["posts", "feed", "foryou"])).toBe(false);
  });

  it("an alert about a post refreshes the alerts and that post's counts", () => {
    const c = client();
    c.setQueryData(["posts", "post", "p1"], post("p1", "sara"));
    applySignal(c, { type: "alert", postId: "p1" });
    expect(stale(c, ["alerts", "sections"])).toBe(true);
    expect(stale(c, ["posts", "post", "p1"])).toBe(true);
    expect(stale(c, ["inbox", "list"])).toBe(false);
  });

  it("a message refreshes the chats and the inbox", () => {
    const c = client();
    applySignal(c, { type: "chat", chatId: "c1" });
    expect(stale(c, ["chats", "list", "all"])).toBe(true);
    expect(stale(c, ["inbox", "list"])).toBe(true);
  });

  it("an unknown signal changes nothing", () => {
    const c = client();
    applySignal(c, { type: "future-thing" } as never);
    expect(stale(c, ["posts", "feed", "foryou"])).toBe(false);
  });
});

describe("other ways the cache learns of changes", () => {
  it("after the live connection comes back, what it may have missed is refreshed", () => {
    const c = client();
    refreshAfterReconnect(c);
    for (const key of [
      ["alerts", "sections"],
      ["inbox", "list"],
      ["chats", "list", "all"],
    ])
      expect(stale(c, key)).toBe(true);
    expect(stale(c, ["posts", "feed", "foryou"])).toBe(false);
  });

  it("a post that answers 404 (deleted, taken down) leaves every list", () => {
    const c = client();
    const notFound = new ApiRequestError({
      type: "about:blank",
      title: "Not found",
      status: 404,
      code: "not_found",
    });
    onQueryError(c, ["posts", "post", "p2"], notFound);
    expect(ids(c, ["posts", "feed", "foryou"])).toEqual(["p1"]);
    expect(sw.postMessage).toHaveBeenCalledWith({ type: "forget-photos", urls: ["/api/v1/photos/p2"] });
  });

  it("other errors keep the post", () => {
    const c = client();
    const offline = new ApiRequestError({ type: "about:blank", title: "x", status: 0, code: "internal" });
    onQueryError(c, ["posts", "post", "p2"], offline);
    expect(ids(c, ["posts", "feed", "foryou"])).toEqual(["p1", "p2"]);
  });

  it("purgePerson is what blocking does on this device too", () => {
    const c = client();
    purgePerson(c, "omar");
    expect(ids(c, ["posts", "feed", "foryou"])).toEqual(["p1"]);
  });
});
