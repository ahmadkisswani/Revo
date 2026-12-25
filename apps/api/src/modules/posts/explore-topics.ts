import type { ExploreTopic } from "@revo/contracts";

/**
 * Explore's topic chips (ADR 0050, words reviewed in ADR 0059, made fast in ADR 0060). A topic
 * matches a post when:
 * - the post has one of its `tags` (stored lowercase without #, exact), or
 * - its text (body and car title, after `normalizeText`) contains one of its `words` anywhere, or
 * - its text has one of its `wholeWords` standing alone (spaces or marks on both sides).
 *   An Arabic whole word also matches with "ال" (the) and with و / ب / ل joined to the front:
 *   فحص matches الفحص, وفحص, بالفحص, للفحص (see WHOLE_WORD_PREFIXES).
 *
 * `words` are long, clear words that are safe inside other words ("تعديل" in "تعديلات").
 * `wholeWords` are short or common ones that would match too much inside other words:
 * "بنز" is inside "بنزين" (petrol), "بي ام" is inside "عربي امس". "نيسان" is a whole word: it is
 * also the month April, but people use it for the car too (Ahmad). "جيب" is tags only: as a plain
 * word it is a pocket and is inside "بجيب" (I'll bring).
 *
 * Choices the owner made, knowing they catch some posts that are not about the topic:
 * Maintenance has "service" as a whole word and "تخمين" (also "a guess") anywhere; Electric has
 * "كهربا" / "كهرباء", which also catch electricity-bill or power-cut posts. Plain "بنزين" (petrol)
 * is in no topic: almost every car runs on it.
 *
 * A post's topics are worked out once, when it is made or edited, and saved with it
 * (posts.topic_ids, ADR 0060), so Explore never matches words in SQL.
 *
 * Words here are already in matching form (`normalizeText`); a test checks that. Change this list
 * to change the chips everywhere: the web and phone apps draw whatever the API returns. When you
 * change a word, a fold or a prefix, raise TOPICS_VERSION: the cron then works out the topics of
 * saved posts again (a test reminds you).
 */
export const TOPICS_VERSION = 2;

export interface TopicRule extends ExploreTopic {
  tags: string[];
  words: string[];
  wholeWords: string[];
}

/**
 * How text is folded before matching, applied the same way to post text (when it is saved) and to
 * topic words: invisible format marks (RLM, ZWNJ, ...) go away, every Unicode space, punctuation
 * mark and emoji becomes a space, Arabic short vowel marks go away, Arabic letter forms that
 * people swap become one form (Persian-keyboard ی / ک too), and Arabic stretching (tatweel) goes
 * away. English case doesn't matter (normalizeText lowercases).
 *
 * If you change these, raise TOPICS_VERSION (a test hashes what normalizeText gives for every
 * Arabic, Latin and space character, so it notices).
 */
export const TEXT_FOLDS: [from: string, to: string][] = [
  ["أ", "ا"],
  ["إ", "ا"],
  ["آ", "ا"],
  ["ة", "ه"],
  ["ى", "ي"],
  ["ی", "ي"],
  ["ک", "ك"],
  ["\u0640", ""],
];

/** Invisible format marks (\p{Cf}): RLM / LRM that phones add to RTL text, ZWNJ, ZWJ, BOM. */
const INVISIBLE = /\p{Cf}/gu;
/**
 * Spaces (\p{Z}: also no-break and thin spaces), line breaks and tabs, punctuation (\p{P}:
 * . , … « » ، ؟ # _ - and the rest) and emoji, with their flags, skin tones and variation marks.
 */
const SEPARATORS =
  /[\p{Z}\p{P}\s\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\uFE0E\uFE0F]/gu;
/** Arabic short vowel marks (tashkeel, U+064B–U+0652). */
const SHORT_VOWELS = /[\u064B-\u0652]/g;

/** A text in matching form (see TEXT_FOLDS). */
export function normalizeText(text: string): string {
  let folded = text.toLowerCase().replace(INVISIBLE, "").replace(SEPARATORS, " ").replace(SHORT_VOWELS, "");
  for (const [from, to] of TEXT_FOLDS) folded = folded.split(from).join(to);
  return folded;
}

/**
 * Letters joined to the front of an Arabic whole word that still mean the same word: "the", and
 * "and" / "with, by" / "for, to" with or without "the". لل is ل + ال.
 */
export const WHOLE_WORD_PREFIXES = {
  /** Joined to a word without ال. */
  bare: ["", "و", "ب", "ل"],
  /** Joined to the word's bare form to give it ال (a word written with ال also gets these). */
  withThe: ["ال", "وال", "بال", "لل"],
};

export const ALL_TOPIC = "all";

export const EXPLORE_TOPICS: TopicRule[] = [
  { id: ALL_TOPIC, label: { en: "All", ar: "الكل" }, tags: [], words: [], wholeWords: [] },
  {
    id: "jdm",
    label: { en: "JDM", ar: "ياباني JDM" },
    tags: [
      "jdm",
      "supra",
      "skyline",
      "gtr",
      "silvia",
      "evo",
      "wrx",
      "nissan",
      "toyota",
      "honda",
      "subaru",
      "mazda",
      "lexus",
      "نيسان",
      "تويوتا",
      "هوندا",
      "سوبرا",
      "لكزس",
    ],
    words: [
      "supra",
      "skyline",
      "silvia",
      "nissan",
      "toyota",
      "honda",
      "subaru",
      "mazda",
      "mitsubishi",
      "lexus",
      "lancer",
      "تويوتا",
      "هوندا",
      "سوبارو",
      "مازدا",
      "ميتسوبيشي",
      "متسوبيشي",
      "لكزس",
      "سوبرا",
      "سكايلاين",
      "سكاي لاين",
      "سيلفيا",
      "باترول",
      "لاند كروزر",
      "لاندكروزر",
      "كامري",
      "سيفيك",
      "لانسر",
      "نيسان صني",
      "نيسان التيما",
    ],
    // نيسان is also the month April in Jordan; people use it for the car too, so it matches (Ahmad, ADR 0059).
    wholeWords: ["jdm", "gtr", "gt r", "evo", "wrx", "جي تي ار", "نيسان"],
  },
  {
    id: "bmw",
    label: { en: "BMW", ar: "بي إم دبليو" },
    tags: [
      "bmw",
      "bimmer",
      "bmwm",
      "e30",
      "e36",
      "e46",
      "e92",
      "بيمر",
      "بي_ام",
      "بي_ام_دبليو",
      "بي_إم_دبليو",
    ],
    words: ["bmw", "bimmer", "بي ام دبليو", "بيمر"],
    wholeWords: ["بي ام", "بيام", "e30", "e36", "e46", "e92", "m3", "m4", "m5"],
  },
  {
    id: "mercedes",
    label: { en: "Mercedes", ar: "مرسيدس" },
    tags: ["mercedes", "benz", "mercedesbenz", "amg", "مرسيدس", "مارسيدس", "بنز"],
    words: ["mercedes", "مرسيدس", "مارسيدس", "مرسدس"],
    wholeWords: ["benz", "amg", "بنز", "اي ام جي", "g class", "g wagon", "جي كلاس"],
  },
  {
    id: "track-day",
    label: { en: "Track day", ar: "يوم الحلبة" },
    tags: ["trackday", "track", "circuit", "nurburgring", "racing", "حلبة", "حلبه"],
    words: ["track day", "trackday", "circuit", "nurburgring", "lap time", "laptime", "حلبه", "سباق"],
    wholeWords: ["track", "تراك", "تراك داي"],
  },
  {
    id: "drift",
    label: { en: "Drift", ar: "تفحيط" },
    tags: ["drift", "drifting", "تفحيط", "درفت", "دريفت"],
    words: ["drift", "تفحيط", "درفت", "دريفت", "دريفتنج", "تخميس"],
    wholeWords: [],
  },
  {
    id: "off-road",
    label: { en: "Off-road", ar: "طرق وعرة" },
    tags: ["offroad", "4x4", "overland", "dunes", "jeep", "تطعيس", "صحراء", "جيب", "اوفرود", "اوف_رود"],
    words: [
      "off road",
      "offroad",
      "overland",
      "jeep",
      "wrangler",
      "تطعيس",
      "صحراء",
      "دفع رباعي",
      "اوف رود",
      "اوفرود",
      "رانجلر",
      "جيب رانجلر",
      "جيب شيروكي",
      "كثبان",
    ],
    wholeWords: ["4x4", "dune", "dunes", "طعس"],
  },
  {
    id: "classic",
    label: { en: "Classic", ar: "كلاسيك" },
    tags: [
      "classic",
      "classiccar",
      "vintage",
      "oldtimer",
      "retro",
      "كلاسيك",
      "كلاسيكي",
      "كلاسيكية",
      "كلاسيكيه",
    ],
    words: ["classic", "vintage", "oldtimer", "كلاسيك", "موديل قديم", "سياره قديمه"],
    wholeWords: ["retro"],
  },
  {
    id: "mods",
    label: { en: "Mods", ar: "تعديلات" },
    tags: ["mods", "modified", "tuning", "build", "turbo", "stance", "تعديل", "تعديلات", "معدلة", "معدله"],
    words: [
      "modded",
      "modified",
      "tuning",
      "turbo",
      "coilovers",
      "تعديل",
      "تيونينج",
      "تيونينغ",
      "تيربو",
      "توربو",
      "اكزوز",
      "اجزوز",
      "اكزوست",
      "اكزست",
      "اجزوست",
      "سياره معدله",
    ],
    wholeWords: ["mods", "tuned", "stance", "exhaust", "تيون"],
  },
  {
    id: "car-meets",
    label: { en: "Car meets", ar: "تجمعات" },
    tags: ["carmeet", "carmeets", "meet", "meetup", "carsandcoffee", "تجمع", "تجمعات", "تجمع_سيارات"],
    words: [
      "car meet",
      "carmeet",
      "meetup",
      "cars and coffee",
      "تجمع سيارات",
      "تجمع السيارات",
      "تجمع للسيارات",
      "لقاء سيارات",
      "لقاء السيارات",
      "ملتقي سيارات",
      "ملتقي السيارات",
      "كار ميت",
    ],
    wholeWords: [],
  },
  {
    id: "maintenance",
    label: { en: "Maintenance & inspection", ar: "صيانة وفحص" },
    tags: ["maintenance", "service", "inspection", "صيانه", "فحص", "تخمين", "فحص_سياره"],
    words: [
      "maintenance",
      "oil change",
      "inspection",
      "صيانه",
      "فحص كمبيوتر",
      "فحص قبل الشراء",
      "فحص سياره",
      "تخمين",
      "تغيير زيت",
      "زيت محرك",
      "بريكات",
      "فرامل",
      "بطاريه",
    ],
    wholeWords: ["فحص", "service"],
  },
  {
    id: "electric",
    label: { en: "Electric & hybrid", ar: "كهربا وهايبرد" },
    tags: ["ev", "electric", "hybrid", "tesla", "كهربا", "كهرباء", "هايبرد", "هايبريد", "تسلا"],
    words: [
      "electric car",
      "plug in",
      "hybrid",
      "tesla",
      "سياره كهربا",
      "سياره كهرباء",
      "كهربائي",
      "كهربائيه",
      "هايبرد",
      "هايبريد",
      "تسلا",
      "شحن السياره",
    ],
    // Plain بنزين (petrol) is left out: almost every car runs on it, it would match too much.
    // كهربا also catches electricity-bill and power-cut posts: accepted (ADR 0060).
    wholeWords: ["ev", "كهربا", "كهرباء", "byd"],
  },
  {
    id: "detailing",
    label: { en: "Detailing", ar: "تلميع وعناية" },
    tags: ["detailing", "ceramic", "ppf", "carwash", "تلميع", "نانو", "سيراميك"],
    words: [
      "detailing",
      "ceramic",
      "polish",
      "تلميع",
      "سيراميك",
      "نانو سيراميك",
      "حمايه طلاء",
      "تظليل",
      "غسيل سياره",
    ],
    wholeWords: ["ppf", "نانو", "واكس", "wax"],
  },
];
