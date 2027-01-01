import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { Env } from "../src/env";
import { likedCommentIds } from "../src/modules/posts/repository";

const MIGRATIONS = new URL("../migrations/posts/", import.meta.url).pathname;

/** The posts migrations on Node's SQLite, with D1's limit of 100 bound values per query. */
function fakeEnv() {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync(MIGRATIONS).sort()) sqlite.exec(readFileSync(MIGRATIONS + file, "utf8"));
  // Only the likes table matters here, so no comment rows are made.
  sqlite.exec("PRAGMA foreign_keys = OFF");
  const statement = (sql: string, args: unknown[] = []) => ({
    bind: (...values: unknown[]) => statement(sql, values),
    all: async () => {
      if (args.length > 100) throw new Error("D1_ERROR: too many SQL variables");
      return { results: sqlite.prepare(sql).all(...(args as never[])) };
    },
  });
  return { env: { POSTS_DB: { prepare: (sql: string) => statement(sql) } } as unknown as Env, sqlite };
}

describe("comment likes on a big comment page", () => {
  // A page is up to 51 top-level comments plus up to 500 replies, all checked in one query.
  it("reads which of 300 comments I liked without going over D1's 100 values", async () => {
    const { env, sqlite } = fakeEnv();
    const ids = Array.from({ length: 300 }, (_, i) => `c${i}`);
    const liked = ids.filter((_, i) => i % 3 === 0);
    const at = new Date().toISOString();
    for (const id of liked)
      sqlite
        .prepare("INSERT INTO comment_likes (comment_id, account_id, created_at) VALUES (?, 'me', ?)")
        .run(id, at);
    sqlite
      .prepare("INSERT INTO comment_likes (comment_id, account_id, created_at) VALUES ('c1', 'someone', ?)")
      .run(at);

    expect((await likedCommentIds(env, "me", ids)).sort()).toEqual([...liked].sort());
  });
});
