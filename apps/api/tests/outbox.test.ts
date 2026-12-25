import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { MAX_ATTEMPTS, RELAY_BATCH, relayAllOutboxes, relayOutbox } from "../src/lib/outbox";

/**
 * A small stand-in for D1 over Node's SQLite, with the real auth migrations applied, so the relay's
 * SQL (the atomic claim included) runs for real without a Worker.
 */
function fakeD1() {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of ["0001_accounts_and_sessions.sql", "0003_outbox_reliability.sql"]) {
    sqlite.exec(readFileSync(new URL(`../migrations/auth/${file}`, import.meta.url).pathname, "utf8"));
  }
  const statement = (sql: string, args: unknown[] = []) => ({
    bind: (...values: unknown[]) => statement(sql, values),
    all: async () => ({ results: sqlite.prepare(sql).all(...(args as never[])) }),
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...(args as never[])).changes) } }),
  });
  return { db: { prepare: (sql: string) => statement(sql) } as unknown as D1Database, sqlite };
}

type Body = { id: string };

/** A queue that records what it got, and fails for chosen event ids or whole batches. */
function fakeQueue(options: { failIds?: Set<string>; failBatches?: boolean } = {}) {
  const delivered: string[] = [];
  return {
    delivered,
    queue: {
      async sendBatch(messages: { body: Body }[]) {
        if (options.failBatches || messages.some((m) => options.failIds?.has(m.body.id))) {
          throw new Error("batch refused");
        }
        delivered.push(...messages.map((m) => m.body.id));
      },
      async send(body: Body) {
        if (options.failIds?.has(body.id)) throw new Error(`cannot send ${body.id}`);
        delivered.push(body.id);
      },
    },
  };
}

function addEvents(sqlite: DatabaseSync, count: number, prefix = "e") {
  const insert = sqlite.prepare(
    "INSERT INTO outbox (id, type, payload, created_at) VALUES (?, 'test', ?, ?)",
  );
  const ids = Array.from({ length: count }, (_, i) => `${prefix}${String(i).padStart(3, "0")}`);
  ids.forEach((id, i) =>
    insert.run(id, JSON.stringify({ id }), new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString()),
  );
  return ids;
}

const envWith = (db: D1Database, queue: unknown) => ({ AUTH_DB: db, EVENTS: queue }) as unknown as Env;
const status = (sqlite: DatabaseSync, id: string) =>
  sqlite.prepare("SELECT status, attempts, last_error FROM outbox WHERE id = ?").get(id) as {
    status: string;
    attempts: number;
    last_error: string | null;
  };

describe("outbox relay", () => {
  it("sends pending events once and marks them sent", async () => {
    const { db, sqlite } = fakeD1();
    const ids = addEvents(sqlite, 3);
    const { queue, delivered } = fakeQueue();

    expect(await relayOutbox(envWith(db, queue), "AUTH_DB")).toEqual({ sent: 3, failed: 0, parked: 0 });
    expect(await relayOutbox(envWith(db, queue), "AUTH_DB")).toEqual({ sent: 0, failed: 0, parked: 0 });
    expect(delivered).toEqual(ids);
    expect(status(sqlite, ids[0]!).status).toBe("sent");
  });

  it("never lets two relays running at once send the same event", async () => {
    const { db, sqlite } = fakeD1();
    addEvents(sqlite, RELAY_BATCH * 2);
    const { queue, delivered } = fakeQueue();

    await Promise.all([
      relayOutbox(envWith(db, queue), "AUTH_DB"),
      relayOutbox(envWith(db, queue), "AUTH_DB"),
    ]);

    expect(delivered).toHaveLength(RELAY_BATCH * 2);
    expect(new Set(delivered).size).toBe(delivered.length);
  });

  it("keeps sending the good events when one event cannot be sent", async () => {
    const { db, sqlite } = fakeD1();
    const ids = addEvents(sqlite, 5);
    const bad = ids[1]!;
    const { queue, delivered } = fakeQueue({ failIds: new Set([bad]) });

    expect(await relayOutbox(envWith(db, queue), "AUTH_DB")).toEqual({ sent: 4, failed: 1, parked: 0 });
    expect(delivered).toEqual(ids.filter((id) => id !== bad));
    expect(status(sqlite, bad)).toMatchObject({ status: "pending", attempts: 1 });
    expect(status(sqlite, bad).last_error).toContain(`cannot send ${bad}`);
  });

  it("retries a failed event on the next run, then parks it after too many tries", async () => {
    const { db, sqlite } = fakeD1();
    const [bad] = addEvents(sqlite, 1);
    const env = envWith(db, fakeQueue({ failIds: new Set([bad!]) }).queue);

    for (let run = 1; run < MAX_ATTEMPTS; run++) {
      expect(await relayOutbox(env, "AUTH_DB")).toEqual({ sent: 0, failed: 1, parked: 0 });
    }
    expect(await relayOutbox(env, "AUTH_DB")).toEqual({ sent: 0, failed: 0, parked: 1 });
    expect(status(sqlite, bad!)).toMatchObject({ status: "parked", attempts: MAX_ATTEMPTS });
    // Parked events are kept for a person to look at, and no longer picked up.
    expect(await relayOutbox(env, "AUTH_DB")).toEqual({ sent: 0, failed: 0, parked: 0 });
  });

  it("sends an event that failed once as soon as the queue works again", async () => {
    const { db, sqlite } = fakeD1();
    const [id] = addEvents(sqlite, 1);
    expect(
      (await relayOutbox(envWith(db, fakeQueue({ failIds: new Set([id!]) }).queue), "AUTH_DB")).failed,
    ).toBe(1);

    const working = fakeQueue();
    expect((await relayOutbox(envWith(db, working.queue), "AUTH_DB")).sent).toBe(1);
    expect(working.delivered).toEqual([id]);
    expect(status(sqlite, id!)).toMatchObject({ status: "sent", attempts: 2 });
  });

  it("only sends the events it was asked for on the fast path", async () => {
    const { db, sqlite } = fakeD1();
    const ids = addEvents(sqlite, 3);
    const { queue, delivered } = fakeQueue();

    await relayOutbox(envWith(db, queue), "AUTH_DB", [ids[2]!]);
    expect(delivered).toEqual([ids[2]]);
  });

  it("claims at most one small batch per run", async () => {
    const { db, sqlite } = fakeD1();
    addEvents(sqlite, RELAY_BATCH + 5);
    const { queue } = fakeQueue();
    expect((await relayOutbox(envWith(db, queue), "AUTH_DB")).sent).toBe(RELAY_BATCH);
  });

  it("relays every database, then fails naming the ones that could not be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { db, sqlite } = fakeD1();
    const ids = addEvents(sqlite, 3);
    const { queue, delivered } = fakeQueue();
    const broken = {
      prepare: () => {
        throw new Error("D1_ERROR: D1 DB is overloaded");
      },
    };
    const env = {
      AUTH_DB: db,
      GARAGE_DB: broken,
      POSTS_DB: db,
      PEOPLE_DB: broken,
      MARKET_DB: db,
      EVENTS: queue,
    };
    const error = await relayAllOutboxes(env as unknown as Env).catch((e: unknown) => e);
    // The working databases still sent their events.
    expect(delivered).toEqual(ids);
    expect(String(error)).toContain("outbox relay failed for 2 databases: GARAGE_DB, PEOPLE_DB");
    // The reason stays in the message, so the cron's retry on "overloaded" still works.
    expect(String(error)).toContain("D1 DB is overloaded");
  });

  it("does not fail when every database relayed", async () => {
    const { db } = fakeD1();
    const { queue } = fakeQueue();
    const env = { AUTH_DB: db, GARAGE_DB: db, POSTS_DB: db, PEOPLE_DB: db, MARKET_DB: db, EVENTS: queue };
    await expect(relayAllOutboxes(env as unknown as Env)).resolves.toBeUndefined();
  });
});
