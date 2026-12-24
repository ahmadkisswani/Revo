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
 * someone: after "يا" (calling them) or "انت" (you are), so "حمار الشغل" (a workhorse car) or a
 * road nickname still pass.
 */
const ARABIC_INSULTS = new Set([
  "حمار",
  "غبي",
  "حيوان",
  "كلب",
  "تافه",
  "زباله",
  "واطي",
  "حقير",
  "جحش",
  "بهيم",
  "اهبل",
  "منحط",
]);
const YOU = new Set(["انت", "انتي", "انتا", "انتو"]);

/** "I'll kill / slaughter you": a verb with "you" on the end (ك, كم, كي), never "قتلني" (me). */
const ARABIC_THREAT = /^(?:ل|ب|ح)?ا?(?:قتل|ذبح|دبح)(?:ك|كم|كي)$/;

/** Telling someone to kill themselves, or that you will kill them. Not "killer exhaust". */
const ENGLISH_THREAT =
  /\b(?:kill\s*(?:yo)?ur\s*self|kill\s*yourself|kys|go\s+die|(?:i\s*will|i'?ll|ill|i'?m\s+(?:gonna|going\s+to)|im\s+(?:gonna|going\s+to))\s+(?:kill|murder|stab|shoot)\s+(?:you|u|ya))\b/i;

function arabicWords(text: string): string[] {
  return normalizeArabic(text)
    .split(/[^\u0600-\u06FF]+/)
    .filter(Boolean)
    .map((word) => word.replace(/^و(?=..)/, ""));
}

function arabicThreat(words: string[]): boolean {
  return words.some((word) => ARABIC_THREAT.test(word));
}

function arabicInsult(words: string[]): boolean {
  return words.some((word, i) => {
    if (word.startsWith("يا") && ARABIC_INSULTS.has(word.slice(2))) return true;
    const previous = words[i - 1];
    return (previous === "يا" || (previous !== undefined && YOU.has(previous))) && ARABIC_INSULTS.has(word);
  });
}

/**
 * The word list's verdict, most serious first: a threat, bad words, then an insult aimed at a
 * person. Free and instant, and it still works when the AI can't answer.
 */
export function wordProblem(text: string): ModerationCategory | null {
  const joined = joinSpacedLetters(text);
  const words = [...arabicWords(text), ...arabicWords(joined)];
  if (ENGLISH_THREAT.test(text) || ENGLISH_THREAT.test(joined) || arabicThreat(words)) return "threat";
  if (hasBadWords(text)) return "words";
  if (arabicInsult(words)) return "harassment";
  return null;
}
