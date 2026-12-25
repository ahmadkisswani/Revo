import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerAppeals } from "../src/appeals";
import type { CheckEnv } from "../src/check";
import { applyReport, planReport, type OwnerFacts } from "../src/report-checks";
import { addAppeal, addReport, decisionLog, undoDecision } from "../src/reports";
import { fakeD1, fakeModel } from "./support/d1";

const OLD: OwnerFacts = { ageDays: 400, protected: false };

let d1: ReturnType<typeof fakeD1>;
let model: ReturnType<typeof fakeModel>;
let env: CheckEnv;

beforeEach(() => {
  d1 = fakeD1();
  model = fakeModel();
  vi.stubGlobal("fetch", model.fetcher);
  env = {
    MODERATION_DB: d1.db,
    OPENAI_API_KEY: "test-key",
    OPENAI_MODERATION_URL: "http://fake/v1/moderations",
  };
});
afterEach(() => vi.unstubAllGlobals());

let n = 0;
async function report(
  targetId: string,
  body: string,
  reason = "harassment",
  reporter = `r${++n}`,
  kind: "post" | "listing" = "post",
) {
  await addReport(env, {
    reporterId: reporter,
    kind,
    targetId,
    parentId: null,
    ownerId: "owner",
    snippet: body,
    reason,
  });
}

/** One AI run on one thing, the way the API does it: plan, (take down), apply. */
async function decide(targetId: string, owner = OLD, kind = "post") {
  const plan = await planReport(env, kind, targetId, owner);
  if (!plan) return null;
  await applyReport(env, plan);
  return plan;
}

const strikes = () => d1.count("SELECT COUNT(*) AS n FROM strikes WHERE account_id = 'owner'");
const suspendedUntil = () =>
  (
    d1.sqlite
      .prepare("SELECT MAX(until) AS u FROM actions WHERE account_id = 'owner' AND kind = 'suspension'")
      .get() as { u: string | null }
  ).u;

describe("the AI decides reports (ADR 0067)", () => {
  it("first bullying: removed + strike; second: warning; third in 30 days: 7-day suspension", async () => {
    model.flag("BULLY", { harassment: 0.9 });
    await report("p1", "you are a BULLY loser");
    expect(await decide("p1")).toMatchObject({ rule: "R3-first", content: "remove", account: "strike" });
    await report("p2", "BULLY again");
    expect(await decide("p2")).toMatchObject({ rule: "R3-second", account: "warning" });
    expect(suspendedUntil()).toBeNull();
    await report("p3", "still a BULLY");
    expect(await decide("p3")).toMatchObject({ rule: "R4-repeat", account: "suspension", days: 7 });
    expect(strikes()).toBe(3);
    const until = Date.parse(suspendedUntil()!);
    expect(until - Date.now()).toBeGreaterThan(6.9 * 86_400_000);

    // Every decision is in the log with what, why, the scores and the rule.
    const log = await decisionLog(env);
    expect(log.decisions.map((d) => d.rule)).toEqual(["R4-repeat", "R3-second", "R3-first"]);
    expect(log.decisions[0]).toMatchObject({
      source: "report",
      outcome: "suspended",
      category: "harassment",
      reason: "harassment",
      content: "removed",
      scores: { harassment: 0.9 },
      reporters: 1,
      by: "ai",
    });
    expect(log.waiting).toEqual({ reports: 0, appeals: 0 });
    // The strike says it came from a report (the Behaviour page counts these).
    const excerpt = d1.sqlite.prepare("SELECT excerpt FROM strikes LIMIT 1").get() as { excerpt: string };
    expect(excerpt.excerpt.startsWith("[reported]")).toBe(true);
  });

  it("continued after a suspension: a ban", async () => {
    model.flag("BULLY", { harassment: 0.9 });
    const ended = new Date(Date.now() - 10 * 86_400_000).toISOString();
    d1.sqlite
      .prepare(
        "INSERT INTO actions (id, account_id, kind, until, created_at) VALUES ('a0', 'owner', 'suspension', ?, ?)",
      )
      .run(ended, ended);
    await report("p1", "BULLY");
    expect(await decide("p1")).toMatchObject({ rule: "R5-after-suspension", account: "ban" });
    expect(suspendedUntil()!.startsWith("9999")).toBe(true);
  });

  it("threats and hate suspend at once; child abuse bans at once", async () => {
    model.flag("THREAT", { "harassment/threatening": 0.92 });
    await report("p1", "I will THREAT you", "other");
    expect(await decide("p1")).toMatchObject({
      rule: "R2-severe",
      category: "threat",
      account: "suspension",
    });
    model.flag("MINOR", { "sexual/minors": 0.9 });
    await report("p2", "MINOR", "spam");
    expect(await decide("p2")).toMatchObject({ rule: "R1-child", account: "ban" });
    expect(suspendedUntil()!.startsWith("9999")).toBe(true);
  });

  it("does nothing to clean content however many people report it", async () => {
    for (let i = 0; i < 6; i++) await report("p1", "Selling cheap parts, DM me", "harassment", `crowd${i}`);
    expect(await decide("p1")).toMatchObject({ rule: "R8-nothing", content: "keep", account: "none" });
    expect(strikes()).toBe(0);
    // Its reports are closed; a new report gets a new decision.
    expect(d1.count("SELECT COUNT(*) AS n FROM reports WHERE status = 'open'")).toBe(0);
    await report("p1", "Selling cheap parts, DM me", "spam", "late");
    expect(await decide("p1")).toMatchObject({ rule: "R8-nothing", reporters: 7 });
  });

  it("acts on spam from a brand-new account once 3 different people report it", async () => {
    await report("p1", "Cheap followers here", "spam", "a");
    await report("p1", "Cheap followers here", "spam", "b");
    expect(await decide("p1", { ageDays: 1, protected: false })).toMatchObject({ outcome: "no_action" });
    await report("p1", "Cheap followers here", "spam", "c");
    expect(await decide("p1", { ageDays: 1, protected: false })).toMatchObject({
      rule: "R6-new-account",
      content: "remove",
    });
    const excerpt = d1.sqlite.prepare("SELECT excerpt FROM strikes LIMIT 1").get() as { excerpt: string };
    expect(excerpt.excerpt.startsWith("[reported spam]")).toBe(true);
  });

  it("waits, writing nothing, when the model can't answer", async () => {
    model.state.down = true;
    await report("p1", "hello");
    expect(await planReport(env, "post", "p1", OLD)).toBeNull();
    expect(d1.count("SELECT COUNT(*) AS n FROM decisions")).toBe(0);
  });

  it("a failed save gives no strike, the next run applies it once, and a repeat writes nothing", async () => {
    model.flag("BULLY", { harassment: 0.9 });
    await report("p1", "BULLY");
    const plan = (await planReport(env, "post", "p1", OLD))!;
    d1.failNextBatch();
    await expect(applyReport(env, plan)).rejects.toThrow(/overloaded/);
    expect(strikes()).toBe(0);
    expect(d1.count("SELECT COUNT(*) AS n FROM decisions")).toBe(0);
    // The next run picks it again (its reports are still open) and applies it.
    const again = (await planReport(env, "post", "p1", OLD))!;
    expect(again.content).toBe("remove");
    expect(await applyReport(env, again)).toEqual({ applied: true });
    // Two runs at once, or a retry after a lost answer: still one strike.
    expect(await applyReport(env, again)).toEqual({ applied: false });
    expect(strikes()).toBe(1);
    expect(d1.count("SELECT COUNT(*) AS n FROM decisions")).toBe(1);
  });

  it("never acts on the super admin's content, but writes it in the log", async () => {
    model.flag("BULLY", { harassment: 0.9 });
    await report("p1", "BULLY");
    expect(await decide("p1", { ageDays: 400, protected: true })).toMatchObject({ rule: "R0-protected" });
    expect(strikes()).toBe(0);
  });
});

describe("the AI answers appeals (ADR 0067)", () => {
  async function suspendedFor(word: string, kind: "post" | "listing" = "post") {
    model.flag(word, { hate: 0.9 });
    await report("t1", `this has ${word} in it`, "hate", "r", kind);
    expect(await decide("t1", OLD, kind)).toMatchObject({ account: "suspension" });
  }

  it("accepts a clear mistake: lifts the suspension, removes the strike, brings the listing back", async () => {
    await suspendedFor("WORDX", "listing");
    model.flag("WORDX", { hate: 0.1 }); // looked at again, it is fine
    expect(await addAppeal(env, "owner", "This was a car name, not hate at all")).toBe("ok");
    const answers = await answerAppeals(env, 10);
    expect(answers).toEqual([
      { accountId: "owner", accepted: true, restore: [{ kind: "listing", targetId: "t1", parentId: null }] },
    ]);
    expect(suspendedUntil()).toBeNull();
    expect(strikes()).toBe(0);
    const log = await decisionLog(env);
    expect(log.decisions[0]).toMatchObject({ source: "appeal", outcome: "accepted", rule: "A2-mistake" });
    // The report decision it reversed shows as reversed, with no Undo left.
    expect(log.decisions[1]).toMatchObject({ source: "report", undone: true, canUndo: false });
    // Answered once only.
    expect(await answerAppeals(env, 10)).toEqual([]);
  });

  it("rejects when the content is still a problem, and an abusive appeal", async () => {
    await suspendedFor("WORDY");
    await addAppeal(env, "owner", "Please look again at my account");
    expect(await answerAppeals(env, 10)).toMatchObject([{ accepted: false }]);
    expect((await decisionLog(env)).decisions[0]).toMatchObject({
      outcome: "rejected",
      rule: "A3-confirmed",
    });
    expect(suspendedUntil()).not.toBeNull();

    model.flag("WORDY", { hate: 0.1 });
    await addAppeal(env, "owner", "fuck you all, give my account back");
    expect(await answerAppeals(env, 10)).toMatchObject([{ accepted: false }]);
    expect((await decisionLog(env)).decisions[0]).toMatchObject({ rule: "A1-abusive" });
  });

  it("waits when the model is down, and stops at the deadline", async () => {
    await suspendedFor("WORDZ");
    await addAppeal(env, "owner", "Please look again at my account");
    expect(await answerAppeals(env, 10, Date.now() - 1)).toEqual([]);
    model.state.down = true;
    expect(await answerAppeals(env, 10)).toEqual([]);
    expect(d1.count("SELECT COUNT(*) AS n FROM appeals WHERE status = 'open'")).toBe(1);
  });
});

describe("the super admin's emergency undo (ADR 0067)", () => {
  it("reverses the strike and the suspension once, and says what to bring back", async () => {
    model.flag("HATEW", { hate: 0.9 });
    await report("p1", "HATEW", "hate");
    await decide("p1");
    const [decision] = (await decisionLog(env)).decisions;
    expect(decision).toMatchObject({ canUndo: true, undone: false });
    expect(await undoDecision(env, decision!.id, "boss")).toEqual({
      result: "done",
      restore: { kind: "post", targetId: "p1", parentId: null },
    });
    expect(strikes()).toBe(0);
    expect(suspendedUntil()).toBeNull();
    expect(await undoDecision(env, decision!.id, "boss")).toEqual({ result: "nothing", restore: null });
    expect(await undoDecision(env, "nope", "boss")).toEqual({ result: "missing", restore: null });
    const log = (await decisionLog(env)).decisions;
    expect(log[0]).toMatchObject({ source: "undo", outcome: "undone", by: "boss" });
    expect(log[1]).toMatchObject({ undone: true, canUndo: false });
  });
});

describe("appeals against the super admin's own suspension", () => {
  it("are left for the super admin", async () => {
    const { suspend } = await import("../src/reports");
    await suspend(env, "owner", 3, "boss");
    await addAppeal(env, "owner", "Please look again at my account");
    expect(await answerAppeals(env, 10)).toEqual([]);
    expect(d1.count("SELECT COUNT(*) AS n FROM appeals WHERE status = 'open'")).toBe(1);
  });
});

describe("strikes from reports", () => {
  it("keep the real kind and where it was", async () => {
    model.flag("BULLY", { harassment: 0.9 });
    await report("p1", "BULLY");
    await decide("p1");
    expect(d1.sqlite.prepare("SELECT category, detail, place FROM strikes").get()).toEqual({
      category: "words",
      detail: "harassment",
      place: "post",
    });
  });
});

describe("self-harm instructions found through a report", () => {
  it("are taken down with no strike and no suspension", async () => {
    model.flag("HOWTO", { "self-harm/instructions": 0.9 });
    await report("p1", "HOWTO", "other");
    expect(await decide("p1")).toMatchObject({
      rule: "R10-instructions",
      content: "remove",
      account: "none",
    });
    expect(strikes()).toBe(0);
    expect(suspendedUntil()).toBeNull();
    expect(d1.count("SELECT COUNT(*) AS n FROM reports WHERE status = 'removed'")).toBe(1);
  });
});
