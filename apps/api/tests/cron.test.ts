import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { runInTurn, type CronJob } from "../src/lib/cron";
import { BACKFILL_PAGE_SIZE, backfillSearch } from "../src/modules/search/indexer";

const tick = () => new Promise((resolve) => setTimeout(resolve, 1));

afterEach(() => vi.restoreAllMocks());

describe("cron jobs", () => {
  it("runs the jobs one after another, never at the same moment", async () => {
    let running = 0;
    let most = 0;
    const order: string[] = [];
    const job = (name: string): CronJob => ({
      name,
      run: async () => {
        running++;
        most = Math.max(most, running);
        await tick();
        order.push(name);
        running--;
      },
    });
    const report = await runInTurn([job("outbox"), job("reports"), job("search")], { budgetMs: 60_000 });
    expect(most).toBe(1);
    expect(order).toEqual(["outbox", "reports", "search"]);
    expect(report.map((r) => r.status)).toEqual(["ok", "ok", "ok"]);
  });

  it("goes on after a job fails, and logs which job it was", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const ran: string[] = [];
    const report = await runInTurn(
      [
        {
          name: "reports",
          run: async () => {
            throw new Error("boom");
          },
        },
        { name: "search", run: async () => void ran.push("search") },
      ],
      { budgetMs: 60_000 },
    );
    expect(ran).toEqual(["search"]);
    expect(report.map((r) => r.status)).toEqual(["failed", "ok"]);
    const logged = JSON.parse(String(log.mock.calls[0]?.[0]));
    expect(logged).toMatchObject({ level: "error", job: "reports" });
    expect(logged.error).toContain("boom");
  });

  it("tries once more when D1 is overloaded, but not for other errors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    let busy = 0;
    let broken = 0;
    const report = await runInTurn(
      [
        {
          name: "search",
          run: async () => {
            if (busy++ === 0) throw new Error("D1_ERROR: D1 DB is overloaded. Requests queued for too long.");
          },
        },
        {
          name: "reports",
          run: async () => {
            broken++;
            throw new Error("no such table");
          },
        },
      ],
      { budgetMs: 60_000, retryDelayMs: 1 },
    );
    expect(busy).toBe(2);
    expect(broken).toBe(1);
    expect(report.map((r) => r.status)).toEqual(["ok", "failed"]);
  });

  it("also tries once more after a transient D1 error, and logs a warning when that works", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    let tries = 0;
    const report = await runInTurn(
      [
        {
          name: "outbox relay",
          run: async () => {
            if (tries++ === 0) throw new Error("D1_ERROR: Network connection lost.");
          },
        },
      ],
      { budgetMs: 60_000, retryDelayMs: 1 },
    );
    expect(tries).toBe(2);
    expect(report.map((r) => r.status)).toEqual(["ok"]);
    // A warning, not an error: nothing failed in the end.
    expect(error).not.toHaveBeenCalled();
    expect(JSON.parse(String(warn.mock.calls[0]?.[0]))).toMatchObject({
      level: "warn",
      message: "cron job ok after retry",
      job: "outbox relay",
    });
    expect(String(warn.mock.calls[0]?.[0])).toContain("Network connection lost");
  });

  it("never retries a job that is not safe to repeat", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    let tries = 0;
    const report = await runInTurn(
      [
        {
          name: "AI report check",
          retry: false,
          run: async () => {
            tries++;
            throw new Error("D1_ERROR: Network connection lost.");
          },
        },
      ],
      { budgetMs: 60_000, retryDelayMs: 1 },
    );
    expect(tries).toBe(1);
    expect(report.map((r) => r.status)).toEqual(["failed"]);
  });

  it("does not start more jobs once the time is used up", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    let clock = 0;
    const ran: string[] = [];
    const report = await runInTurn(
      [
        {
          name: "slow",
          run: async () => {
            ran.push("slow");
            clock += 5_000;
          },
        },
        { name: "later", run: async () => void ran.push("later") },
      ],
      { budgetMs: 4_000, now: () => clock },
    );
    expect(ran).toEqual(["slow"]);
    expect(report.map((r) => r.status)).toEqual(["ok", "skipped"]);
  });

  it("ends with one summary line, an error when a job failed", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const info = vi.spyOn(console, "log").mockImplementation(() => undefined);
    await runInTurn([{ name: "fine", run: async () => undefined }], { budgetMs: 60_000 });
    expect(JSON.parse(String(info.mock.calls.at(-1)?.[0]))).toMatchObject({
      level: "info",
      message: "cron run done",
      ok: ["fine"],
      failed: [],
      skipped: [],
    });
    await runInTurn(
      [
        { name: "broken", run: async () => Promise.reject(new Error("x")) },
        { name: "fine", run: async () => undefined },
      ],
      { budgetMs: 60_000 },
    );
    expect(JSON.parse(String(error.mock.calls.at(-1)?.[0]))).toMatchObject({
      level: "error",
      message: "cron run done",
      ok: ["fine"],
      failed: ["broken"],
    });
  });

  it("gives each job the time left, so long jobs can stop early", async () => {
    let clock = 1_000;
    let deadline = 0;
    await runInTurn(
      [
        { name: "a", run: async () => void (clock += 500) },
        { name: "b", run: async (until) => void (deadline = until) },
      ],
      { budgetMs: 10_000, now: () => clock },
    );
    expect(deadline).toBe(11_000);
  });
});

/** A search service stand-in that records calls and how many were running at once. */
function fakeSearch(states: Record<string, { cursor: string | null; done: boolean }>) {
  const calls: string[] = [];
  let running = 0;
  let most = 0;
  const call =
    <T>(name: string, value: (...args: never[]) => T) =>
    async (...args: never[]) => {
      running++;
      most = Math.max(most, running);
      calls.push(name);
      await tick();
      running--;
      return value(...args);
    };
  const SEARCH = {
    backfillStates: call("backfillStates", () => states),
    backfillState: call("backfillState", () => ({ cursor: null, done: false })),
    upsert: call("upsert", () => undefined),
    saveBackfill: call("saveBackfill", ((kind: string, cursor: string | null, done: boolean) => {
      states[kind] = { cursor, done };
    }) as never),
    embedPending: call("embedPending", () => 0),
  };
  return { SEARCH, calls, most: () => most };
}

describe("search backfill", () => {
  it("reads where it got to once, and only sends waiting vectors when all is filled", async () => {
    const done = { cursor: "x", done: true };
    const search = fakeSearch({ person: done, post: done, listing: done });
    await backfillSearch({ SEARCH: search.SEARCH } as unknown as Env);
    expect(search.calls).toEqual(["backfillStates", "embedPending"]);
  });

  it("uses small pages, one call at a time", () => {
    expect(BACKFILL_PAGE_SIZE).toBeLessThanOrEqual(25);
  });

  it("stops between pages when the time is up", async () => {
    const search = fakeSearch({
      person: { cursor: null, done: false },
      post: { cursor: null, done: false },
      listing: { cursor: null, done: false },
    });
    // The deadline has passed: nothing is read from the other databases, nothing is sent.
    await backfillSearch({ SEARCH: search.SEARCH } as unknown as Env, { deadline: 0, now: () => 1 });
    expect(search.calls).toEqual(["backfillStates"]);
    expect(search.most()).toBe(1);
  });
});

describe("search backfill pages", () => {
  it("fills kind by kind, page by page, and remembers where it got to", async () => {
    const search = fakeSearch({
      person: { cursor: null, done: false },
      post: { cursor: "p-start", done: false },
      listing: { cursor: null, done: true },
    });
    const asked: { kind: string; after: string | null; limit: number }[] = [];
    const page =
      (kind: string, sizes: number[]) => async (_env: Env, after: string | null, limit: number) => {
        asked.push({ kind, after, limit });
        const size = sizes.shift() ?? 0;
        const docs = Array.from({ length: size }, (_, i) => ({
          kind: kind as "post",
          id: `${kind}${asked.length}-${i}`,
          text: "x",
          boost: 0,
          createdAt: "2026-12-24",
        }));
        return { docs, cursor: size ? `${kind}-c${asked.length}` : after };
      };
    const env = { SEARCH: search.SEARCH } as unknown as Env;
    await backfillSearch(env, {
      pages: {
        person: page("person", [BACKFILL_PAGE_SIZE, 3]),
        post: page("post", [BACKFILL_PAGE_SIZE, BACKFILL_PAGE_SIZE, BACKFILL_PAGE_SIZE]),
      },
    });
    expect(search.most()).toBe(1);
    expect(asked.every((a) => a.limit === BACKFILL_PAGE_SIZE)).toBe(true);
    expect(asked.map((a) => a.kind)).toEqual(["person", "person", "post", "post"]);
    expect(asked[2]?.after).toBe("p-start");
    // People are all in; posts go on from the last page next run; listings were done already.
    const states = await search.SEARCH.backfillStates();
    expect(states.person).toEqual({ cursor: "person-c2", done: true });
    expect(states.post).toEqual({ cursor: "post-c4", done: false });
  });
});
