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

/** Zero-width characters, the soft hyphen and direction marks: hidden inside words to get past filters. */
const INVISIBLE = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g;

/** One spelling for the many ways the same word is typed (the same Arabic folds as explore topics). */
export function normalizeForList(text: string): string {
  let folded = text
    .replace(INVISIBLE, "")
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
  aimedOnly: boolean;
}

/** Every entry, by its words joined with one space. */
const ENTRIES = new Map<string, Entry>();
let longestPhrase = 1;
for (const group of WORD_GROUPS) {
  for (const word of group.words.split("|")) {
    ENTRIES.set(word, {
      word,
      lang: group.lang,
      severity: group.severity,
      category: group.category,
      aimedOnly: group.aimedOnly === true,
    });
    longestPhrase = Math.max(longestPhrase, word.split(" ").length);
  }
}

/**
 * Words that, right before a word, mean it is said to someone. Not words that are also common
 * in another language: "du" (French "of the"), "ya" (Spanish "already"), "u", "sei", "seu", "sua",
 * "تو" (Arabic "just now").
 */
const YOU = new Set([
  ...["يا", "انت", "انتي", "انتا", "انتو", "انتم", "enta", "inta", "enti", "inti", "ente"],
  ...["you", "youre", "bist", "tu", "toi", "espèce", "eres", "você", "voce", "vc", "sen", "seni", "ulan"],
  ...["ты", "вы", "شما", "tum", "तू", "तुम"],
]);

/** One word that may stand between "you" and the insult: "you absolute idiot", "du bist ein …". */
const LINKING = new Set([
  ...["a", "an", "such", "absolute", "total", "complete", "fucking", "big", "little", "de", "ein", "eine"],
  ...["un", "una", "une", "um", "uma", "bir", "واحد", "يا"],
]);

/** Persian and Urdu letters: in those languages کس means "person" ("هیچ کس", "یہ کس کی"). */
const PERSIAN_URDU = /[پچژگکیہھےۀٹڈڑں]/;
const PERSIAN_PERSON = new Set(["كس"]);

/** Cyrillic letters that look like Latin ones, and back: "fuсk" with a Cyrillic с. */
const CYRILLIC_TO_LATIN: Record<string, string> = {
  а: "a",
  в: "b",
  е: "e",
  к: "k",
  м: "m",
  н: "h",
  о: "o",
  р: "p",
  с: "c",
  т: "t",
  у: "y",
  х: "x",
  і: "i",
  ј: "j",
  ѕ: "s",
};
const LATIN_TO_CYRILLIC = Object.fromEntries(Object.entries(CYRILLIC_TO_LATIN).map(([c, l]) => [l, c]));
const LATIN = /[a-z]/;
const CYRILLIC = /[\u0400-\u04FF]/;
const ALPHABET = "abcdefghijklmnopqrstuvwxyz";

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

/**
 * Splits into words. Inside a word: letters, digits, @ or $ ("b1tch", "a$$") and * ("sh*t");
 * stars at the ends are dropped. "you're" is one word.
 */
function words(text: string): string[] {
  return text
    .replace(/\b(you|u)['’]re\b/g, "youre")
    .split(/[^\p{L}\p{M}\p{N}@$*]+/u)
    .map((word) => word.replace(/^\*+|\*+$/g, ""))
    .filter(Boolean);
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

/** "ش.رموط", "fu_ck" -> the dots and underscores inside a word go away (a star is a letter, see `forms`). */
function dropInnerMarks(text: string): string {
  return text.replace(/(?<=[\p{L}\p{N}])[._~]+(?=[\p{L}\p{N}])/gu, "");
}

/** "sh*t" -> "shat", "shbt" … "shit": each star (at most two) stands for one hidden letter. */
function fillStars(word: string): string[] {
  const stars = word.split("*").length - 1;
  if (stars === 0 || stars > 2 || !/^[a-z*]+$/.test(word) || word.length < 3) return [];
  let out = [word];
  for (let n = 0; n < stars; n++) {
    out = out.flatMap((form) => [...ALPHABET].map((letter) => form.replace("*", letter)));
  }
  return out;
}

/** A word mixing Latin and Cyrillic letters, written all in one of them. */
function unmixScripts(word: string): string[] {
  if (!LATIN.test(word) || !CYRILLIC.test(word)) return [];
  return [
    word.replace(/./g, (ch) => CYRILLIC_TO_LATIN[ch] ?? ch),
    word.replace(/./g, (ch) => LATIN_TO_CYRILLIC[ch] ?? ch),
  ];
}

/** The forms one typed word may stand for: itself, letters held down ("fuuuck"), leetspeak. */
function forms(word: string): string[] {
  const out = [word, ...unmixScripts(word)];
  if (/(.)\1\1/u.test(word)) {
    out.push(word.replace(/(.)\1{2,}/gu, "$1$1"), word.replace(/(.)\1{2,}/gu, "$1"));
  }
  if (/[0-9@$]/.test(word) && /[a-z]/.test(word) && word.length >= 4) {
    const decoded = word.replace(/[0-9@$]/g, (ch) => LEET[ch] ?? ch);
    if (/^[a-z]+$/.test(decoded)) out.push(decoded);
  }
  out.push(...fillStars(word));
  if (ARABIC_LETTER.test(word)) {
    for (const form of [...out]) {
      for (const prefix of ARABIC_PREFIXES) {
        if (!form.startsWith(prefix)) continue;
        const rest = form.slice(prefix.length);
        // Two-letter words ("كس") only lose "يا" and "ال": "بكس" (a pickup) and "وكس" (a loss) stay.
        if (rest.length >= 3 || (rest.length === 2 && (prefix === "يا" || prefix === "ال"))) out.push(rest);
      }
    }
  }
  return out;
}

const RANK: Record<Severity, number> = { mild: 0, strong: 1 };

/** "you idiot", "you absolute idiot": "you" right before, or with one linking word between. */
function saidToSomeone(list: string[], i: number): boolean {
  const before = list[i - 1];
  if (before === undefined) return false;
  if (YOU.has(before)) return true;
  const twoBefore = list[i - 2];
  return LINKING.has(before) && twoBefore !== undefined && YOU.has(twoBefore);
}

function scan(text: string, persianOrUrdu: boolean, best: ListedWord | null): ListedWord | null {
  const list = words(text);
  for (const [i, word] of list.entries()) {
    const first = forms(word);
    const toSomeone = saidToSomeone(list, i) || (word.startsWith("يا") && word.length > 2);
    for (let length = 1; length <= longestPhrase && i + length <= list.length; length++) {
      const rest = list.slice(i + 1, i + length).join(" ");
      for (const form of first) {
        const entry = ENTRIES.get(length === 1 ? form : `${form} ${rest}`);
        if (!entry) continue;
        if (persianOrUrdu && PERSIAN_PERSON.has(entry.word)) continue;
        const aimed = toSomeone || YOU.has(entry.word.split(" ")[0] ?? "");
        // A mild insult alone is car talk ("السيارة حيوان", "dumb question"); said to someone, it counts.
        if (entry.aimedOnly && !aimed) continue;
        if (!best || RANK[entry.severity] > RANK[best.severity]) {
          const { aimedOnly: _aimedOnly, ...found } = entry;
          best = { ...found, aimed };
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
  const persianOrUrdu = PERSIAN_URDU.test(text);
  let best: ListedWord | null = null;
  for (const variant of new Set([normal, dropInnerMarks(normal), joinSpacedLetters(normal)])) {
    best = scan(variant, persianOrUrdu, best);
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
