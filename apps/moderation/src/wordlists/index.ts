import { WORD_GROUPS, type Category, type Language, type Severity, type WordGroup } from "./data";

export { WORD_GROUPS };
export type { Category, Language, Severity, WordGroup };

/**
 * The bad-word lists (ADR 0070): whole words and phrases in 12 languages, each with a severity
 * and a category. Pure and synchronous, no dependencies: it runs before the AI and still works
 * when the AI can't answer.
 */
export interface ListedWord {
  /** The list entry that matched, in matching form. */
  word: string;
  lang: Language;
  severity: Severity;
  category: Category;
  /** Said to someone: "يا …", "انت …", "you …", "du …". */
  aimed: boolean;
}

const ARABIC_FOLDS: [RegExp, string][] = [
  [/[\u064B-\u065F\u0670\u0640]/g, ""], // vowel marks and the stretching mark (tatweel)
  [/[أإآٱ]/g, "ا"],
  [/ة/g, "ه"],
  [/ى/g, "ي"],
  [/ی/g, "ي"], // Persian / Urdu yeh
  [/ک/g, "ك"], // Persian / Urdu kaf
  [/[ہھۀ]/g, "ه"], // Urdu and Persian heh
  [/ے/g, "ي"], // Urdu yeh barree
];

/** One spelling for the many ways the same word is typed (the same Arabic folds as explore topics). */
export function normalizeForList(text: string): string {
  let folded = text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\u0307/g, "") // "İ".toLowerCase() leaves a combining dot
    .replace(/ß/g, "ss")
    .replace(/ё/g, "е");
  for (const [from, to] of ARABIC_FOLDS) folded = folded.replace(from, to);
  return folded;
}

interface Entry {
  word: string;
  lang: Language;
  severity: Severity;
  category: Category;
}

/** Every entry, by its words joined with one space. */
const ENTRIES = new Map<string, Entry>();
let longestPhrase = 1;
for (const group of WORD_GROUPS) {
  for (const word of group.words.split("|")) {
    ENTRIES.set(word, { word, lang: group.lang, severity: group.severity, category: group.category });
    longestPhrase = Math.max(longestPhrase, word.split(" ").length);
  }
}

/** Words that, just before a word, mean it is said to someone. */
const YOU = new Set([
  ...["يا", "انت", "انتي", "انتا", "انتو", "انتم", "ya", "enta", "inta", "enti", "inti", "ente"],
  ...[
    "you",
    "u",
    "ur",
    "youre",
    "your",
    "du",
    "tu",
    "toi",
    "eres",
    "sei",
    "você",
    "voce",
    "vc",
    "seu",
    "sua",
  ],
  ...["sen", "seni", "ulan", "ты", "вы", "تو", "شما", "tum", "तू", "तुम"],
]);

/** Arabic letters joined to the front of a word: "and", the "يا" of calling, "the". */
const ARABIC_PREFIXES = ["و", "يا", "ال", "وال", "يال"];
const ARABIC_LETTER = /[\u0600-\u06FF]/;
const LEET: Record<string, string> = {
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "@": "a",
  $: "s",
};

/** Splits into words. Inside a word, letters, digits, and @ or $ (as in "b1tch", "a$$"). */
function words(text: string): string[] {
  return text.split(/[^\p{L}\p{M}\p{N}@$]+/u).filter(Boolean);
}

/**
 * "f.u.c.k", "ش ر م و ط" -> one word: a run of 2+ single letters split by spaces, dots, dashes,
 * stars or underscores is joined. Single letters only, so "M 3 E 4 6" stays model codes.
 */
function joinSpacedLetters(text: string): string {
  return text.replace(/(?<![\p{L}\p{N}])(?:[\p{L}@$][\s.\-_*]+)+[\p{L}@$](?![\p{L}\p{N}])/gu, (run) =>
    run.replace(/[\s.\-_*]+/g, ""),
  );
}

/** "sh*t", "ش.رموط" -> the dots and stars inside a word go away. */
function dropInnerMarks(text: string): string {
  return text.replace(/(?<=[\p{L}\p{N}])[.*_~]+(?=[\p{L}\p{N}])/gu, "");
}

/** The forms one typed word may stand for: itself, letters held down ("fuuuck"), leetspeak. */
function forms(word: string): string[] {
  const out = [word];
  if (/(.)\1\1/u.test(word)) {
    out.push(word.replace(/(.)\1{2,}/gu, "$1$1"), word.replace(/(.)\1{2,}/gu, "$1"));
  }
  if (/[0-9@$]/.test(word) && /[a-z]/.test(word) && word.length >= 4) {
    const decoded = word.replace(/[0-9@$]/g, (ch) => LEET[ch] ?? ch);
    if (/^[a-z]+$/.test(decoded)) out.push(decoded);
  }
  if (ARABIC_LETTER.test(word)) {
    for (const form of [...out]) {
      for (const prefix of ARABIC_PREFIXES) {
        if (!form.startsWith(prefix)) continue;
        const rest = form.slice(prefix.length);
        // Two-letter words ("كس") only lose "و", "يا", "ال": "بكس" (a pickup) must stay itself.
        if (rest.length >= 2) out.push(rest);
      }
    }
  }
  return out;
}

const RANK: Record<Severity, number> = { mild: 0, strong: 1 };

function scan(text: string, best: ListedWord | null): ListedWord | null {
  const list = words(text);
  for (const [i, word] of list.entries()) {
    const first = forms(word);
    const previous = list.slice(Math.max(0, i - 3), i);
    const prefixedYa = word.startsWith("يا") && word.length > 2;
    for (let length = 1; length <= longestPhrase && i + length <= list.length; length++) {
      const rest = list.slice(i + 1, i + length).join(" ");
      for (const form of first) {
        const entry = ENTRIES.get(length === 1 ? form : `${form} ${rest}`);
        if (!entry) continue;
        const aimed =
          prefixedYa || previous.some((before) => YOU.has(before)) || YOU.has(entry.word.split(" ")[0] ?? "");
        // A mild insult alone is car talk ("السيارة حيوان", "dumb question"); said to someone, it counts.
        if (entry.category === "insult" && entry.severity === "mild" && !aimed) continue;
        if (!best || RANK[entry.severity] > RANK[best.severity]) {
          best = { ...entry, aimed };
          if (entry.severity === "strong") return best;
        }
      }
    }
  }
  return best;
}

/** The most serious listed word in the text, or null. Strong words win over mild ones. */
export function findListedWord(text: string): ListedWord | null {
  const normal = normalizeForList(text);
  let best: ListedWord | null = null;
  for (const variant of new Set([normal, dropInnerMarks(normal), joinSpacedLetters(normal)])) {
    best = scan(variant, best);
    if (best?.severity === "strong") return best;
  }
  return best;
}

/** How many entries each language has. */
export function listSizes(): Record<string, number> {
  const sizes: Record<string, number> = {};
  for (const group of WORD_GROUPS)
    sizes[group.lang] = (sizes[group.lang] ?? 0) + group.words.split("|").length;
  return sizes;
}
