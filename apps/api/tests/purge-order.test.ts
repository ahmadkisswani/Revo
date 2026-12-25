import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { Env } from "../src/env";
import { dueAccountIds, recordPurgeFailure, saveDeletionRequest } from "../src/modules/auth/repository";

/** The auth database on Node's SQLite with every auth migration, so the purge queue's SQL runs for real. */
function authDb() {
  const sqlite = new DatabaseSync(":memory:");
  const dir = new URL("../migrations/auth/", import.meta.url).pathname;
  for (const file of readdirSync(dir).sort()) sqlite.exec(readFileSync(dir + file, "utf8"));
  const statement = (sql: string, args: unknown[] = []) => ({
    bind: (...values: unknown[]) => statement(sql, values),
    all: async () => ({ results: sqlite.prepare(sql).all(...(args as never[])) }),
    first: async () => sqlite.prepare(sql).get(...(args as never[])) ?? null,
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...(args as never[])).changes) } }),
  });
  const db = {
    prepare: (sql: string) => statement(sql),
    batch: async (list: ReturnType<typeof statement>[]) => Promise.all(list.map((s) => s.run())),
  };
  return { env: { AUTH_DB: db } as unknown as Env, sqlite };
}

function account(sqlite: DatabaseSync, id: string, deleteAfter: string) {
  sqlite
    .prepare(
      `INSERT INTO accounts (id, email, username, display_name, password_hash, created_at, delete_after)
       VALUES (?, ?, ?, ?, 'x', '2026-01-01', ?)`,
    )
    .run(id, `${id}@test.revo`, id, id, deleteAfter);
}

const NOW = "2026-12-25T02:00:00.000Z";

describe("the account purge queue", () => {
  it("puts accounts that keep failing after the others, so they never block the queue", async () => {
    const { env, sqlite } = authDb();
    account(sqlite, "stuck", "2026-11-01T00:00:00.000Z");
    account(sqlite, "a", "2026-11-02T00:00:00.000Z");
    account(sqlite, "b", "2026-11-03T00:00:00.000Z");
    account(sqlite, "waiting", "2027-01-01T00:00:00.000Z");
    expect(await dueAccountIds(env, NOW, null, 2)).toEqual(["stuck", "a"]);

    await recordPurgeFailure(env, "stuck");
    expect(await dueAccountIds(env, NOW, null, 2)).toEqual(["a", "b"]);
    // Still tried when there is room.
    expect(await dueAccountIds(env, NOW, null, 5)).toEqual(["a", "b", "stuck"]);
  });

  it("starts again from zero when someone asks to delete their account again", async () => {
    const { env, sqlite } = authDb();
    account(sqlite, "again", "2026-11-01T00:00:00.000Z");
    account(sqlite, "other", "2026-11-02T00:00:00.000Z");
    await recordPurgeFailure(env, "again");
    await saveDeletionRequest(env, "again", "2026-11-01T00:00:00.000Z", NOW);
    expect(await dueAccountIds(env, NOW, null, 1)).toEqual(["again"]);
  });
});
