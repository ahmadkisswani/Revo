import type { ModerationCategory } from "@revo/contracts";
import { RegExpMatcher, englishDataset, englishRecommendedTransformers } from "obscenity";
import { findListedWord } from "./wordlists";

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
 * someone: after "يا" (calling them) or "انت"/"انتي" (you are), so a road nickname still passes.
 * "حمار الشغل" / "حمار شغل" (the workhorse idiom, said about a car) passes even after "يا".
 */
const ARABIC_INSULTS = new Set([
  "حمار",
  "حماره",
  "حمير",
  "غبي",
  "غبيه",
  "اغبيا",
  "اغبياء",
  "تافه",
  "تافهه",
  "تافهين",
  "زباله",
  "حقير",
  "حقيره",
  "جحش",
  "بهيم",
  "بهيمه",
  "اهبل",
  "هبله",
  "منحط",
  "منحطه",
]);
/**
 * Words that are praise among drivers as often as insults ("يا حيوان على هالصوت", "يا كلب شو
 * بتدرفت"): even aimed at someone, only a hint. The AI decides, with a lower bar.
 */
const ARABIC_SOFT_INSULTS = new Set(["حيوان", "حيوانه", "حيوانات", "كلب", "كلبه", "كلاب", "واطي", "واطيه"]);
const YOU = new Set(["انت", "انتي", "انتا", "انتو"]);
/** "يا حمار الشغل", "انت حمار شغل": the workhorse idiom, about a car. */
const IDIOM_AFTER: Record<string, string[]> = { حمار: ["الشغل", "شغل"] };

/** The same insults typed in Latin letters (Arabizi): "ya 7mar", "inta 7mar". */
const ARABIZI_INSULT =
  /\b(?:ya|inta|inti|enta|enti|ente)\s+(?:7mar|7mir|ghabi|8abi|ghabiyeh|tafeh|zbaleh?)\b/i;
const ARABIZI_SOFT_INSULT = /\b(?:ya|inta|inti|enta|enti|ente)\s+(?:7ayawan|7aywan|kalb|klab|wati)\b/i;

/** "k1ll", "k!ll" with no one named: a spelling made to slip past filters. A threat hint only. */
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
  return (
    normalizeArabic(text)
      .split(/(?:[^\u0600-\u06FF]|[\u060C\u061B\u061F\u066A-\u066D\u06D4])+/) // also Arabic , ; ? . %
      .filter(Boolean)
      // A leading "و" is usually "and", but not in "واطي".
      .map((word) => (ARABIC_SOFT_INSULTS.has(word) ? word : word.replace(/^و(?=..)/, "")))
  );
}

/** The words of the text and of its spaced-out spelling ("ح م ا ر" -> "حمار"). */
function wordsOf(text: string): string[][] {
  const joined = joinSpacedLetters(text);
  return joined === text ? [arabicWords(text)] : [arabicWords(text), arabicWords(joined)];
}

/** An insult from `list` said to someone, not the workhorse idiom. */
function aimedInsult(words: string[], list: Set<string>): boolean {
  return words.some((word, i) => {
    const called = word.startsWith("يا") && list.has(word.slice(2));
    const insult = called ? word.slice(2) : word;
    const previous = words[i - 1];
    const aimed = called || previous === "يا" || (previous !== undefined && YOU.has(previous));
    if (!aimed || !list.has(insult)) return false;
    return !(IDIOM_AFTER[insult] ?? []).includes(words[i + 1] ?? "");
  });
}

/** A threat-like phrase for the AI to weigh (never blocks by itself). */
export function threatHint(text: string): boolean {
  if (ENGLISH_THREAT_HINT.test(text) || DISGUISED_KILL.test(text)) return true;
  const words = arabicWords(text);
  return words.some(
    (word, i) =>
      ARABIC_THREAT_HINT.test(word) || (ARABIC_THREAT_VERB.test(word) && FUTURE.has(words[i - 1] ?? "")),
  );
}

/** A soft insult said to someone ("يا كلب", "ya wati") for the AI to weigh (never blocks by itself). */
export function insultHint(text: string): boolean {
  return (
    ARABIZI_SOFT_INSULT.test(text) || wordsOf(text).some((words) => aimedInsult(words, ARABIC_SOFT_INSULTS))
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
  // The bigger lists in 12 languages (ADR 0070): a strong word blocks; an insult counts only when
  // said to someone (mild swear words never block by themselves: the AI decides).
  const listed = findListedWord(text);
  if (listed?.severity === "strong") return "words";
  if (ARABIZI_INSULT.test(text) || wordsOf(text).some((words) => aimedInsult(words, ARABIC_INSULTS)))
    return "harassment";
  if (listed?.category === "insult" && listed.aimed) return "harassment";
  return null;
}
