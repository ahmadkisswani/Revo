import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { SITE } from "@revo/contracts/site";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppEnv, Env } from "../src/env";
import { requestMetrics } from "../src/lib/analytics";
import type { CronResult } from "../src/lib/cron";
import { checkHealth, ERRORS_PER_HOUR, isFailedEventsQueue, keepFailedEvents } from "../src/lib/health";
import { OUTBOX_DATABASES } from "../src/lib/outbox";

/** D1 over Node's SQLite with the real migrations, so the real SQL runs. */
function fakeD1(...files: string[]) {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of files)
    sqlite.exec(readFileSync(new URL(`../migrations/${file}`, import.meta.url).pathname, "utf8"));
  const statement = (sql: string, args: unknown[] = []) => ({
    bind: (...values: unknown[]) => statement(sql, values),
    all: async () => ({ results: sqlite.prepare(sql).all(...(args as never[])) }),
    first: async () => sqlite.prepare(sql).get(...(args as never[])) ?? null,
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...(args as never[])).changes) } }),
  });
  const db = {
    prepare: (sql: string) => statement(sql),
    batch: (all: { run(): Promise<unknown> }[]) => Promise.all(all.map((s) => s.run())),
  };
  return { db: db as unknown as D1Database, sqlite };
}

const NOW = Date.parse("2026-12-31T14:35:00Z");
const HOUR = 3_600_000;
const ok: CronResult[] = [{ name: "outbox relay", status: "ok", ms: 5 }];

let analytics: ReturnType<typeof fakeD1>;
let outboxes: ReturnType<typeof fakeD1>[];
let sent: { to: string; subject: string; text: string; html: string }[];
let env: Env;

beforeEach(() => {
  analytics = fakeD1("analytics/0001_init.sql", "analytics/0002_health.sql");
  outboxes = OUTBOX_DATABASES.map(() =>
    fakeD1("auth/0001_accounts_and_sessions.sql", "auth/0003_outbox_reliability.sql"),
  );
  sent = [];
  env = {
    APP_ENV: "production",
    EMAIL_FROM: "noreply@revo.example",
    EMAIL: { send: async (mail: (typeof sent)[number]) => void sent.push(mail) },
    ANALYTICS_DB: analytics.db,
    ...Object.fromEntries(OUTBOX_DATABASES.map((name, i) => [name, outboxes[i]!.db])),
  } as unknown as Env;
});
afterEach(() => vi.restoreAllMocks());

const errorsInHour = (hour: string, errors: number) =>
  analytics.sqlite.prepare("INSERT INTO api_hourly (hour, errors) VALUES (?, ?)").run(hour, errors);

describe("the health check after each cron run", () => {
  it("sends nothing when all is well", async () => {
    errorsInHour("2026-12-31T14", ERRORS_PER_HOUR - 1);
    await checkHealth(env, ok, NOW);
    expect(sent).toEqual([]);
  });

  it("emails the contact address when a cron job failed, with the reason", async () => {
    await checkHealth(env, [{ name: "retention", status: "failed", ms: 1, error: "Error: D1 is down" }], NOW);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe(SITE.production.contactEmail);
    expect(sent[0]!.subject).toContain("production");
    expect(sent[0]!.text).toContain("retention");
    expect(sent[0]!.text).toContain("D1 is down");
  });

  it("emails about events that were given up on, naming the database", async () => {
    outboxes[1]!.sqlite.exec(
      "INSERT INTO outbox (id, type, payload, created_at, status, last_attempt_at) VALUES ('e1', 'car.added', '{}', '2026-12-31', 'parked', '2026-12-31T14:30:00.000Z')",
    );
    await checkHealth(env, ok, NOW);
    expect(sent[0]!.text).toContain("GARAGE_DB");
    expect(sent[0]!.text).not.toContain("POSTS_DB");
  });

  it("still checks the rest when one database can't be read", async () => {
    (env as { AUTH_DB: unknown }).AUTH_DB = {
      prepare: () => {
        throw new Error("D1 DB is overloaded");
      },
    };
    errorsInHour("2026-12-31T14", ERRORS_PER_HOUR);
    await checkHealth(env, ok, NOW);
    expect(sent[0]!.text).toContain(`${ERRORS_PER_HOUR} server errors`);
  });

  it("emails about many server errors this hour or the one before, with the most common ones", async () => {
    errorsInHour("2026-12-31T13", ERRORS_PER_HOUR);
    analytics.sqlite.exec(
      `INSERT INTO api_errors (hour, route, message, n) VALUES
         ('2026-12-31T13', 'GET /api/v1/posts/:id', 'Error: boom', 9),
         ('2026-12-31T09', 'GET /api/v1/old', 'Error: earlier', 50)`,
    );
    await checkHealth(env, ok, NOW);
    expect(sent[0]!.text).toContain("9 × GET /api/v1/posts/:id: Error: boom");
    expect(sent[0]!.text).not.toContain("earlier");
  });

  it("puts every problem in one email and escapes it for HTML", async () => {
    errorsInHour("2026-12-31T14", ERRORS_PER_HOUR);
    await checkHealth(env, [{ name: "retention", status: "failed", ms: 1, error: "<b>bad</b>" }], NOW);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.html).toContain("&lt;b&gt;bad");
    expect(sent[0]!.html).not.toContain("<b>bad");
  });

  it("does not repeat a problem for 6 hours, but tells a new one at once", async () => {
    const failed = (name: string): CronResult => ({ name, status: "failed", ms: 1, error: "x" });
    await checkHealth(env, [failed("retention")], NOW);
    await checkHealth(env, [failed("retention")], NOW + HOUR);
    expect(sent).toHaveLength(1);
    await checkHealth(env, [failed("retention"), failed("search backfill")], NOW + 2 * HOUR);
    expect(sent).toHaveLength(2);
    expect(sent[1]!.text).toContain("search backfill");
    expect(sent[1]!.text).not.toContain("retention");
    await checkHealth(env, [failed("retention")], NOW + 6 * HOUR);
    expect(sent).toHaveLength(3);
  });

  it("tries again on the next run when the email could not be sent", async () => {
    const failed: CronResult[] = [{ name: "retention", status: "failed", ms: 1, error: "x" }];
    const working = env.EMAIL;
    env.EMAIL = { send: async () => Promise.reject(new Error("mail down")) } as unknown as SendEmail;
    await expect(checkHealth(env, failed, NOW)).rejects.toThrow("mail down");
    env.EMAIL = working;
    await checkHealth(env, failed, NOW + 5 * 60_000);
    expect(sent).toHaveLength(1);
  });
});

describe("events nobody could handle (the dead-letter queue)", () => {
  const event = { id: "ev1", type: "post.created", data: { postId: "p1" } };
  const message = (body: unknown, id = "m1") => ({ id, body, ack: vi.fn(), retry: vi.fn() });

  it("knows the failed-events queues from the normal ones", () => {
    expect(["revo-events-dlq", "revo-events-dlq-staging"].map(isFailedEventsQueue)).toEqual([true, true]);
    expect(["revo-events", "revo-events-staging"].map(isFailedEventsQueue)).toEqual([false, false]);
  });

  it("keeps each event once and emails about it", async () => {
    const first = message(event);
    const again = message(event);
    await keepFailedEvents(env, [first, again] as never, NOW);
    expect(first.ack).toHaveBeenCalledOnce();
    expect(again.ack).toHaveBeenCalledOnce();
    const rows = analytics.sqlite.prepare("SELECT id, type, payload FROM failed_events").all();
    expect(rows).toHaveLength(1);
    expect(JSON.parse((rows[0] as { payload: string }).payload)).toEqual(event);

    await checkHealth(env, ok, NOW + 60_000);
    expect(sent[0]!.text).toContain("post.created");
  });

  it("emails again when an event that was sent again fails again", async () => {
    await keepFailedEvents(env, [message(event)] as never, NOW);
    await checkHealth(env, ok, NOW);
    await keepFailedEvents(env, [message(event)] as never, NOW + 24 * HOUR);
    await checkHealth(env, ok, NOW + 24 * HOUR);
    expect(sent).toHaveLength(2);
  });

  it("keeps a message without a usable event under the message's own id", async () => {
    await keepFailedEvents(env, [message(null, "m9")] as never, NOW);
    expect(analytics.sqlite.prepare("SELECT id, type FROM failed_events").get()).toEqual({
      id: "m9",
      type: "unknown",
    });
  });

  it("leaves the message in the queue when it could not be saved", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    analytics.sqlite.exec("DROP TABLE failed_events");
    const lost = message(event);
    await keepFailedEvents(env, [lost] as never, NOW);
    expect(lost.ack).not.toHaveBeenCalled();
    expect(lost.retry).toHaveBeenCalledOnce();
  });
});

describe("what a server error was", () => {
  it("is counted per route and reason, without the ids in the address", async () => {
    const app = new Hono<AppEnv>();
    app.use(requestMetrics);
    app.onError((_, c) => c.text("no", 500));
    app.get("/posts/:id", () => {
      throw new Error("boom");
    });
    const waits: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => void waits.push(p), passThroughOnException() {} };
    for (const id of ["secret-1", "secret-2"]) await app.request(`/posts/${id}`, {}, env, ctx as never);
    await Promise.all(waits);
    expect(analytics.sqlite.prepare("SELECT route, message, n FROM api_errors").all()).toEqual([
      { route: "GET /posts/:id", message: "Error: boom", n: 2 },
    ]);
  });
});

describe("the queue settings", () => {
  it("read the failed-events queue in staging and production", () => {
    const text = readFileSync(new URL("../wrangler.jsonc", import.meta.url).pathname, "utf8");
    for (const queue of ["revo-events-dlq-staging", "revo-events-dlq"]) {
      expect(text).toContain(`"dead_letter_queue": "${queue}"`);
      expect(text).toContain(`"queue": "${queue}"`);
    }
  });
});
