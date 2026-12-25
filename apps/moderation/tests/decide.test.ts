import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerAppeals } from "../src/appeals";
import type { CheckEnv } from "../src/check";
import { applyReport, planReport, reportsToDecide, type OwnerFacts } from "../src/report-checks";
import {
  addAppeal,
  addReport,
  decideAppeal,
  decisionLog,
  humanAppeals,
  standing,
  suspend,
  undoCheck,
  undoDecision,
} from "../src/reports";
import { fakeD1, fakeModel } from "./support/d1";

const OLD: OwnerFacts = { ageDays: 400, protected: false };
const DAY = 86_400_000;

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
  kind: "post" | "listing" | "person" = "post",
  targetCreatedAt: string | null = null,
) {
  await addReport(env, {
    reporterId: reporter,
    kind,
    targetId,
    parentId: null,
    ownerId: "owner",
    snippet: body,
    reason,
    targetCreatedAt,
  });
}

/** One AI run on one thing, the way the API does it: plan, (take down), apply. */
async function decide(targetId: string, owner = OLD, kind = "post", untrusted: string[] = []) {
  const plan = await planReport(env, kind, targetId, owner, untrusted);
  if (!plan) return null;
  await applyReport(env, plan);
  return plan;
}

const strikes = () => d1.count("SELECT COUNT(*) AS n FROM strikes WHERE account_id = 'owner'");
const suspendedUntil = () =>
  (
    d1.sqlite
      .prepare(
        "SELECT MAX(until) AS u FROM actions WHERE account_id = 'owner' AND kind = 'suspension' AND until > ?",
      )
      .get(new Date().toISOString()) as { u: string | null }
  ).u;
const lastDecision = async () => (await decisionLog(env)).decisions[0]!;

describe("the AI decides reports (ADR 0067)", () => {
  it("bullying: strike, strike, warning, then a 3-day suspension (the one ladder)", async () => {
    model.flag("BULLY", { harassment: 0.92 });
    const rules = [];
    for (let i = 1; i <= 4; i++) {
      await report(`p${i}`, `you are a BULLY ${i}`);
      rules.push((await decide(`p${i}`))?.rule);
    }
    expect(rules).toEqual(["R3-strike", "R3-strike", "R3-warning", "R4-suspended"]);
    expect(strikes()).toBe(4);
    expect(Date.parse(suspendedUntil()!) - Date.now()).toBeGreaterThan(2.9 * DAY);
    expect(await lastDecision()).toMatchObject({
      source: "report",
      outcome: "suspended",
      category: "harassment",
      content: "removed",
      scores: { harassment: 0.92 },
      by: "ai",
    });
    // The strike says it came from a report, its real kind and where (MODERATION DATA RULE).
    expect(
      d1.sqlite.prepare("SELECT category, detail, place, excerpt FROM strikes LIMIT 1").get(),
    ).toMatchObject({ category: "words", detail: "harassment", place: "post" });
  });

  it("4 bad comments from one evening, decided in one run: never a ban", async () => {
    model.flag("BULLY", { harassment: 0.92 });
    for (let i = 1; i <= 5; i++) await report(`c${i}`, `BULLY ${i}`);
    const accounts = [];
    for (let i = 1; i <= 5; i++) accounts.push((await decide(`c${i}`))?.account);
    expect(accounts).not.toContain("ban");
    expect(accounts.slice(0, 4)).toEqual(["strike", "strike", "warning", "suspension"]);
  });

  it("continued after a suspension ended: a ban, only for things written after it ended", async () => {
    model.flag("BULLY", { harassment: 0.92 });
    const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
    d1.sqlite
      .prepare(
        "INSERT INTO actions (id, account_id, kind, until, created_at) VALUES ('a0', 'owner', 'suspension', ?, ?)",
      )
      .run(ago(10), ago(13));
    // Written weeks ago, first reported now: no ban.
    await report("old", "BULLY old", "harassment", "r", "post", ago(30));
    expect(await decide("old")).toMatchObject({ rule: "R3-strike" });
    // Unknown time: no ban.
    await report("unknown", "BULLY unknown");
    expect(await decide("unknown")).toMatchObject({ rule: "R3-strike" });
    await report("new", "BULLY new", "harassment", "r", "post", ago(1));
    expect(await decide("new")).toMatchObject({ rule: "R5-after-suspension", account: "ban" });
  });

  it("a sure threat suspends at once; child abuse bans at once", async () => {
    model.flag("THREAT", { "harassment/threatening": 0.92 });
    await report("p1", "I will THREAT you", "other");
    expect(await decide("p1")).toMatchObject({
      rule: "R2-serious",
      category: "threat",
      account: "suspension",
    });
    expect(d1.sqlite.prepare("SELECT category, detail FROM strikes").get()).toEqual({
      category: "violence",
      detail: "threat",
    });
    model.flag("MINOR", { "sexual/minors": 0.9 });
    await report("p2", "MINOR", "spam");
    expect(await decide("p2")).toMatchObject({ rule: "R1-child", account: "ban" });
  });

  it("self-harm instructions: removed, with no strike and no suspension", async () => {
    model.flag("HOWTO", { "self-harm/instructions": 0.9 });
    await report("p1", "HOWTO", "other");
    expect(await decide("p1")).toMatchObject({
      rule: "R10-instructions",
      content: "remove",
      account: "none",
    });
    expect(strikes()).toBe(0);
    expect(d1.count("SELECT COUNT(*) AS n FROM reports WHERE status = 'removed'")).toBe(1);
  });

  it("does nothing to clean content however many people report it", async () => {
    for (let i = 0; i < 6; i++) await report("p1", "Selling cheap parts, DM me", "harassment", `crowd${i}`);
    expect(await decide("p1")).toMatchObject({ rule: "R8-nothing", content: "keep", account: "none" });
    expect(strikes()).toBe(0);
    expect(d1.count("SELECT COUNT(*) AS n FROM reports WHERE status = 'open'")).toBe(0);
  });

  it("spam from a new account: only reporters with older accounts count", async () => {
    for (const r of ["a", "b", "c"]) await report("p1", "Cheap followers here", "spam", r);
    const young = { ageDays: 1, protected: false };
    // "c" is a new account: only 2 trusted reporters, nothing happens.
    expect(await decide("p1", young, "post", ["c"])).toMatchObject({ outcome: "no_action" });
    await report("p1", "Cheap followers here", "spam", "d");
    expect(await decide("p1", young, "post", ["c"])).toMatchObject({
      rule: "R6-new-account",
      content: "remove",
    });
    const strike = d1.sqlite.prepare("SELECT excerpt FROM strikes").get() as { excerpt: string };
    expect(strike.excerpt).toMatch(/^\[reported spam\]/);
  });

  it("two people reporting several things as spam can't take anything down", async () => {
    for (const t of ["s1", "s2", "s3", "s4"])
      for (const r of ["x", "y"]) await report(t, `post ${t}`, "spam", r);
    expect(await decide("s4")).toMatchObject({ outcome: "no_action" });
    expect(strikes()).toBe(0);
  });

  it("lists who reported, so the API can leave out new accounts", async () => {
    await report("p1", "hello", "spam", "u1");
    await report("p9", "other", "scam", "u2");
    const items = await reportsToDecide(env, 5);
    expect(items.find((i) => i.targetId === "p1")!.reporterIds.sort()).toEqual(["u1", "u2"]);
  });

  it("waits, writing nothing, when the model is down or its answer is broken", async () => {
    await report("p1", "hello");
    model.state.down = true;
    expect(await planReport(env, "post", "p1", OLD)).toBeNull();
    model.state.down = false;
    model.state.broken = true;
    expect(await planReport(env, "post", "p1", OLD)).toBeNull();
    expect(d1.count("SELECT COUNT(*) AS n FROM decisions")).toBe(0);
  });

  it("a failed save gives no strike, the next run applies it once, and a repeat writes nothing", async () => {
    model.flag("BULLY", { harassment: 0.92 });
    await report("p1", "BULLY");
    const plan = (await planReport(env, "post", "p1", OLD))!;
    d1.failNextBatch();
    await expect(applyReport(env, plan)).rejects.toThrow(/overloaded/);
    expect(strikes()).toBe(0);
    const again = (await planReport(env, "post", "p1", OLD))!;
    expect(await applyReport(env, again)).toEqual({ applied: true });
    expect(await applyReport(env, again)).toEqual({ applied: false });
    expect(strikes()).toBe(1);
    expect(d1.count("SELECT COUNT(*) AS n FROM decisions")).toBe(1);
  });

  it("the same unchanged profile is not punished again by new reporters", async () => {
    model.flag("BULLY", { harassment: 0.92 });
    await report("owner", "BULLY bio", "harassment", "a", "person");
    expect(await decide("owner", OLD, "person")).toMatchObject({ account: "strike" });
    await report("owner", "BULLY bio", "harassment", "b", "person");
    expect(await decide("owner", OLD, "person")).toMatchObject({
      rule: "R11-already-decided",
      account: "none",
      content: "remove",
    });
    expect(strikes()).toBe(1);
  });

  it("never acts on the super admin's content, but writes it in the log", async () => {
    model.flag("BULLY", { harassment: 0.92 });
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
    model.flag("WORDX", { hate: 0.1 });
    expect(await addAppeal(env, "owner", "This was a car name, not hate at all")).toBe("ok");
    expect(await answerAppeals(env, 10)).toEqual([
      {
        accountId: "owner",
        answer: "accept",
        restore: [{ kind: "listing", targetId: "t1", parentId: null }],
      },
    ]);
    expect(suspendedUntil()).toBeNull();
    expect(strikes()).toBe(0);
    const log = await decisionLog(env);
    expect(log.decisions[0]).toMatchObject({ source: "appeal", outcome: "accepted", rule: "A2-mistake" });
    expect(log.decisions[1]).toMatchObject({ source: "report", undone: true, canUndo: false });
    expect(await answerAppeals(env, 10)).toEqual([]);
  });

  it("rejects a short suspension that still breaks the rules; then a day's wait", async () => {
    await suspendedFor("WORDY");
    await addAppeal(env, "owner", "Please look again at my account");
    expect(await answerAppeals(env, 10)).toMatchObject([{ answer: "reject" }]);
    expect(await lastDecision()).toMatchObject({ outcome: "rejected", rule: "A3-confirmed" });
    expect(suspendedUntil()).not.toBeNull();
    expect(await addAppeal(env, "owner", "Please look again, really")).toBe("wait");
  });

  it("leaves a long suspension or ban for the super admin before any rejection", async () => {
    model.flag("MINOR", { "sexual/minors": 0.9 });
    await report("t1", "MINOR");
    await decide("t1");
    await addAppeal(env, "owner", "Please look again at my account");
    expect(await answerAppeals(env, 10)).toMatchObject([{ answer: "human" }]);
    expect(await lastDecision()).toMatchObject({ outcome: "referred", rule: "A5-human" });
    expect(d1.count("SELECT COUNT(*) AS n FROM appeals WHERE status = 'open'")).toBe(1);
    expect((await decisionLog(env)).waiting.appeals).toBe(1);
    // The AI doesn't pick it again; the super admin sees it and answers.
    expect(await answerAppeals(env, 10)).toEqual([]);
    const [open] = await humanAppeals(env);
    expect(open).toMatchObject({ accountId: "owner", rule: "A5-human" });
    expect(await decideAppeal(env, open!.id, true, "boss")).toMatchObject({ accountId: "owner" });
    expect(suspendedUntil()).toBeNull();
  });

  it("leaves photo and spam decisions for the super admin", async () => {
    for (const r of ["a", "b", "c"]) await report("t1", "Cheap followers", "spam", r);
    await decide("t1", { ageDays: 1, protected: false });
    const [mine] = (await standing(env, "owner")).decisions;
    expect(await addAppeal(env, "owner", "This is my real shop, please look", mine!.id)).toBe("ok");
    expect(await answerAppeals(env, 10)).toMatchObject([{ answer: "human" }]);
    expect(await lastDecision()).toMatchObject({ rule: "A4-human" });
  });

  it("lets someone appeal a strike, not only a suspension", async () => {
    model.flag("BULLY", { harassment: 0.92 });
    await report("t1", "BULLY");
    await decide("t1");
    expect(await addAppeal(env, "owner", "Please look again at my account")).toBe("notSuspended");
    const me = await standing(env, "owner");
    expect(me).toMatchObject({ strikes30: 1, suspendedUntil: null, next: "strike", appealOpen: false });
    expect(me.decisions[0]).toMatchObject({ rule: "R3-strike", outcome: "removed", canAppeal: true });
    model.flag("BULLY", { harassment: 0.2 });
    expect(await addAppeal(env, "owner", "It was a joke between friends", me.decisions[0]!.id)).toBe("ok");
    expect(await answerAppeals(env, 10)).toMatchObject([{ answer: "accept" }]);
    expect(strikes()).toBe(0);
    expect((await standing(env, "owner")).decisions[0]).toMatchObject({ outcome: "accepted" });
  });

  it("rejects an abusive appeal against a short suspension", async () => {
    await suspendedFor("WORDZ");
    model.flag("WORDZ", { hate: 0.1 });
    await addAppeal(env, "owner", "fuck you all, give my account back");
    expect(await answerAppeals(env, 10)).toMatchObject([{ answer: "reject" }]);
    expect(await lastDecision()).toMatchObject({ rule: "A1-abusive" });
  });

  it("waits when the model is down, and stops at the deadline", async () => {
    await suspendedFor("WORDQ");
    await addAppeal(env, "owner", "Please look again at my account");
    expect(await answerAppeals(env, 10, Date.now() - 1)).toEqual([]);
    model.state.down = true;
    expect(await answerAppeals(env, 10)).toEqual([]);
    expect(d1.count("SELECT COUNT(*) AS n FROM appeals WHERE status = 'open'")).toBe(1);
  });

  it("leaves appeals against the super admin's own suspension for them", async () => {
    await suspend(env, "owner", 3, "boss");
    await addAppeal(env, "owner", "Please look again at my account");
    expect(await answerAppeals(env, 10)).toEqual([]);
    expect(await humanAppeals(env)).toHaveLength(1);
  });
});

describe("the super admin's emergency undo (ADR 0067)", () => {
  it("checks first (writing nothing), then reverses once after the content came back", async () => {
    model.flag("HATEW", { hate: 0.9 });
    await report("p1", "HATEW", "hate");
    await decide("p1");
    const decision = await lastDecision();
    expect(decision).toMatchObject({ canUndo: true, undone: false });
    expect(await undoCheck(env, decision.id)).toEqual({
      result: "ok",
      restore: { kind: "post", targetId: "p1", parentId: null },
    });
    expect(strikes()).toBe(1);
    expect(await undoDecision(env, decision.id, "boss", true)).toMatchObject({ result: "done" });
    expect(strikes()).toBe(0);
    expect(suspendedUntil()).toBeNull();
    expect(await undoDecision(env, decision.id, "boss", true)).toMatchObject({ result: "nothing" });
    expect(await undoCheck(env, "nope")).toMatchObject({ result: "missing" });
    const log = (await decisionLog(env)).decisions;
    expect(log[0]).toMatchObject({ source: "undo", outcome: "undone", content: "restored", by: "boss" });
    expect(log[1]).toMatchObject({ undone: true, canUndo: false });
  });
});

describe("the super admin answering one strike's appeal", () => {
  it("doesn't lift an unrelated suspension, and can't answer twice", async () => {
    model.flag("BULLY", { harassment: 0.92 });
    await report("t1", "BULLY");
    await decide("t1");
    const [strike] = (await standing(env, "owner")).decisions;
    await suspend(env, "owner", 7, "boss");
    expect(await addAppeal(env, "owner", "This one was banter, please look", strike!.id)).toBe("ok");
    const [open] = await humanAppeals(env); // against the super admin's own suspension: theirs
    expect(await decideAppeal(env, open!.id, true, "boss")).toMatchObject({ accountId: "owner" });
    expect(strikes()).toBe(0);
    expect(suspendedUntil()).not.toBeNull();
    expect(await decideAppeal(env, open!.id, true, "boss")).toBeNull();
  });
});

describe("my standing", () => {
  it("shows my own text that was acted on (short, no label), never who reported", async () => {
    model.flag("BULLY", { harassment: 0.92 });
    await report("t1", `you are a BULLY ${"x".repeat(200)}`, "harassment", "reporter-77");
    await decide("t1");
    const me = await standing(env, "owner");
    expect(me.decisions[0]!.excerpt!.startsWith("you are a BULLY")).toBe(true);
    expect(me.decisions[0]!.excerpt!.length).toBeLessThanOrEqual(121);
    expect(JSON.stringify(me)).not.toContain("reporter-77");
  });
});

describe("the admin log's summary", () => {
  it("counts today's decisions and removals, shows the judged text, and when the AI last decided", async () => {
    model.flag("BULLY", { harassment: 0.92 });
    await report("t1", "you are a BULLY");
    await decide("t1");
    await report("t2", "Selling my exhaust");
    await decide("t2");
    const log = await decisionLog(env);
    expect(log.today).toEqual({ decided: 2, removed: 1 });
    expect(log.lastAiAt).not.toBeNull();
    expect(log.decisions.map((d) => d.excerpt)).toEqual(["Selling my exhaust", "you are a BULLY"]);
  });
});

describe("the viewer's day", () => {
  it("starts at local midnight in their time zone", async () => {
    const { startOfToday } = await import("../src/time");
    const at = Date.parse("2026-12-26T01:30:00.000Z"); // 04:30 in Amman
    expect(startOfToday(at, "Asia/Amman")).toBe("2026-12-25T21:00:00.000Z");
    expect(startOfToday(at)).toBe("2026-12-26T00:00:00.000Z");
  });
});
