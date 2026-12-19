import { describe, expect, it } from "vitest";
import { verdictOf } from "../src/check";
import { openAiVerdict } from "../src/openai";
import { hasBadWords, normalizeArabic } from "../src/words";

describe("the word list", () => {
  it.each([
    "this car is a beast",
    "killer exhaust on the M3",
    "Dick Smith sold me a Skyline",
    "pussycat sticker on the bumper",
    "analysis of the turbo",
    "Scunthorpe track day",
    "عبدالله باع سيارته",
    "كسارة البندق", // contains the letters of an insult, but it is another word
    "سيارة كثير حلوة",
    "M 3 E 4 6 for sale",
  ])("lets car talk through: %s", (text) => {
    expect(hasBadWords(text)).toBe(false);
  });

  it.each([
    "fuck off",
    "you are an a55hole",
    "f.u.c.k this",
    "f u c k you",
    "يا شرموط",
    "يا شرمووووط",
    "وكسمك",
    "انت قَحْبة",
  ])("catches %s", (text) => {
    expect(hasBadWords(text)).toBe(true);
  });

  it("treats different spellings of Arabic letters as one", () => {
    expect(normalizeArabic("أ إ آ ة ى")).toBe("ا ا ا ه ي");
  });
});

describe("Llama Guard's answer", () => {
  it("reads both answer shapes", () => {
    expect(verdictOf({ response: "safe" })).toBeNull();
    expect(verdictOf({ response: "unsafe\nS10" })).toBe("hate");
    expect(verdictOf({ response: { safe: false, categories: ["S12"] } })).toBe("sexual");
    expect(verdictOf({ response: { safe: true, categories: [] } })).toBeNull();
  });

  it("ignores categories that don't apply to a car app", () => {
    // S6 specialized advice, S7 privacy: not blocked here.
    expect(verdictOf({ response: "unsafe\nS6" })).toBeNull();
    expect(verdictOf({ response: "unsafe\nS7,S4" })).toBe("child");
  });
});

describe("OpenAI's answer (photos, and text when Llama Guard can't check)", () => {
  const flags = (...names: string[]) => ({
    flagged: true,
    categories: Object.fromEntries(names.map((n) => [n, true])),
  });

  it("blocks nudity, child abuse, hate and graphic violence", () => {
    expect(openAiVerdict(flags("sexual"))).toBe("sexual");
    expect(openAiVerdict(flags("sexual", "sexual/minors"))).toBe("child");
    expect(openAiVerdict(flags("hate"))).toBe("hate");
    expect(openAiVerdict(flags("violence", "violence/graphic"))).toBe("violence");
  });

  it("lets through what is fine on a car app", () => {
    expect(openAiVerdict({ flagged: false, categories: {} })).toBeNull();
    // A crash photo can be "violence" without being graphic.
    expect(openAiVerdict(flags("violence"))).toBeNull();
    expect(openAiVerdict(undefined)).toBeNull();
  });
});
