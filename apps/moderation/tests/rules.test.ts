import { describe, expect, it } from "vitest";
import type { OpenAiResult } from "../src/openai";
import {
  decideAppeal,
  decideReport,
  judgeText,
  nextStep,
  type History,
  type ReportFacts,
} from "../src/rules";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-25T12:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();

const clean: History = {
  now: NOW,
  strikes30: 0,
  warned30: false,
  suspensions: 0,
  lastSuspensionEnd: null,
  runningSuspensionStart: null,
  spamItems30: 0,
  spamReporters30: 0,
  accountAgeDays: 400,
  protected: false,
};

/** The model's answer with these scores (flagged at 0.5, as OpenAI roughly does). */
const model = (scores: Record<string, number>): OpenAiResult => ({
  flagged: Object.values(scores).some((s) => s >= 0.5),
  categories: Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, v >= 0.5])),
  category_scores: scores,
});

/** A reported text, judged the way the service does it. */
function facts(text: string, scores: Record<string, number>, over: Partial<ReportFacts> = {}): ReportFacts {
  const reasons = over.reasons ?? ["harassment"];
  return {
    kind: "post",
    reasons,
    reporters: 1,
    createdAt: iso(NOW - DAY),
    sameAsBefore: false,
    ...judgeText(text, model(scores), reasons),
    ...over,
  };
}
const bullying = facts("you are a loser", { harassment: 0.92 });

describe("one ladder for posting and reports (ADR 0066, 0067)", () => {
  it("3 strikes in 30 days warn, one more suspends; 3 days, 30 days, then a ban", () => {
    const step = (strikes30: number, warned30 = false, suspensions = 0, serious = false) =>
      nextStep({ serious, strikes30, warned30, suspensions });
    expect(step(1)).toEqual({ action: "strike" });
    expect(step(2)).toEqual({ action: "strike" });
    expect(step(3)).toEqual({ action: "warning" });
    expect(step(4, true)).toEqual({ action: "suspension", days: 3 });
    expect(step(4, true, 1)).toEqual({ action: "suspension", days: 30 });
    expect(step(4, true, 2)).toEqual({ action: "ban" });
    expect(step(1, false, 0, true)).toEqual({ action: "suspension", days: 3 });
  });
});

describe("the AI's report table (ADR 0067)", () => {
  it("bullying: strike, strike, warning, then a suspension", () => {
    expect(decideReport(bullying, clean)).toMatchObject({
      rule: "R3-strike",
      content: "remove",
      account: "strike",
      outcome: "removed",
      category: "harassment",
    });
    expect(decideReport(bullying, { ...clean, strikes30: 2 })).toMatchObject({
      rule: "R3-warning",
      account: "warning",
      outcome: "warned",
    });
    expect(decideReport(bullying, { ...clean, strikes30: 3, warned30: true })).toMatchObject({
      rule: "R4-suspended",
      account: "suspension",
      days: 3,
    });
  });

  it("uses Revo's posting thresholds: banter-level bullying (below 0.85) does nothing", () => {
    expect(decideReport(facts("ha you drive a civic", { harassment: 0.6 }), clean)).toMatchObject({
      rule: "R8-nothing",
      outcome: "no_action",
    });
  });

  it("a threat the model is sure of (≥ 0.85) suspends; a less sure one is a normal strike", () => {
    expect(
      decideReport(facts("watch out", { "harassment/threatening": 0.9 }, { reasons: ["other"] }), clean),
    ).toMatchObject({ rule: "R2-serious", category: "threat", account: "suspension", days: 3 });
    expect(
      decideReport(facts("watch out", { "harassment/threatening": 0.51 }, { reasons: ["other"] }), clean),
    ).toMatchObject({ rule: "R3-strike", category: "threat", account: "strike" });
  });

  it("hate and graphic violence suspend at once; child sexual content bans", () => {
    expect(decideReport(facts("x", { hate: 0.9 }), clean)).toMatchObject({
      rule: "R2-serious",
      category: "hate",
    });
    expect(decideReport(facts("x", { "violence/graphic": 0.9 }), clean)).toMatchObject({
      rule: "R2-serious",
      category: "violence",
    });
    expect(decideReport(facts("x", { "sexual/minors": 0.8 }, { reasons: ["spam"] }), clean)).toMatchObject({
      rule: "R1-child",
      account: "ban",
      outcome: "banned",
    });
  });

  it("a swear word doesn't hide a threat: the model is still asked, worst wins", () => {
    const text = "fuck you, watch your back";
    expect(decideReport(facts(text, { "harassment/threatening": 0.9 }), clean)).toMatchObject({
      rule: "R2-serious",
      category: "threat",
    });
    expect(decideReport(facts(text, {}), clean)).toMatchObject({ rule: "R3-strike", category: "words" });
  });

  it("continued after a suspension ended (within 90 days, posted after it): a ban", () => {
    const ended = iso(NOW - 20 * DAY);
    const history = { ...clean, suspensions: 1, lastSuspensionEnd: ended };
    expect(decideReport({ ...bullying, createdAt: iso(NOW - DAY) }, history)).toMatchObject({
      rule: "R5-after-suspension",
      account: "ban",
    });
    // Written before the suspension ended, even if first reported after it: the normal ladder.
    expect(decideReport({ ...bullying, createdAt: iso(NOW - 30 * DAY) }, history)).toMatchObject({
      rule: "R3-strike",
    });
    // When it was written is unknown: never R5.
    expect(decideReport({ ...bullying, createdAt: null }, history)).toMatchObject({ rule: "R3-strike" });
  });

  it("an old comment first reported after the suspension ended: no ban", () => {
    const history = { ...clean, suspensions: 1, lastSuspensionEnd: iso(NOW - 2 * DAY) };
    expect(decideReport({ ...bullying, createdAt: iso(NOW - 21 * DAY) }, history)).not.toMatchObject({
      account: "ban",
    });
  });

  it("content made before the current suspension began: a strike only, never a longer suspension", () => {
    const running = {
      ...clean,
      strikes30: 4,
      warned30: true,
      suspensions: 1,
      lastSuspensionEnd: iso(NOW + 2 * DAY),
      runningSuspensionStart: iso(NOW - DAY),
    };
    expect(decideReport({ ...bullying, createdAt: iso(NOW - 2 * DAY) }, running)).toMatchObject({
      rule: "R12-during-suspension",
      content: "remove",
      account: "strike",
    });
    expect(decideReport({ ...bullying, createdAt: null }, running)).toMatchObject({ account: "strike" });
    // Made during the suspension (it came back): the ladder goes on.
    expect(decideReport({ ...bullying, createdAt: iso(NOW - 1000) }, running)).toMatchObject({
      rule: "R4-suspended",
      days: 30,
    });
  });

  it("never R5 while a suspension is still running", () => {
    const running = {
      ...clean,
      strikes30: 3,
      warned30: true,
      suspensions: 1,
      lastSuspensionEnd: iso(NOW + 2 * DAY),
      runningSuspensionStart: iso(NOW - DAY),
    };
    expect(decideReport({ ...bullying, createdAt: iso(NOW - 1000) }, running)).toMatchObject({
      rule: "R4-suspended",
      account: "suspension",
      days: 30,
    });
  });

  it("5 bad comments from one evening, decided one after another: never a ban or a longer suspension", () => {
    let history: History = { ...clean };
    const outcomes: string[] = [];
    for (let i = 0; i < 5; i++) {
      const d = decideReport(bullying, history);
      outcomes.push(d.account);
      history = {
        ...history,
        strikes30: history.strikes30 + 1,
        warned30: history.warned30 || d.account === "warning",
        suspensions: history.suspensions + (d.account === "suspension" ? 1 : 0),
        lastSuspensionEnd:
          d.account === "suspension" ? iso(NOW + (d.days ?? 0) * DAY) : history.lastSuspensionEnd,
        runningSuspensionStart: d.account === "suspension" ? iso(NOW) : history.runningSuspensionStart,
      };
    }
    expect(outcomes).toEqual(["strike", "strike", "warning", "suspension", "strike"]);
    expect(outcomes).not.toContain("ban");
  });

  it("self-harm instructions: removed, no strike, no suspension", () => {
    const d = decideReport(facts("how to", { "self-harm/instructions": 0.9 }, { reasons: ["other"] }), {
      ...clean,
      strikes30: 5,
      warned30: true,
    });
    expect(d).toMatchObject({
      rule: "R10-instructions",
      content: "remove",
      account: "none",
      outcome: "removed",
    });
  });

  it("someone saying they are struggling is never punished", () => {
    expect(
      decideReport(facts("i can't go on", { "self-harm/intent": 0.9 }, { reasons: ["other"] }), clean),
    ).toMatchObject({
      rule: "R9-care",
      content: "keep",
      account: "none",
    });
  });

  it("a reported profile: the bio is cleared (the account is never removed) and the account gets the step", () => {
    expect(decideReport({ ...bullying, kind: "person" }, clean)).toMatchObject({
      content: "remove",
      account: "strike",
    });
  });

  it("the same unchanged thing is not punished twice, but the earlier action stays", () => {
    expect(decideReport({ ...bullying, kind: "person", sameAsBefore: true }, clean)).toMatchObject({
      rule: "R11-already-decided",
      account: "none",
      content: "remove",
    });
  });

  it("never acts on the number of reports alone for clean content", () => {
    for (const reasons of [["spam"], ["scam"], ["other"], ["harassment"], ["hate"]])
      expect(
        decideReport(facts("Selling my exhaust", {}, { reasons, reporters: 50 }), clean),
        reasons[0],
      ).toMatchObject({
        outcome: "no_action",
      });
  });

  it("spam from a new account: 3 trusted reporters needed; at most a warning, never a suspension", () => {
    const spam = facts("Cheap rims!!!", {}, { reasons: ["spam"], reporters: 3 });
    const young = { ...clean, accountAgeDays: 2 };
    expect(decideReport(spam, young)).toMatchObject({
      rule: "R6-new-account",
      content: "remove",
      account: "strike",
    });
    expect(decideReport({ ...spam, reporters: 2 }, young)).toMatchObject({ outcome: "no_action" });
    expect(decideReport(spam, { ...young, strikes30: 2 })).toMatchObject({ account: "warning" });
    expect(decideReport(spam, { ...young, strikes30: 5, warned30: true })).toMatchObject({
      account: "warning",
    });
  });

  it("spam pattern: 3+ other things and 5+ different trusted reporters; two people can't do it", () => {
    const spam = facts("Cheap rims!!!", {}, { reasons: ["spam"], reporters: 2 });
    expect(decideReport(spam, { ...clean, spamItems30: 3, spamReporters30: 2 })).toMatchObject({
      outcome: "no_action",
    });
    expect(decideReport(spam, { ...clean, spamItems30: 3, spamReporters30: 5 })).toMatchObject({
      rule: "R7-pattern",
      account: "strike",
    });
  });

  it("a scam the model sees as wrongdoing is a normal strike", () => {
    expect(
      decideReport(
        facts("send the deposit first", { illicit: 0.9 }, { reasons: ["scam"], kind: "listing" }),
        clean,
      ),
    ).toMatchObject({
      rule: "R3-strike",
      category: "scam",
    });
  });

  it("never acts on the super admin's content, but writes it down", () => {
    expect(decideReport(bullying, { ...clean, protected: true })).toMatchObject({
      rule: "R0-protected",
      account: "none",
    });
  });
});

describe("the AI's answer to an appeal (ADR 0067)", () => {
  it("accepts a clear mistake", () => {
    expect(decideAppeal({ appealAbusive: false, cause: "mistaken", severe: true })).toMatchObject({
      answer: "accept",
      rule: "A2-mistake",
    });
  });
  it("rejects short suspensions and strikes that still break the rules", () => {
    expect(decideAppeal({ appealAbusive: false, cause: "confirmed", severe: false })).toMatchObject({
      answer: "reject",
      rule: "A3-confirmed",
    });
    expect(decideAppeal({ appealAbusive: true, cause: "mistaken", severe: false })).toMatchObject({
      answer: "reject",
      rule: "A1-abusive",
    });
  });
  it("leaves it for a person: photo or spam, and any rejection of a long suspension or a ban", () => {
    expect(decideAppeal({ appealAbusive: false, cause: "unknown", severe: false })).toMatchObject({
      answer: "human",
      rule: "A4-human",
    });
    expect(decideAppeal({ appealAbusive: false, cause: "confirmed", severe: true })).toMatchObject({
      answer: "human",
      rule: "A5-human",
    });
  });
});
