import { describe, expect, it } from "vitest";
import SearchService, { type Env, type SearchDoc } from "../src/index";
import { fakeAI, fakeD1, fakeVectors } from "./support/d1";

function service(extra: Partial<Env> = {}) {
  const d1 = fakeD1();
  const env: Env = { SEARCH_DB: d1.db, ...extra };
  return { search: new SearchService({} as ExecutionContext, env), ...d1 };
}

const doc = (id: string, text: string, kind: SearchDoc["kind"] = "post"): SearchDoc => ({
  kind,
  id,
  text,
  boost: 0,
  createdAt: "2026-12-24T10:00:00.000Z",
});

const count = (sqlite: ReturnType<typeof fakeD1>["sqlite"], sql: string) =>
  (sqlite.prepare(sql).get() as { n: number }).n;

describe("upsert", () => {
  it("removes photo-only posts together, not one query each at the same time", async () => {
    const { search, sqlite, calls } = service();
    await search.upsert(Array.from({ length: 30 }, (_, i) => doc(`p${i}`, `supra number ${i}`)));
    const before = { queries: calls.queries, batches: calls.batches };
    calls.mostAtOnce = 0;

    // The same 30 posts, now with no words (their text was removed).
    await search.upsert(Array.from({ length: 30 }, (_, i) => doc(`p${i}`, "  ")));

    expect(count(sqlite, "SELECT COUNT(*) n FROM docs")).toBe(0);
    expect(calls.mostAtOnce).toBe(1);
    expect(calls.queries + calls.batches - before.queries - before.batches).toBeLessThanOrEqual(2);
  });

  it("removes their vectors with one call", async () => {
    const { vectors, deletes } = fakeVectors();
    const { search } = service({ VECTORS: vectors });
    await search.upsert([doc("a", ""), doc("b", ""), doc("c", "real words")]);
    expect(deletes).toEqual([["post:a", "post:b"]]);
  });

  it("still finds the posts that have words", async () => {
    const { search } = service();
    await search.upsert([doc("a", ""), doc("b", "Nissan Silvia drift")]);
    expect(await search.search("silvia", null)).toEqual([{ kind: "post", id: "b" }]);
  });

  it("gives vectors to more than 100 new things at once", async () => {
    const { vectors, stored } = fakeVectors();
    const { search } = service({ VECTORS: vectors, AI: fakeAI });
    await search.upsert(Array.from({ length: 120 }, (_, i) => doc(`p${i}`, `bmw e46 ${i}`)));
    expect(stored.size).toBe(120);
  });
});

describe("removeMany", () => {
  it("removes many things of one kind in a few trips, words and vectors", async () => {
    const { vectors, deletes } = fakeVectors();
    const { search, sqlite, calls } = service({ VECTORS: vectors });
    const ids = Array.from({ length: 250 }, (_, i) => `p${i}`);
    await search.upsert([...ids.map((id) => doc(id, `gtr ${id}`)), doc("keep", "gtr keep")]);
    await search.upsert([doc("p1", "same id but a person", "person")]);
    calls.mostAtOnce = 0;

    const removed = await search.removeMany("post", ids);

    expect(removed).toBe(250);
    expect(count(sqlite, "SELECT COUNT(*) n FROM docs WHERE kind = 'post'")).toBe(1);
    // Another kind with the same id stays.
    expect(count(sqlite, "SELECT COUNT(*) n FROM docs WHERE kind = 'person'")).toBe(1);
    expect(calls.mostAtOnce).toBe(1);
    expect(deletes.flat()).toHaveLength(250);
    for (const chunk of deletes) expect(chunk.length).toBeLessThanOrEqual(100);
    expect(await search.search("gtr", null)).toEqual([{ kind: "post", id: "keep" }]);
  });

  it("does nothing for an empty list", async () => {
    const { search, calls } = service();
    expect(await search.removeMany("listing", [])).toBe(0);
    expect(calls.queries + calls.batches).toBe(0);
  });
});

describe("forget", () => {
  it("removes one person's taste and interests, and nobody else's", async () => {
    const { search, sqlite } = service();
    await search.learn("me", [{ kind: "post", id: "x", weight: 3, tags: ["toyota", "toyota supra"] }]);
    await search.learn("you", [{ kind: "post", id: "x", weight: 3, tags: ["nissan"] }]);
    sqlite
      .prepare("INSERT INTO tastes (account_id, vector, updated_at) VALUES (?, ?, ?), (?, ?, ?)")
      .run("me", "[1,0]", "2026-12-24", "you", "[0,1]", "2026-12-24");

    await search.forget("me");

    expect(await search.interests("me")).toEqual([]);
    expect(await search.interests("you")).toEqual(["nissan"]);
    expect(count(sqlite, "SELECT COUNT(*) n FROM tastes WHERE account_id = 'me'")).toBe(0);
    expect(count(sqlite, "SELECT COUNT(*) n FROM tastes WHERE account_id = 'you'")).toBe(1);
  });
});

describe("learn", () => {
  it("keeps working with more than 100 tags (D1 allows 100 values per query)", async () => {
    const { search } = service();
    const items = Array.from({ length: 60 }, (_, i) => ({
      kind: "post" as const,
      id: `p${i}`,
      weight: 3,
      tags: [`make${i}`, `make${i} model`],
    }));
    await search.learn("me", items);
    await search.learn("me", items);
    const interests = await search.interests("me", 200);
    expect(interests).toHaveLength(50); // interests reads the top 50
  });
});

describe("backfill state", () => {
  it("gives every kind in one read", async () => {
    const { search, calls } = service();
    await search.saveBackfill("post", "c1", false);
    await search.saveBackfill("person", null, true);
    calls.queries = 0;
    expect(await search.backfillStates()).toEqual({
      person: { cursor: null, done: true },
      post: { cursor: "c1", done: false },
      listing: { cursor: null, done: false },
    });
    expect(calls.queries).toBe(1);
  });
});
