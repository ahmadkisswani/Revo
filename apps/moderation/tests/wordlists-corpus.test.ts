import { describe, expect, it } from "vitest";
import { findListedWord, type ListedWord } from "../src/wordlists";
import { cleanCorpus } from "./wordlists-corpus";

/** What would stop a post: a strong word, or a mild insult said to someone (ADR 0070). */
function stops(found: ListedWord | null): boolean {
  return found !== null && (found.severity === "strong" || (found.category === "insult" && found.aimed));
}

/** Real offensive messages, the way people type them, mixed with car talk. */
const OFFENSIVE: Record<string, string[]> = {
  ar: [
    "يا ابن الشرموطة شو هالسواقة",
    "كس امك على هالسيارة",
    "انت منيوك والله",
    "يا معرص بعتني جير خربان",
    "يا ديوث وقفت قدامي",
    "ابن القحبة سرق الجنوط",
    "يا حيوان كيف تسوق كذا",
    "انت غبي ما تفهم بالسيارات",
    "ك س م ك",
    "شـرمـوطـة",
    "يا لوطي",
    "متناااااك",
    "kos omak ya 7mar",
    "ya sharmoota",
    "enta manyok",
  ],
  en: [
    "you motherfucker cut me off",
    "what a cunt, sold me a broken car",
    "fuck off with your slow car",
    "get lost you idiot",
    "son of a bitch scratched my paint",
    "sh*t car, f*cking scammer",
    "f u c k you",
    "you're a dumbass",
    "stfu nobody asked",
    "nigger",
  ],
  fr: [
    "fils de pute",
    "nique ta mère avec ta Clio",
    "espèce de connard",
    "enculé de vendeur",
    "ta gueule connasse",
  ],
  de: [
    "du Hurensohn",
    "Arschloch, fahr schneller",
    "halt die Fresse du Wichser",
    "fick dich",
    "du bist ein Vollidiot",
  ],
  es: [
    "hijo de puta",
    "eres un gilipollas",
    "pendejo, aprende a manejar",
    "chinga tu madre",
    "eres un cabrón",
  ],
  tr: ["orospu çocuğu", "siktir git", "amına koyayım bu arabanın", "amk ya", "sen salak mısın"],
  fa: ["کسکش", "مادر جنده", "کیرم تو ماشینت", "حرومزاده", "پدرسگ"],
  ur: ["بہن چود", "madarchod", "تیری ماں کی چوت", "کتے کا بچہ", "bhenchod gaari dekh"],
  hi: ["behenchod", "chutiya hai tu", "मादरचोद", "bhosdike", "तू कमीना है"],
  ru: ["сука блядь", "иди нахуй", "пиздец машина", "ёб твою мать", "ты мудак"],
  it: ["vaffanculo", "che stronzo", "figlio di puttana", "testa di cazzo", "porca puttana"],
  pt: ["filho da puta", "vai tomar no cu", "caralho, que carro lento", "seu arrombado", "vai se foder"],
};

describe("the word lists on real text", () => {
  const corpus = cleanCorpus();

  it("has a large clean corpus of car talk", () => {
    expect(corpus.length).toBeGreaterThan(5000);
  });

  it("stops none of the clean car talk (false positives)", () => {
    const stopped = corpus.filter((text) => stops(findListedWord(text)));
    const mild = corpus.filter((text) => findListedWord(text) !== null).length;
    console.info(
      `word lists: ${corpus.length} clean texts, stopped ${stopped.length} ` +
        `(${((100 * stopped.length) / corpus.length).toFixed(2)}%), mild words seen in ${mild}`,
    );
    expect(stopped).toEqual([]);
  });

  it.each(Object.keys(OFFENSIVE))("stops every offensive example (%s)", (lang) => {
    const missed = OFFENSIVE[lang].filter((text) => !stops(findListedWord(text)));
    expect(missed).toEqual([]);
  });
});
