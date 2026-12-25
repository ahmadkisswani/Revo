import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { checkReported } from "../src/modules/reports/service";

afterEach(() => vi.restoreAllMocks());

/** One AI run's order (ADR 0067), with the moderation Worker and the databases faked. */
function setup(options: { failMessage?: string; failAll?: boolean } = {}) {
  const calls: string[] = [];
  const notices: { to: string[]; kind: string; extra: string }[] = [];
  const plan = (targetId: string) => ({
    kind: "message",
    targetId,
    parentId: "chat1",
    ownerId: "o1",
    content: "remove",
    account: "strike",
    outcome: "removed",
  });
  const env = {
    ADMIN_IDS: "",
    AUTH_DB: {
      prepare: () => ({
        bind: () => ({
          all: async () => ({
            results: [{ id: "o1", email: "o@x.test", created_at: "2026-01-01T00:00:00Z" }],
          }),
        }),
      }),
    },
    CHATS_DB: {
      prepare: () => ({
        bind: (_body: string, id: string) => ({
          run: async () => {
            calls.push(`remove ${id}`);
            if (id === options.failMessage) throw new Error("D1 overloaded");
          },
        }),
      }),
    },
    MODERATION: {
      reportsToDecide: async () => [
        { kind: "message", targetId: "m1", ownerId: "o1", reporterIds: ["o1", "newbie"] },
        { kind: "message", targetId: "m2", ownerId: "o1", reporterIds: [] },
      ],
      planReport: async (
        _kind: string,
        id: string,
        owner: { ageDays: number; protected: boolean },
        untrusted: string[],
      ) => {
        if (options.failAll) throw new Error("D1 overloaded");
        calls.push(`plan ${id} age>300:${owner.ageDays > 300} untrusted:${untrusted.join(",")}`);
        return plan(id);
      },
      applyReport: async (p: { targetId: string }) => {
        calls.push(`apply ${p.targetId}`);
        return { applied: true };
      },
      answerAppeals: async () => {
        calls.push("appeals");
        return [];
      },
    },
    ALERTS: {
      notify: async (to: string[], n: { kind: string; extra: string }) => {
        notices.push({ to, kind: n.kind, extra: n.extra });
      },
    },
  } as unknown as Env;
  return { env, calls, notices };
}

describe("an AI run (ADR 0067)", () => {
  it("takes the content down first, then writes the decision; then answers appeals", async () => {
    const { env, calls } = setup();
    expect(await checkReported(env)).toEqual({ removed: 2, decided: 2, appeals: 0 });
    expect(calls).toEqual([
      "plan m1 age>300:true untrusted:newbie",
      "remove m1",
      "apply m1",
      "plan m2 age>300:true untrusted:",
      "remove m2",
      "apply m2",
      "appeals",
    ]);
  });

  it("writes no decision (no strike) when taking down fails, and goes on with the others", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { env, calls } = setup({ failMessage: "m1" });
    expect(await checkReported(env)).toEqual({ removed: 1, decided: 1, appeals: 0 });
    expect(calls).not.toContain("apply m1");
    expect(calls).toContain("apply m2");
  });

  it("stops between items at the deadline", async () => {
    const { env, calls } = setup();
    expect(await checkReported(env, Date.now() - 1)).toEqual({ removed: 0, decided: 0, appeals: 0 });
    expect(calls).toEqual([]);
  });

  it("tells the owner what happened (never who reported)", async () => {
    const { env, notices } = setup();
    await checkReported(env);
    expect(notices).toEqual([
      { to: ["o1"], kind: "moderation", extra: "removed" },
      { to: ["o1"], kind: "moderation", extra: "removed" },
    ]);
  });

  it("fails the run when every item failed, so the cron shows it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { env } = setup({ failAll: true });
    await expect(checkReported(env)).rejects.toThrow(/all 2 decisions failed/);
  });
});
