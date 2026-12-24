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
vi.mock("../src/lib/analytics", () => ({ forgetActiveDays: vi.fn(async () => undefined) }));
vi.mock("../src/lib/photos", () => ({ photoStore: () => ({ delete: async () => undefined }) }));
vi.mock("../src/modules/auth/repository", () => ({
  deleteAccountRows: vi.fn(async () => undefined),
  dueAccountIds: vi.fn(async () => ["a1", "a2", "a3"]),
}));

const { purgeAccount, purgeDueAccounts } = await import("../src/modules/auth/purge");
const { deleteAccountRows } = await import("../src/modules/auth/repository");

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

beforeEach(() => vi.clearAllMocks());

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
    expect(deleteAccountRows).toHaveBeenCalledOnce();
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
});
