import { describe, expect, it } from "vitest";
import { verdictOf } from "../src/check";
import { openAiVerdict, textVerdict } from "../src/openai";
import { hasBadWords, normalizeArabic, wordProblem } from "../src/words";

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

describe("behaviour checks before posting (ADR 0066)", () => {
  const scored = (scores: Record<string, number>, flags: string[] = []) => ({
    flagged: flags.length > 0,
    categories: Object.fromEntries(flags.map((f) => [f, true])),
    category_scores: scores,
  });

  it("blocks bullying only when the model is sure", () => {
    expect(textVerdict(scored({ harassment: 0.95 }, ["harassment"]))).toBe("harassment");
    // Flagged, but not sure enough (banter, a rude word about a car): allowed, handled if reported.
    expect(textVerdict(scored({ harassment: 0.6 }, ["harassment"]))).toBeNull();
    // No scores at all (old answer shape): a harassment flag alone never blocks.
    expect(textVerdict({ flagged: true, categories: { harassment: true } })).toBeNull();
  });

  it("treats threats against a person as threats", () => {
    expect(textVerdict(scored({ "harassment/threatening": 0.7, harassment: 0.7 }))).toBe("threat");
    expect(textVerdict({ flagged: true, categories: { "harassment/threatening": true } })).toBe("threat");
    // Violence aimed at someone (high violence + harassment).
    expect(textVerdict(scored({ violence: 0.9, harassment: 0.6 }, ["violence"]))).toBe("threat");
  });

  it("lets plain violence through: crashes and car talk", () => {
    expect(textVerdict(scored({ violence: 0.9, harassment: 0.05 }, ["violence"]))).toBeNull();
    expect(textVerdict(scored({ violence: 0.3 }))).toBeNull();
  });

  it("blocks self-harm instructions, never someone saying they are struggling", () => {
    expect(textVerdict(scored({ "self-harm/instructions": 0.8 }))).toBe("self-harm");
    expect(textVerdict(scored({ "self-harm": 0.9, "self-harm/intent": 0.9 }, ["self-harm"]))).toBeNull();
  });

  it("keeps the old blocks: hate, sexual, child, graphic violence", () => {
    expect(textVerdict(scored({ hate: 0.9 }, ["hate"]))).toBe("hate");
    expect(textVerdict(scored({ hate: 0.75 }))).toBe("hate");
    expect(textVerdict(scored({ sexual: 0.9 }, ["sexual"]))).toBe("sexual");
    expect(textVerdict(scored({ "sexual/minors": 0.9 }, ["sexual", "sexual/minors"]))).toBe("child");
    expect(textVerdict(scored({ "violence/graphic": 0.9 }, ["violence", "violence/graphic"]))).toBe(
      "violence",
    );
    expect(textVerdict(undefined)).toBeNull();
  });

  it("puts the most serious problem first", () => {
    expect(textVerdict(scored({ harassment: 0.99, "harassment/threatening": 0.9 }, ["harassment"]))).toBe(
      "threat",
    );
    expect(textVerdict(scored({ harassment: 0.99, hate: 0.9 }, ["harassment", "hate"]))).toBe("hate");
  });
});

describe("the word list: bullying and threats (ADR 0066)", () => {
  it.each([
    "this car is a beast",
    "killer exhaust on the M3",
    "I'd kill for this colour",
    "murdered out wheels",
    "smoked him at the lights",
    "this launch is brutal, absolute weapon",
    "the turbo kills the low end",
    "my wallet is dead after this mod",
    "dead pedal fixed",
    "حمار الشغل هاي السيارة", // "workhorse": not aimed at a person
    "قتلني سعر البنزين", // "the petrol price is killing me": a figure of speech
    "السيارة وحش",
    "كلب الطريق", // a nickname for a road car, not "يا كلب"
  ])("lets car talk through: %s", (text) => {
    expect(wordProblem(text)).toBeNull();
  });

  it.each([
    ["يا حمار", "harassment"],
    ["انت يا غبي", "harassment"],
    ["يا حيوان شو هاد", "harassment"],
    ["يا كلب", "harassment"],
    ["يا تافه", "harassment"],
    ["يا زبالة", "harassment"],
    ["kill yourself", "threat"],
    ["kys loser", "threat"],
    ["بقتلك", "threat"],
    ["رح اقتلك", "threat"],
    ["والله لاذبحك", "threat"],
    ["fuck this traffic", "words"],
    ["يا شرموط", "words"],
  ])("catches %s as %s", (text, category) => {
    expect(wordProblem(text)).toBe(category);
  });
});
