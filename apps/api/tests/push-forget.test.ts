import { describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { forgetAccountPush } from "../src/modules/push/public";

describe("forgetAccountPush", () => {
  it("never stops an account erase when the alerts Worker fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const env = {
      ALERTS: {
        forgetAccount: vi.fn(async () => {
          throw new Error("alerts down");
        }),
      },
    } as unknown as Env;
    await expect(forgetAccountPush(env, "a1")).resolves.toBeUndefined();
    expect(String(log.mock.calls[0]?.[0])).toContain("push forget account failed");
    log.mockRestore();
  });

  it("asks the alerts Worker to forget the account", async () => {
    const forgetAccount = vi.fn(async () => undefined);
    await forgetAccountPush({ ALERTS: { forgetAccount } } as unknown as Env, "a2");
    expect(forgetAccount).toHaveBeenCalledWith("a2");
  });
});
