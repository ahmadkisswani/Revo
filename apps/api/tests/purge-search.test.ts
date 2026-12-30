import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";

// Only the order of work and the calls to the search service are checked here; the full erase
// runs for real in account-purge.test.ts.
vi.mock("../src/modules/posts/public", () => ({
  undoAccountActivity: vi.fn(async () => undefined),
  eraseAccountPosts: vi.fn(async () => ({ postIds: ["p1", "p2", "p3"], photoIds: [] })),
}));
vi.mock("../src/modules/market/public", () => ({
  eraseAccountListings: vi.fn(async () => ({ listingIds: ["l1"], photoIds: [] })),
}));
vi.mock("../src/modules/garage/public", () => ({ eraseAccountCars: vi.fn(async () => []) }));
vi.mock("../src/modules/people/public", () => ({
  unfollowEveryone: vi.fn(async () => undefined),
  eraseAccountProfile: vi.fn(async () => null),
}));
vi.mock("../src/modules/groups/public", () => ({ leaveAllGroups: vi.fn(async () => undefined) }));
vi.mock("../src/modules/push/public", () => ({ forgetAccountPush: vi.fn(async () => undefined) }));
vi.mock("../src/lib/analytics", () => ({ forgetActiveDays: vi.fn(async () => undefined) }));
vi.mock("../src/modules/push/public", () => ({ forgetAccountPush: vi.fn(async () => undefined) }));
vi.mock("../src/lib/photos", () => ({ photoStore: () => ({ delete: async () => undefined }) }));
vi.mock("../src/modules/auth/repository", () => ({
  deleteAccountRows: vi.fn(async (_env: unknown, _id: string) => undefined),
  dueAccountIds: vi.fn(async () => ["a1", "a2", "a3"]),
  recordPurgeFailure: vi.fn(async (_env: unknown, _id: string) => undefined),
}));

const { AccountPurgeFailed, purgeAccount, purgeDueAccounts, purgeNow } =
  await import("../src/modules/auth/purge");
const { deleteAccountRows, recordPurgeFailure } = await import("../src/modules/auth/repository");

function fakeSearch() {
  const calls: string[] = [];
  let running = 0;
  let most = 0;
  const call =
    (name: string) =>
    async (...args: unknown[]) => {
      running++;
      most = Math.max(most, running);
      calls.push(`${name}(${JSON.stringify(args)})`);
      await new Promise((resolve) => setTimeout(resolve, 1));
      running--;
    };
  const SEARCH = {
    removeMany: call("removeMany"),
    remove: call("remove"),
    forget: call("forget"),
    upsert: call("upsert"),
  };
  return { env: { SEARCH, APP_ENV: "test" } as unknown as Env, calls, most: () => most };
}

beforeEach(() => {
  vi.clearAllMocks();
  // clearAllMocks keeps implementations; reset the one tests change, so order does not matter.
  vi.mocked(deleteAccountRows).mockImplementation(async () => undefined);
});

describe("account purge and search", () => {
  it("removes the person's things from search in a few calls, one at a time", async () => {
    const search = fakeSearch();
    await purgeAccount(search.env, "a1");
    expect(search.calls).toEqual([
      'removeMany(["post",["p1","p2","p3"]])',
      'removeMany(["listing",["l1"]])',
      'remove(["person","a1"])',
      'forget(["a1"])',
    ]);
    expect(search.most()).toBe(1);
    expect(deleteAccountRows).toHaveBeenCalledOnce();
  });

  it("still deletes the account when search is down, and logs it", async () => {
    const search = fakeSearch();
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    (search.env.SEARCH as unknown as Record<string, unknown>).removeMany = async () => {
      throw new Error("search down");
    };
    await purgeAccount(search.env, "a1");
    // The person and their taste still leave search, and the account is still deleted.
    expect(search.calls).toEqual(['remove(["person","a1"])', 'forget(["a1"])']);
    expect(deleteAccountRows).toHaveBeenCalledOnce();
    expect(log.mock.calls.map((c) => String(c[0]))).toEqual([
      expect.stringContaining('"part":"posts"'),
      expect.stringContaining('"part":"listings"'),
    ]);
    expect(String(log.mock.calls[0]?.[0])).toContain("search down");
    log.mockRestore();
  });

  it("stops between accounts when the cron's time is up", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const search = fakeSearch();
    // The deadline has passed: nothing is started; the accounts wait for the next night.
    expect(await purgeDueAccounts(search.env, undefined, Date.now() - 1)).toEqual([]);
    expect(deleteAccountRows).not.toHaveBeenCalled();
    expect(await purgeDueAccounts(search.env, undefined, Date.now() + 60_000)).toEqual(["a1", "a2", "a3"]);
  });

  it("stops after the account in progress when the deadline passes mid-run", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    let clock = 0;
    vi.spyOn(Date, "now").mockImplementation(() => clock);
    // The first account takes all the time left.
    vi.mocked(deleteAccountRows).mockImplementationOnce(async () => void (clock = 2_000));
    expect(await purgeDueAccounts(fakeSearch().env, undefined, 1_000)).toEqual(["a1"]);
    expect(deleteAccountRows).toHaveBeenCalledOnce();
    vi.mocked(Date.now).mockRestore();
  });

  it("tries every account, then fails naming how many could not be deleted", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(deleteAccountRows).mockImplementation(async (_env, id) => {
      if (id === "a2") throw new Error("D1 busy");
    });
    const error = await purgeDueAccounts(fakeSearch().env).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AccountPurgeFailed);
    expect((error as InstanceType<typeof AccountPurgeFailed>).deleted).toEqual(["a1", "a3"]);
    expect((error as Error).message).toBe("1 of 3 accounts could not be deleted; tried again next run");
    // No account ids (or emails) in the message that goes to the cron's Past Events.
    expect((error as Error).message).not.toMatch(/a2/);
    // The failed account goes to the back of the queue, so it never blocks the others.
    expect(vi.mocked(recordPurgeFailure).mock.calls.map((c) => c[1])).toEqual(["a2"]);
  });

  it("gives the admin route what was deleted and how many failed, without throwing", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(deleteAccountRows).mockImplementation(async (_env, id) => {
      if (id === "a3") throw new Error("D1 busy");
    });
    expect(await purgeNow(fakeSearch().env)).toEqual({ deleted: ["a1", "a2"], failed: 1 });
    // The next run, after the problem is gone.
    vi.mocked(deleteAccountRows).mockImplementation(async () => undefined);
    expect(await purgeNow(fakeSearch().env)).toEqual({ deleted: ["a1", "a2", "a3"], failed: 0 });
  });
});
