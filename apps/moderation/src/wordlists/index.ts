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
  selfAimed: boolean;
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
      selfAimed: group.selfAimed === true,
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

/** A short verb that may follow "you": "you are an idiot", "tu es un …", "você é um …". */
const VERBS = new Set(["are", "r", "is", "es", "est", "é"]);

/** One word that may stand before the insult: "you absolute idiot", "du bist ein …", "espèce d'…". */
const LINKING = new Set([
  ...["a", "an", "such", "absolute", "total", "complete", "fucking", "big", "little", "de", "d", "ein"],
  ...["eine", "un", "una", "une", "um", "uma", "bir", "واحد", "يا"],
]);

/** Words after which a listed word is an idiom, not an insult: "يا حمار الشغل" (a workhorse car). */
const IDIOM_AFTER: Record<string, string[]> = { حمار: ["الشغل", "شغل"], "7mar": ["shoghol", "shughl"] };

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

const RANK: Record<Severity, number> = { mild: 0, strong: 1 };

/**
 * "sh*t": each star (at most two) stands for one hidden letter, in words of 4+ letters. When the
 * letters could make several listed words ("s**t": shit or slut), the mildest one is taken; between
 * equals, English ("f*ck": fuck, not German fick).
 */
function starredEntry(word: string): Entry | undefined {
  const stars = word.split("*").length - 1;
  if (stars === 0 || stars > 2 || !/^[a-z*]+$/.test(word) || word.length < 4) return undefined;
  let fills = [word];
  for (let n = 0; n < stars; n++) {
    fills = fills.flatMap((form) => [...ALPHABET].map((letter) => form.replace("*", letter)));
  }
  let pick: Entry | undefined;
  for (const fill of fills) {
    const entry = ENTRIES.get(fill);
    if (!entry) continue;
    const better =
      !pick ||
      RANK[entry.severity] < RANK[pick.severity] ||
      (RANK[entry.severity] === RANK[pick.severity] && entry.lang === "en" && pick.lang !== "en");
    if (better) pick = entry;
  }
  return pick;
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

/**
 * "you idiot", "you absolute idiot", "you are an idiot": "you" right before, or with a short verb
 * and/or one linking word between.
 */
function saidToSomeone(list: string[], i: number): boolean {
  const at = (k: number) => list[k] ?? "";
  let j = i - 1;
  if (YOU.has(at(j))) return true;
  if (LINKING.has(at(j)) && YOU.has(at(--j))) return true;
  return VERBS.has(at(j)) && YOU.has(at(j - 1));
}

function scan(text: string, nearPersianOrUrdu: (i: number) => boolean, best: ListedWord | null) {
  const list = words(text);
  for (const [i, word] of list.entries()) {
    const first = forms(word);
    const starred = starredEntry(word);
    const toSomeone = saidToSomeone(list, i) || (word.startsWith("يا") && word.length > 2);
    for (let length = 1; length <= longestPhrase && i + length <= list.length; length++) {
      const rest = list.slice(i + 1, i + length).join(" ");
      const found = first.map((form) => ENTRIES.get(length === 1 ? form : `${form} ${rest}`));
      if (length === 1) found.push(starred);
      for (const entry of found) {
        if (!entry) continue;
        if (PERSIAN_PERSON.has(entry.word) && nearPersianOrUrdu(i)) continue;
        if (length === 1 && (IDIOM_AFTER[entry.word] ?? []).includes(list[i + 1] ?? "")) continue;
        const aimed = entry.selfAimed || toSomeone || YOU.has(entry.word.split(" ")[0] ?? "");
        // A mild insult alone is car talk ("السيارة حيوان", "dumb question"); said to someone, it counts.
        if (entry.aimedOnly && !aimed) continue;
        if (!best || RANK[entry.severity] > RANK[best.severity]) {
          const { aimedOnly: _aimedOnly, selfAimed: _selfAimed, ...listed } = entry;
          best = { ...listed, aimed };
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
  // The words before the Arabic folds (which turn Persian ک into ك), one for one with `normal`.
  const original = words(text.replace(INVISIBLE, "").normalize("NFKC").toLowerCase());
  const aligned = original.length === words(normal).length;
  const anywhere = PERSIAN_URDU.test(text);
  /** Persian or Urdu letters within three words of word i (the whole text if words don't line up). */
  const near = (variant: string) => (i: number) =>
    variant === normal && aligned
      ? original.slice(Math.max(0, i - 3), i + 4).some((word) => PERSIAN_URDU.test(word))
      : anywhere;
  let best: ListedWord | null = null;
  for (const variant of new Set([normal, dropInnerMarks(normal), joinSpacedLetters(normal)])) {
    best = scan(variant, near(variant), best);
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
