import { describe, expect, it } from "vitest";
import { insultHint, wordProblem } from "../src/words";

/** The bigger lists (ADR 0070) inside the posting check (ADR 0066). */
describe("the word lists in the posting check", () => {
  it.each([
    ["du Hurensohn", "words"],
    ["orospu çocuğu", "words"],
    ["иди нахуй", "words"],
    ["मादरचोद", "words"],
    ["kosomak", "words"],
  ])("blocks strong words: %s", (text, verdict) => {
    expect(wordProblem(text)).toBe(verdict);
  });

  it.each(["you are an idiot", "eres un cabrón", "ابن كلب", "يلعن ابوك", "du bist ein Vollidiot"])(
    "treats an insult said to someone as harassment: %s",
    (text) => {
      expect(wordProblem(text)).toBe("harassment");
    },
  );

  it.each([
    "merde, le moteur a lâché", // mild: the AI decides
    "Did you see that dumb question",
    "يا حمار الشغل، 300 الف كيلو وما وقفت",
    "يا حيوان على هالصوت 🔥",
    "يا كلب شو بتدرفت",
    "انت كلب بالدرفت",
    "انت حمار شغل",
  ])("lets through: %s", (text) => {
    expect(wordProblem(text)).toBeNull();
  });

  it("keeps the soft words as hints for the AI", () => {
    expect(insultHint("يا كلب شو بتدرفت")).toBe(true);
    expect(insultHint("يا حيوان على هالصوت 🔥")).toBe(true);
  });
});
