import type { ExploreTopic } from "@revo/contracts";

/**
 * Explore's topic chips (ADR 0050). A topic matches a post when the post has one of its hashtags
 * (post_tags, stored lowercase without #) or its body or car title contains one of its words
 * (SQLite LIKE: any case for English letters). Change this list to change the chips everywhere:
 * the web and phone apps draw whatever the API returns.
 */
export interface TopicRule extends ExploreTopic {
  tags: string[];
  words: string[];
}

export const ALL_TOPIC = "all";

export const EXPLORE_TOPICS: TopicRule[] = [
  { id: ALL_TOPIC, label: { en: "All", ar: "الكل" }, tags: [], words: [] },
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
    ],
    words: [
      "jdm",
      "supra",
      "skyline",
      "gt-r",
      "silvia",
      "nissan",
      "toyota",
      "honda",
      "subaru",
      "mazda",
      "mitsubishi",
      "lexus",
      "نيسان",
      "تويوتا",
      "هوندا",
      "سوبارو",
      "مازدا",
      "ميتسوبيشي",
      "لكزس",
    ],
  },
  {
    id: "bmw",
    label: { en: "BMW", ar: "بي إم دبليو" },
    tags: ["bmw", "bimmer", "bmwm", "e30", "e36", "e46", "e92", "بيمر"],
    words: ["bmw", "bimmer", "بي ام دبليو", "بي إم دبليو", "بيمر"],
  },
  {
    id: "mercedes",
    label: { en: "Mercedes", ar: "مرسيدس" },
    tags: ["mercedes", "benz", "mercedesbenz", "amg", "مرسيدس", "بنز"],
    words: ["mercedes", "benz", "amg", "مرسيدس", "بنز"],
  },
  {
    id: "track-day",
    label: { en: "Track day", ar: "يوم الحلبة" },
    tags: ["trackday", "track", "circuit", "nurburgring", "حلبة"],
    words: ["track", "circuit", "nurburgring", "lap time", "حلبة", "الحلبة"],
  },
  {
    id: "drift",
    label: { en: "Drift", ar: "تفحيط" },
    tags: ["drift", "drifting", "تفحيط", "درفت"],
    words: ["drift", "تفحيط", "درفت", "دريفت"],
  },
  {
    id: "off-road",
    label: { en: "Off-road", ar: "طرق وعرة" },
    tags: ["offroad", "4x4", "overland", "dunes", "تطعيس", "صحراء"],
    words: [
      "off-road",
      "offroad",
      "off road",
      "4x4",
      "overland",
      "dune",
      "تطعيس",
      "طعس",
      "صحراء",
      "دفع رباعي",
    ],
  },
  {
    id: "classic",
    label: { en: "Classic", ar: "كلاسيك" },
    tags: ["classic", "classiccar", "vintage", "oldtimer", "retro", "كلاسيك"],
    words: ["classic", "vintage", "oldtimer", "كلاسيك"],
  },
  {
    id: "mods",
    label: { en: "Mods", ar: "تعديلات" },
    tags: ["mods", "modified", "tuning", "build", "turbo", "stance", "تعديل", "تعديلات"],
    words: [
      "mods",
      "modded",
      "modified",
      "tuning",
      "tuned",
      "turbo",
      "coilovers",
      "exhaust",
      "تعديل",
      "معدل",
    ],
  },
  {
    id: "car-meets",
    label: { en: "Car meets", ar: "تجمعات" },
    tags: ["carmeet", "carmeets", "meet", "meetup", "تجمع"],
    words: ["car meet", "carmeet", "meetup", "تجمع"],
  },
  {
    id: "detailing",
    label: { en: "Detailing", ar: "تلميع وعناية" },
    tags: ["detailing", "ceramic", "ppf", "carwash", "تلميع"],
    words: ["detailing", "ceramic", "ppf", "polish", "تلميع", "سيراميك", "نانو"],
  },
];
