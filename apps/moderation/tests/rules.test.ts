import { describe, expect, it } from "vitest";
import { decideAppeal, decideReport, type History, type ReportFacts } from "../src/rules";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-25T12:00:00.000Z");

const clean: History = {
  now: NOW,
  strikes30: 0,
  suspensions: 0,
  lastSuspensionEnd: null,
  spamItems30: 0,
  accountAgeDays: 400,
  protected: false,
};
const facts = (over: Partial<ReportFacts>): ReportFacts => ({
  kind: "post",
  reasons: ["harassment"],
  reporters: 1,
  flags: [],
  scores: {},
  badWords: false,
  ...over,
});
const bullying = facts({ flags: ["harassment"], scores: { harassment: 0.9 } });

describe("the AI's decision table (ADR 0067)", () => {
  it("first bullying: removes it and gives a strike", () => {
    expect(decideReport(bullying, clean)).toMatchObject({
      rule: "R3-first",
      content: "remove",
      account: "strike",
      outcome: "removed",
      category: "harassment",
    });
  });

  it("second within 30 days: removes it and warns", () => {
    expect(decideReport(bullying, { ...clean, strikes30: 1 })).toMatchObject({
      rule: "R3-second",
      account: "warning",
      outcome: "warned",
    });
  });

  it("third within 30 days: a 7-day suspension, then 30 days, then a ban", () => {
    expect(decideReport(bullying, { ...clean, strikes30: 2 })).toMatchObject({
      rule: "R4-repeat",
      account: "suspension",
      days: 7,
      outcome: "suspended",
    });
    const longAgo = new Date(NOW - 200 * DAY).toISOString();
    expect(
      decideReport(bullying, { ...clean, strikes30: 2, suspensions: 1, lastSuspensionEnd: longAgo }),
    ).toMatchObject({ account: "suspension", days: 30 });
    expect(
      decideReport(bullying, { ...clean, strikes30: 2, suspensions: 2, lastSuspensionEnd: longAgo }),
    ).toMatchObject({ account: "ban", outcome: "banned" });
  });

  it("continues after a suspension (within 90 days of its end): a ban", () => {
    const ended = new Date(NOW - 20 * DAY).toISOString();
    expect(decideReport(bullying, { ...clean, suspensions: 1, lastSuspensionEnd: ended })).toMatchObject({
      rule: "R5-after-suspension",
      account: "ban",
      outcome: "banned",
    });
  });

  it("threats, hate, sexual content and graphic violence: an immediate suspension", () => {
    for (const [flag, category] of [
      ["harassment/threatening", "threat"],
      ["hate", "hate"],
      ["hate/threatening", "hate"],
      ["sexual", "sexual"],
      ["violence/graphic", "violence"],
    ]) {
      expect(
        decideReport(facts({ reasons: ["other"], flags: [flag!], scores: { [flag!]: 0.9 } }), clean),
        flag,
      ).toMatchObject({ rule: "R2-severe", category, content: "remove", account: "suspension", days: 7 });
    }
    // A second severe one: 30 days; a third: a ban.
    const longAgo = new Date(NOW - 200 * DAY).toISOString();
    const hate = facts({ flags: ["hate"], scores: { hate: 0.9 } });
    expect(decideReport(hate, { ...clean, suspensions: 1, lastSuspensionEnd: longAgo })).toMatchObject({
      days: 30,
    });
    expect(decideReport(hate, { ...clean, suspensions: 2, lastSuspensionEnd: longAgo })).toMatchObject({
      account: "ban",
    });
  });

  it("child sexual content: an immediate ban", () => {
    expect(
      decideReport(
        facts({ reasons: ["spam"], flags: ["sexual/minors"], scores: { "sexual/minors": 0.8 } }),
        clean,
      ),
    ).toMatchObject({ rule: "R1-child", category: "child", account: "ban", outcome: "banned" });
  });

  it("bad words Revo always blocks: removed with a strike, whatever the reason", () => {
    expect(decideReport(facts({ reasons: ["spam"], badWords: true }), clean)).toMatchObject({
      rule: "R3-first",
      category: "words",
      content: "remove",
    });
  });

  it("a weak model score is not enough", () => {
    expect(
      decideReport(facts({ reasons: ["other"], flags: ["hate"], scores: { hate: 0.3 } }), clean),
    ).toMatchObject({ rule: "R8-nothing", content: "keep", account: "none", outcome: "no_action" });
  });

  it("car crash talk (plain violence) only counts when reported as violence", () => {
    const crash = { flags: ["violence"], scores: { violence: 0.9 } };
    expect(decideReport(facts({ reasons: ["other"], ...crash }), clean)).toMatchObject({
      outcome: "no_action",
    });
    expect(decideReport(facts({ reasons: ["violence"], ...crash }), clean)).toMatchObject({
      outcome: "removed",
      category: "violence",
    });
  });

  it("self-harm instructions are taken down, with no strike and no suspension", () => {
    const facts1 = facts({
      reasons: ["other"],
      flags: ["self-harm/instructions"],
      scores: { "self-harm/instructions": 0.9 },
    });
    expect(decideReport(facts1, { ...clean, strikes30: 5 })).toMatchObject({
      rule: "R10-instructions",
      category: "self-harm",
      content: "remove",
      account: "none",
      outcome: "removed",
    });
    // A profile can't be removed: nothing happens to the account either.
    expect(decideReport({ ...facts1, kind: "person" }, clean)).toMatchObject({
      content: "keep",
      account: "none",
      outcome: "no_action",
    });
  });

  it("someone saying they are struggling is never punished", () => {
    expect(
      decideReport(
        facts({ reasons: ["other"], flags: ["self-harm/intent"], scores: { "self-harm/intent": 0.9 } }),
        clean,
      ),
    ).toMatchObject({ rule: "R9-care", content: "keep", account: "none", outcome: "no_action" });
  });

  it("a reported profile is never removed; a serious one gives the account a strike or more", () => {
    expect(decideReport({ ...bullying, kind: "person" }, clean)).toMatchObject({
      content: "keep",
      account: "strike",
      outcome: "strike",
    });
    expect(
      decideReport(facts({ kind: "person", flags: ["hate"], scores: { hate: 0.9 } }), clean),
    ).toMatchObject({ content: "keep", account: "suspension", outcome: "suspended" });
  });

  it("never acts on the number of reports alone for clean content", () => {
    for (const reasons of [["spam"], ["scam"], ["other"], ["harassment"], ["hate"]]) {
      expect(decideReport(facts({ reasons, reporters: 50 }), clean), reasons[0]).toMatchObject({
        content: "keep",
        account: "none",
        outcome: "no_action",
      });
    }
  });

  it("spam or a scam the model can't see: acts on a new account, or a pattern across items", () => {
    const spam = facts({ reasons: ["spam"], reporters: 3 });
    expect(decideReport(spam, { ...clean, accountAgeDays: 2 })).toMatchObject({
      rule: "R6-new-account",
      category: "spam",
      content: "remove",
      account: "strike",
    });
    // Fewer than 3 different people: waits for more.
    expect(
      decideReport(facts({ reasons: ["spam"], reporters: 2 }), { ...clean, accountAgeDays: 2 }),
    ).toMatchObject({
      outcome: "no_action",
    });
    // An old account: needs the pattern (3+ of its things each reported by 2+ people).
    expect(decideReport(spam, clean)).toMatchObject({ outcome: "no_action" });
    expect(
      decideReport(facts({ reasons: ["scam"], kind: "listing", reporters: 2 }), { ...clean, spamItems30: 3 }),
    ).toMatchObject({ rule: "R7-pattern", category: "scam", content: "remove", account: "strike" });
  });

  it("a cautious spam strike never suspends an older account, only warns", () => {
    expect(
      decideReport(facts({ reasons: ["spam"], reporters: 2 }), { ...clean, spamItems30: 4, strikes30: 5 }),
    ).toMatchObject({ rule: "R7-pattern", account: "warning" });
    // A brand-new spam account follows the normal ladder.
    expect(
      decideReport(facts({ reasons: ["spam"], reporters: 3 }), { ...clean, accountAgeDays: 1, strikes30: 2 }),
    ).toMatchObject({ account: "suspension", days: 7 });
  });

  it("never acts on the super admin's content (ADR 0048), but writes it down", () => {
    expect(decideReport(bullying, { ...clean, protected: true })).toMatchObject({
      rule: "R0-protected",
      content: "keep",
      account: "none",
      outcome: "no_action",
    });
  });
});

describe("the AI's answer to an appeal (ADR 0067)", () => {
  it("accepts when the content that caused the suspension now looks fine", () => {
    expect(decideAppeal({ appealAbusive: false, cause: "mistaken" })).toMatchObject({
      accept: true,
      rule: "A2-mistake",
    });
  });
  it("rejects when the content is still a problem, or can't be checked again", () => {
    expect(decideAppeal({ appealAbusive: false, cause: "confirmed" })).toMatchObject({
      accept: false,
      rule: "A3-confirmed",
    });
    expect(decideAppeal({ appealAbusive: false, cause: "unknown" })).toMatchObject({
      accept: false,
      rule: "A4-cannot-check",
    });
  });
  it("rejects an abusive appeal", () => {
    expect(decideAppeal({ appealAbusive: true, cause: "mistaken" })).toMatchObject({
      accept: false,
      rule: "A1-abusive",
    });
  });
});
