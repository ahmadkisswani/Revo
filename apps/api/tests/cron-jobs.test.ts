import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";

// The real jobs talk to D1 and the service Workers; here we only check what the cron asks of them.
vi.mock("cloudflare:workers", () => ({ DurableObject: class {} }));
vi.mock("../src/lib/outbox", async (real) => ({
  ...(await real<object>()),
  relayAllOutboxes: vi.fn(async () => undefined),
}));
vi.mock("../src/modules/reports/service", async (real) => ({
  ...(await real<object>()),
  checkReported: vi.fn(async () => ({ removed: 0 })),
}));
vi.mock("../src/modules/posts/explore", async (real) => ({
  ...(await real<object>()),
  refillPostTopics: vi.fn(async () => 0),
}));
vi.mock("../src/lib/retention", async (real) => ({
  ...(await real<object>()),
  runRetention: vi.fn(async () => undefined),
}));
vi.mock("../src/modules/auth/purge", async (real) => ({
  ...(await real<object>()),
  purgeDueAccounts: vi.fn(async () => []),
}));
vi.mock("../src/modules/push/public", async (real) => ({
  ...(await real<object>()),
  forgetEndedPushSignIns: vi.fn(async () => 0),
}));
vi.mock("../src/modules/search/indexer", async (real) => ({
  ...(await real<object>()),
  backfillSearch: vi.fn(async () => undefined),
}));

vi.mock("../src/lib/health", async (real) => ({
  ...(await real<object>()),
  checkHealth: vi.fn(async () => undefined),
  keepFailedEvents: vi.fn(async () => undefined),
}));

const { cronJobs, runCron, refillTime, TOPICS_REFILL_MAX_MS } = await import("../src/cron-jobs");
const { checkReported } = await import("../src/modules/reports/service");
const { refillPostTopics } = await import("../src/modules/posts/explore");
const { purgeDueAccounts } = await import("../src/modules/auth/purge");
const { backfillSearch } = await import("../src/modules/search/indexer");
const { runRetention } = await import("../src/lib/retention");
const { forgetEndedPushSignIns } = await import("../src/modules/push/public");

const { checkHealth, keepFailedEvents } = await import("../src/lib/health");

const env = {} as Env;
/** 02:00 UTC is the nightly run; the rest of hour 02 purges accounts; 14:35 UTC is a normal run. */
const NIGHT = Date.UTC(2026, 11, 25, 2, 0);
const PURGE_HOUR = Date.UTC(2026, 11, 25, 2, 35);
const DAY = Date.UTC(2026, 11, 25, 14, 35);

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe("the cron job list", () => {
  it("runs events first, then the AI check, topics and search on a normal run", () => {
    expect(cronJobs(env, DAY).map((j) => j.name)).toEqual([
      "outbox relay",
      "AI report check",
      "post topics refill",
      "search backfill",
    ]);
  });

  it("runs retention and account purge right after the events on the nightly run", () => {
    // Before the AI check and the refill, so a slow night can't use up their time (ADR 0064).
    expect(cronJobs(env, NIGHT).map((j) => j.name)).toEqual([
      "outbox relay",
      "retention",
      "account purge",
      "AI report check",
      "post topics refill",
      "search backfill",
      "push sign-ins",
    ]);
  });

  it("purges accounts on every run of hour 02, but runs retention only once", () => {
    // 12 runs of up to 5 accounts each, so the purge keeps up (retention once is enough).
    for (const minute of [5, 35, 55]) {
      expect(cronJobs(env, Date.UTC(2026, 11, 25, 2, minute)).map((j) => j.name)).toEqual([
        "outbox relay",
        "account purge",
        "AI report check",
        "post topics refill",
        "search backfill",
      ]);
    }
    expect(cronJobs(env, Date.UTC(2026, 11, 25, 3, 0)).map((j) => j.name)).not.toContain("account purge");
    expect(cronJobs(env, Date.UTC(2026, 11, 25, 1, 55)).map((j) => j.name)).not.toContain("account purge");
  });

  it("gives the deadline to the jobs that can stop early", async () => {
    const deadline = Date.now() + 200_000;
    for (const job of cronJobs(env, NIGHT)) await job.run(deadline);
    expect(vi.mocked(checkReported).mock.calls[0]).toEqual([env, deadline]);
    expect(vi.mocked(purgeDueAccounts).mock.calls[0]).toEqual([env, undefined, deadline]);
    expect(vi.mocked(backfillSearch).mock.calls[0]).toEqual([env, { deadline }]);
    // The refill gets at most a minute, never all the time left.
    const refillMs = vi.mocked(refillPostTopics).mock.calls[0]?.[1];
    expect(refillMs).toBe(TOPICS_REFILL_MAX_MS);
    expect(runRetention).toHaveBeenCalledOnce();
    expect(vi.mocked(forgetEndedPushSignIns).mock.calls[0]).toEqual([env, deadline]);
  });

  it("does not retry the AI report check, as a retry could give a second strike", () => {
    // Only until the moderation check writes the strike and the check together.
    const retry = Object.fromEntries(cronJobs(env, NIGHT).map((j) => [j.name, j.retry !== false]));
    expect(retry).toEqual({
      "outbox relay": true,
      retention: true,
      "account purge": true,
      "AI report check": false,
      "post topics refill": true,
      "search backfill": true,
      "push sign-ins": true,
    });
  });

  it("caps the topics refill at a minute, or the time left", () => {
    expect(TOPICS_REFILL_MAX_MS).toBe(60_000);
    expect(refillTime(1_000 + 240_000, 1_000)).toBe(60_000);
    expect(refillTime(1_000 + 20_000, 1_000)).toBe(20_000);
    expect(refillTime(1_000, 5_000)).toBe(0);
  });
});

describe("a cron run", () => {
  it("runs the nightly list one job at a time", async () => {
    let running = 0;
    let most = 0;
    const slow = async () => {
      running++;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 1));
      running--;
    };
    for (const fn of [checkReported, refillPostTopics, runRetention, purgeDueAccounts, backfillSearch]) {
      vi.mocked(fn as () => Promise<unknown>).mockImplementationOnce(slow as never);
    }
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const results = await runCron(env, NIGHT);
    expect(most).toBe(1);
    expect(results.map((r) => [r.name, r.status])).toEqual([
      ["outbox relay", "ok"],
      ["retention", "ok"],
      ["account purge", "ok"],
      ["AI report check", "ok"],
      ["post topics refill", "ok"],
      ["search backfill", "ok"],
      ["push sign-ins", "ok"],
    ]);
  });

  it("purges but keeps retention for the night run during the rest of hour 02", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    await runCron(env, PURGE_HOUR);
    expect(purgeDueAccounts).toHaveBeenCalledOnce();
    expect(runRetention).not.toHaveBeenCalled();
  });

  it("has no nightly jobs on a normal run", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const results = await runCron(env, DAY);
    expect(results.map((r) => r.name)).not.toContain("retention");
    expect(runRetention).not.toHaveBeenCalled();
    expect(purgeDueAccounts).not.toHaveBeenCalled();
  });

  it("fails at the end, after every job ran, when a job failed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(checkReported).mockRejectedValueOnce(new Error("moderation down"));
    await expect(runCron(env, NIGHT)).rejects.toThrow(/1 cron job failed: AI report check/);
    // The jobs after the failed one still ran.
    expect(refillPostTopics).toHaveBeenCalledOnce();
    expect(backfillSearch).toHaveBeenCalledOnce();
  });
});

describe("the health check", () => {
  it("runs after the jobs and gets their results, with the reason of a failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(backfillSearch).mockRejectedValueOnce(new Error("search down"));
    await expect(runCron(env, DAY)).rejects.toThrow(/search backfill/);
    const [, results, at] = vi.mocked(checkHealth).mock.calls[0]!;
    expect(results).toHaveLength(4);
    expect(results.at(-1)).toMatchObject({ status: "failed", error: "Error: search down" });
    expect(at).toBe(DAY);
  });

  it("makes the run fail when it can't tell anyone, so Cloudflare still shows it", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(checkHealth).mockRejectedValueOnce(new Error("mail down"));
    await expect(runCron(env, DAY)).rejects.toThrow(/1 cron job failed: health check/);
  });
});

describe("queue()", () => {
  it("keeps what lands in the failed-events queue instead of handling it again", async () => {
    const worker = (await import("../src/index")).default;
    const messages = [{ id: "m1", body: { id: "e1", type: "car.added" } }];
    await worker.queue({ queue: "revo-events-dlq", messages } as never, env);
    expect(keepFailedEvents).toHaveBeenCalledWith(env, messages);
  });
});

describe("scheduled()", () => {
  it("sends the run through runCron, never retried by the platform, and reports its result", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(backfillSearch).mockRejectedValueOnce(new Error("search down"));
    const worker = (await import("../src/index")).default;
    const waited: Promise<unknown>[] = [];
    const controller = { scheduledTime: DAY, cron: "*/5 * * * *", noRetry: vi.fn() };
    await worker.scheduled(controller as never, env, {
      waitUntil: (p: Promise<unknown>) => void waited.push(p),
      passThroughOnException: () => undefined,
      props: {},
    } as never);
    expect(controller.noRetry).toHaveBeenCalledOnce();
    expect(waited).toHaveLength(1);
    // The failure reaches Cloudflare (Cron "Past Events"), after the other jobs ran.
    await expect(waited[0]).rejects.toThrow(/search backfill/);
    expect(checkReported).toHaveBeenCalledOnce();
  });
});
