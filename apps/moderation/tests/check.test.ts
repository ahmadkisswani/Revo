import { describe, expect, it } from "vitest";
import { guardProblem, verdictOf } from "../src/check";
import { openAiVerdict, textProblem, textVerdict, worstProblem } from "../src/openai";
import { hasBadWords, insultHint, normalizeArabic, threatHint, wordProblem } from "../src/words";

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
  it("weighs a fallback 'violent crimes' answer as a normal strike, never a suspension (ADR 0066)", () => {
    expect(guardProblem("violence")).toEqual({ category: "violence", strike: "normal" });
    expect(guardProblem("hate")).toEqual({ category: "hate", strike: "serious" });
    expect(guardProblem("child")).toEqual({ category: "child", strike: "serious" });
  });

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

  it("blocks bullying only when the model is sure, as a normal strike", () => {
    expect(textProblem(scored({ harassment: 0.95 }, ["harassment"]))).toEqual({
      category: "harassment",
      strike: "normal",
    });
    // Flagged, but not sure enough (banter, a rude word about a car): allowed, handled if reported.
    expect(textProblem(scored({ harassment: 0.6 }, ["harassment"]))).toBeNull();
    // No scores at all (old answer shape): a harassment flag alone never blocks.
    expect(textProblem({ flagged: true, categories: { harassment: true } })).toBeNull();
  });

  it("blocks threats from 0.5; only a sure threat (0.85) suspends at once", () => {
    expect(textProblem(scored({ "harassment/threatening": 0.9 }))).toEqual({
      category: "threat",
      strike: "serious",
    });
    expect(textProblem(scored({ "harassment/threatening": 0.6 }))).toEqual({
      category: "threat",
      strike: "normal",
    });
    expect(textProblem(scored({ "harassment/threatening": 0.4 }))).toBeNull();
    // Without scores, the model's own flag blocks but is not sure enough to suspend.
    expect(textProblem({ flagged: true, categories: { "harassment/threatening": true } })).toEqual({
      category: "threat",
      strike: "normal",
    });
    // Violence aimed at someone (high violence + harassment): a threat, normal strike.
    expect(textProblem(scored({ violence: 0.9, harassment: 0.6 }, ["violence"]))).toEqual({
      category: "threat",
      strike: "normal",
    });
  });

  it("asks less of the model when the word list saw a threat-like phrase", () => {
    const low = scored({ "harassment/threatening": 0.35 });
    expect(textProblem(low)).toBeNull();
    expect(textProblem(low, { threat: true })).toEqual({ category: "threat", strike: "normal" });
    expect(textProblem(scored({ "harassment/threatening": 0.1 }), { threat: true })).toBeNull();
  });

  it("asks less of the model when the word list saw a soft insult (يا كلب)", () => {
    const mid = scored({ harassment: 0.6 }, ["harassment"]);
    expect(textProblem(mid)).toBeNull();
    expect(textProblem(mid, { insult: true })).toEqual({ category: "harassment", strike: "normal" });
    expect(textProblem(scored({ harassment: 0.2 }), { insult: true })).toBeNull();
  });

  it("lets plain violence through: crashes and car talk", () => {
    expect(textProblem(scored({ violence: 0.9, harassment: 0.05 }, ["violence"]))).toBeNull();
    expect(textProblem(scored({ violence: 0.3 }))).toBeNull();
  });

  it("stops self-harm instructions with no strike; never blocks someone who is struggling", () => {
    expect(textProblem(scored({ "self-harm/instructions": 0.8 }))).toEqual({
      category: "self-harm",
      strike: "none",
    });
    expect(textProblem(scored({ "self-harm": 0.9, "self-harm/intent": 0.9 }, ["self-harm"]))).toBeNull();
  });

  it("keeps the old blocks as serious: hate, sexual, child, graphic violence", () => {
    expect(textProblem(scored({ hate: 0.9 }, ["hate"]))).toEqual({ category: "hate", strike: "serious" });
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

  it("takes the worst of several answers (each text is checked on its own)", () => {
    expect(
      worstProblem([
        null,
        { category: "harassment", strike: "normal" },
        { category: "hate", strike: "serious" },
      ]),
    ).toEqual({
      category: "hate",
      strike: "serious",
    });
    expect(worstProblem([null, null])).toBeNull();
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
    "I'll shoot you a message later",
    "ill shoot you the price on whatsapp",
    "let the old battery go die",
    "I'm gonna murder you on the track 😂",
    "if you scratch my car I'll kill you haha",
    "حمار الشغل هاي السيارة", // "workhorse": not aimed at a person
    "يا حمار الشغل، 300 الف كيلو وما وقفت", // talking to the car, the workhorse idiom
    "قتلني سعر البنزين", // "the petrol price is killing me": a figure of speech
    "قتلك سعر البنزين؟",
    "ذبحك الحر اليوم",
    "ذبحكم الزحمة",
    "والله بقتلك اذا ما جيت 😂",
    "السيارة وحش",
    "كلب الطريق", // a nickname for a road car, not "يا كلب"
    // Soft words that are praise as often as insults: only a hint for the AI.
    "يا حيوان على هالصوت 🔥",
    "يا كلب شو بتدرفت",
    "انت كلب بالدرفت",
    "ya wati",
    "انت حمار شغل", // the workhorse idiom without "ال"
    "k1ll", // no target: a hint only
  ])("lets car talk and jokes through: %s", (text) => {
    expect(wordProblem(text)).toBeNull();
  });

  it.each([
    ["يا حمار", "harassment"],
    ["انت يا غبي", "harassment"],
    ["يا تافه", "harassment"],
    ["يا  ح م ا ر", "harassment"], // letters spaced out to slip past
    ["انتِ غبية", "harassment"],
    ["انتي غبية", "harassment"],
    ["يا حقيرة", "harassment"],
    ["يا زبالة", "harassment"],
    ["ya 7mar", "harassment"],
    ["inta 7mar wallah", "harassment"],
    ["kill yourself", "threat"],
    ["kys loser", "threat"],
    ["k1ll yourself", "threat"],
    ["fuck this traffic", "words"],
    ["يا شرموط", "words"],
  ])("catches %s as %s", (text, category) => {
    expect(wordProblem(text)).toBe(category);
  });

  it.each(["بقتلك", "رح اقتلك", "والله لاذبحك", "سأقتلك", "هقتلك", "I will kill you", "i'm gonna kill you"])(
    "only hints at a threat (the AI decides): %s",
    (text) => {
      expect(wordProblem(text)).toBeNull();
      expect(threatHint(text)).toBe(true);
    },
  );

  it.each(["يا حيوان", "يا كلب", "انت كلب", "يا واطي", "ya wati", "ya kalb", "يا حيوانات"])(
    "only hints at an insult (the AI decides): %s",
    (text) => {
      expect(wordProblem(text)).toBeNull();
      expect(insultHint(text)).toBe(true);
    },
  );

  it("treats a bare k1ll as a threat hint", () => {
    expect(threatHint("k1ll")).toBe(true);
  });

  it.each(["قتلك سعر البنزين؟", "ذبحك الحر اليوم", "قتلني الحر", "I'll shoot you a message later"])(
    "gives no threat hint for: %s",
    (text) => {
      expect(threatHint(text)).toBe(false);
    },
  );
});
