import type { ModerationCategory } from "@revo/contracts";
import { RegExpMatcher, englishDataset, englishRecommendedTransformers } from "obscenity";

/**
 * Bad words, free and instant: checked before the AI and still working when the AI's free
 * daily share is used up. English comes from the `obscenity` list (it also catches spellings
 * like "a55hole"); Arabic is Revo's own short list of the common insults.
 */

// Removed because they are also names or harmless words on a car app ("Dick", "pussycat").
const ALLOWED_ENGLISH = new Set(["dick", "pussy"]);

const english = new RegExpMatcher({
  ...englishDataset
    .removePhrasesIf((phrase) => ALLOWED_ENGLISH.has(phrase.metadata?.originalWord ?? ""))
    .build(),
  ...englishRecommendedTransformers,
});

/** Whole words only, after normalizing (see `normalizeArabic`). */
const ARABIC = new Set([
  "كس",
  "كسمك",
  "كسختك",
  "شرموط",
  "شرموطه",
  "شراميط",
  "عرص",
  "معرص",
  "منيوك",
  "منيوكه",
  "منيك",
  "متناك",
  "نيك",
  "نيكك",
  "انيك",
  "زب",
  "زبي",
  "طيز",
  "قحبه",
  "قحاب",
  "خول",
]);

/** One spelling for the many ways the same Arabic word is typed. */
export function normalizeArabic(text: string): string {
  return text
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "") // vowel marks and the stretching mark
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/(.)\1{2,}/g, "$1"); // "كسسسس" -> "كس"
}

function arabicMatch(text: string): boolean {
  for (const raw of normalizeArabic(text).split(/[^\u0600-\u06FF]+/)) {
    if (!raw) continue;
    // Common prefixes: "و" (and), "يا" written together, "ال" (the).
    const candidates = [raw, raw.replace(/^و/, ""), raw.replace(/^يا/, ""), raw.replace(/^(و?ال)/, "")];
    if (candidates.some((word) => ARABIC.has(word))) return true;
  }
  return false;
}

/** "f.u.c.k" and "f u c k" -> "fuck": letters split by dots, spaces or dashes are joined. */
export function joinSpacedLetters(text: string): string {
  return text.replace(
    /(?<![\p{L}\p{N}])(?:[\p{L}\p{N}@$][\s.\-_*]+){2,}[\p{L}\p{N}@$](?![\p{L}\p{N}])/gu,
    (run) => run.replace(/[\s.\-_*]+/g, ""),
  );
}

export function hasBadWords(text: string): boolean {
  const joined = joinSpacedLetters(text);
  return english.hasMatch(text) || english.hasMatch(joined) || arabicMatch(text) || arabicMatch(joined);
}

/**
 * Insults aimed at a person (ADR 0066), after `normalizeArabic`. Only counted when said to
 * someone: after "يا" (calling them) or "انت" (you are), so a road nickname ("كلب الطريق") still
 * passes. "حمار الشغل" (the workhorse idiom, said about a car) passes even after "يا".
 */
const ARABIC_INSULTS = new Set([
  "حمار",
  "حمير",
  "غبي",
  "اغبيا",
  "اغبياء",
  "حيوان",
  "حيوانات",
  "كلب",
  "كلاب",
  "تافه",
  "تافهين",
  "زباله",
  "واطي",
  "حقير",
  "جحش",
  "بهيم",
  "اهبل",
  "منحط",
]);
const YOU = new Set(["انت", "انتي", "انتا", "انتو"]);
/** "يا حمار الشغل": the workhorse idiom, about a car. */
const IDIOM_AFTER: Record<string, string> = { حمار: "الشغل" };

/** The same insults typed in Latin letters (Arabizi): "ya 7mar", "inta 7mar". */
const ARABIZI_INSULT =
  /\b(?:ya|inta|inti|enta|enti|ente)\s+(?:7mar|7mir|7ayawan|7aywan|kalb|klab|ghabi|8abi|tafeh|zbaleh?|wati)\b/i;

/** "k1ll", "k!ll": a spelling made to slip past filters. A normal strike. */
const DISGUISED_KILL = /(?<![\p{L}\p{N}])k[1!|]ll(?![\p{L}\p{N}])/iu;

/**
 * Clear threats the word list blocks by itself: telling someone to kill themselves. Not "killer
 * exhaust", not "I'll shoot you a message". A normal strike; serious only if the AI agrees.
 */
const ENGLISH_THREAT = /\b(?:k[i1!|]ll\s*(?:yo)?u?r\s*self|kys)\b/i;

/**
 * Threat-like phrases that are also everyday jokes ("if you scratch my car I'll kill you haha",
 * "والله بقتلك اذا ما جيت 😂"): only a hint. The AI decides, and needs less to block (ADR 0066).
 * Arabic: a kill/slaughter verb with "you" on the end AND a future or oath prefix (بـ، حـ، هـ،
 * سـ، لـ), or after رح/راح/سوف/بدي. Never the past ("قتلك سعر البنزين", "ذبحك الحر").
 */
const ARABIC_THREAT_HINT = /^(?:ب|ح|ه|س|ل)ا?(?:قتل|ذبح|دبح)(?:ك|كم|كي)$/;
const ARABIC_THREAT_VERB = /^ا(?:قتل|ذبح|دبح)(?:ك|كم|كي)$/;
const FUTURE = new Set(["رح", "راح", "سوف", "بدي", "رايح"]);
const ENGLISH_THREAT_HINT =
  /\b(?:i\s*will|i'?ll|ill|i'?m\s+(?:gonna|going\s+to)|im\s+(?:gonna|going\s+to)|gonna)\s+(?:kill|murder)\s+(?:you|u|ya)\b/i;

function arabicWords(text: string): string[] {
  return normalizeArabic(text)
    .split(/(?:[^\u0600-\u06FF]|[\u060C\u061B\u061F\u066A-\u066D\u06D4])+/) // also Arabic , ; ? . %
    .filter(Boolean)
    .map((word) => word.replace(/^و(?=..)/, ""));
}

function arabicInsult(words: string[]): boolean {
  return words.some((word, i) => {
    const insult = word.startsWith("يا") && ARABIC_INSULTS.has(word.slice(2)) ? word.slice(2) : word;
    const previous = words[i - 1];
    const aimed = insult !== word || previous === "يا" || (previous !== undefined && YOU.has(previous));
    if (!aimed || !ARABIC_INSULTS.has(insult)) return false;
    return IDIOM_AFTER[insult] === undefined || words[i + 1] !== IDIOM_AFTER[insult];
  });
}

/** A threat-like phrase for the AI to weigh (never blocks by itself). */
export function threatHint(text: string): boolean {
  if (ENGLISH_THREAT_HINT.test(text)) return true;
  const words = arabicWords(text);
  return words.some(
    (word, i) =>
      ARABIC_THREAT_HINT.test(word) || (ARABIC_THREAT_VERB.test(word) && FUTURE.has(words[i - 1] ?? "")),
  );
}

/**
 * The word list's verdict, most serious first: a clear threat, bad words, then an insult aimed at
 * a person. Free and instant, and it still works when the AI can't answer.
 */
export function wordProblem(text: string): ModerationCategory | null {
  const joined = joinSpacedLetters(text);
  if (ENGLISH_THREAT.test(text) || ENGLISH_THREAT.test(joined)) return "threat";
  if (hasBadWords(text)) return "words";
  const words = arabicWords(text);
  if (arabicInsult(words) || ARABIZI_INSULT.test(text) || DISGUISED_KILL.test(text)) return "harassment";
  return null;
}
