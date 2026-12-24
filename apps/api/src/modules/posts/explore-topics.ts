import type { ExploreTopic } from "@revo/contracts";

/**
 * Explore's topic chips (ADR 0050, words reviewed in ADR 0059). A topic matches a post when:
 * - the post has one of its `tags` (post_tags, stored lowercase without #, exact), or
 * - its text (body and car title, after `normalizeText`) contains one of its `words` anywhere, or
 * - its text has one of its `wholeWords` standing alone (spaces or marks on both sides).
 *
 * `words` are long, clear words that are safe inside other words ("تعديل" in "تعديلات").
 * `wholeWords` are short or common ones that would match too much inside other words:
 * "بنز" is inside "بنزين" (petrol), "بي ام" is inside "عربي امس". Some words are tags only,
 * because as plain words they mean something else: "نيسان" is also the month April, "جيب" is a
 * pocket and inside "بجيب" (I'll bring).
 *
 * Words here are already in matching form (`normalizeText`); a test checks that. Change this list
 * to change the chips everywhere: the web and phone apps draw whatever the API returns.
 */
export interface TopicRule extends ExploreTopic {
  tags: string[];
  words: string[];
  wholeWords: string[];
}

/**
 * How text is folded before matching, applied in this order the same way to post text (in SQL)
 * and to topic words: marks become spaces, Arabic letter forms that people swap become one form,
 * and Arabic stretching (tatweel) goes away. English case doesn't matter (SQLite LIKE ignores it).
 */
export const TEXT_FOLDS: [from: string, to: string][] = [
  ...[
    "\n",
    "\r",
    "\t",
    ".",
    ",",
    "!",
    "?",
    "#",
    "_",
    "-",
    "/",
    "(",
    ")",
    ":",
    ";",
    '"',
    "'",
    "،",
    "؟",
    "؛",
    "«",
    "»",
  ].map((mark): [string, string] => [mark, " "]),
  ["أ", "ا"],
  ["إ", "ا"],
  ["آ", "ا"],
  ["ة", "ه"],
  ["ى", "ي"],
  ["\u0640", ""],
];

/** A text in matching form (see TEXT_FOLDS). */
export function normalizeText(text: string): string {
  let folded = text.toLowerCase();
  for (const [from, to] of TEXT_FOLDS) folded = folded.split(from).join(to);
  return folded;
}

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
      "كهربائيه",
      "هايبرد",
      "هايبريد",
      "تسلا",
      "شحن السياره",
    ],
    // Plain بنزين (petrol) is left out: almost every car runs on it, it would match too much.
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
