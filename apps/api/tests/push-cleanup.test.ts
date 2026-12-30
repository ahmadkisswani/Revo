import { describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";

// Which sign-ins are open is the auth module's answer; here only the paging and the calls are checked.
const open = new Set(["s1", "s3", "s250"]);
vi.mock("../src/modules/auth/public", () => ({
  openSessionIds: vi.fn(async (_env: unknown, ids: string[]) => ids.filter((id) => open.has(id))),
}));
const { forgetEndedPushSignIns } = await import("../src/modules/push/public");

describe("phones of sign-ins that ran out (ADR 0080)", () => {
  it("asks alerts for the sign-ins page by page and forgets only the ended ones", async () => {
    const sessions = Array.from({ length: 250 }, (_, i) => `s${i + 1}`).sort();
    const forgotten: string[][] = [];
    const ALERTS = {
      deviceSessions: vi.fn(async (after: string, limit: number) =>
        sessions.filter((id) => id > after).slice(0, limit),
      ),
      forgetSessions: vi.fn(async (ids: string[]) => {
        forgotten.push(ids);
      }),
    };
    const ended = await forgetEndedPushSignIns({ ALERTS } as unknown as Env);
    expect(ended).toBe(247);
    expect(ALERTS.deviceSessions).toHaveBeenCalledTimes(2);
    expect(forgotten.flat()).not.toContain("s1");
    expect(forgotten.flat()).not.toContain("s250");
    expect(forgotten.flat()).toContain("s2");
  });

  it("stops when the cron's time is up", async () => {
    const ALERTS = {
      deviceSessions: vi.fn(async () => ["s9"]),
      forgetSessions: vi.fn(async () => undefined),
    };
    expect(await forgetEndedPushSignIns({ ALERTS } as unknown as Env, Date.now() - 1)).toBe(0);
    expect(ALERTS.deviceSessions).not.toHaveBeenCalled();
  });
});
