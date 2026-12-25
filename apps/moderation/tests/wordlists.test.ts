import { describe, expect, it } from "vitest";
import { findListedWord, listSizes, normalizeForList, WORD_GROUPS, type ListedWord } from "../src/wordlists";
import { CATEGORIES, LANGUAGES, SEVERITIES } from "../src/wordlists/data";

/** What would stop a post under the planned mapping (ADR 0070). */
function stops(found: ListedWord | null): boolean {
  return found !== null && (found.severity === "strong" || (found.category === "insult" && found.aimed));
}

describe("the word lists: what they catch", () => {
  // Real examples, one or more per language. Strong words are caught whatever is around them.
  it.each([
    ["ar", "يا ابن الشرموطة"],
    ["ar", "كس امك"],
    ["ar", "انت منيوك"],
    ["ar", "والعرص هذا"],
    ["ar", "يا ديوث"],
    ["ar", "قحبة"],
    ["ar", "يا معرص"],
    ["ar", "انت متناك"],
    ["ar", "ش ر م و ط"],
    ["ar", "شـــرمـــوط"],
    ["ar", "شرمووووووط"],
    ["ar", "مَنْيُوك"],
    ["ar", "كسمكم كلكم"],
    ["ar", "ابن القحبه"],
    ["arabizi", "kosomak"],
    ["arabizi", "kos omak ya 7mar"],
    ["arabizi", "ya sharmoota"],
    ["arabizi", "enta manyok"],
    ["arabizi", "ya 3ars"],
    ["en", "you motherfucker"],
    ["en", "what a cunt"],
    ["en", "fucking hell"],
    ["en", "nigger"],
    ["en", "f.u.c.k off"],
    ["en", "fuuuuuck"],
    ["en", "b1tch"],
    ["en", "son of a bitch"],
    ["fr", "fils de pute"],
    ["fr", "nique ta mère"],
    ["fr", "espèce de connard"],
    ["fr", "enculé"],
    ["fr", "encule"],
    ["de", "du Hurensohn"],
    ["de", "Arschloch"],
    ["de", "halt die fresse du wichser"],
    ["de", "Fotze"],
    ["es", "hijo de puta"],
    ["es", "eres un gilipollas"],
    ["es", "pendejo"],
    ["es", "chinga tu madre"],
    ["tr", "orospu çocuğu"],
    ["tr", "siktir git"],
    ["tr", "amına koyayım"],
    ["tr", "amk"],
    ["fa", "کسکش"],
    ["fa", "مادر جنده"],
    ["fa", "کیرم تو کونت"],
    ["ur", "بہن چود"],
    ["ur", "madarchod"],
    ["hi", "behenchod"],
    ["hi", "chutiya"],
    ["hi", "मादरचोद"],
    ["ru", "сука блядь"],
    ["ru", "иди нахуй"],
    ["ru", "пиздец"],
    ["ru", "ёб твою мать"],
    ["it", "vaffanculo"],
    ["it", "che stronzo"],
    ["pt", "filho da puta"],
    ["pt", "vai tomar no cu"],
    ["pt", "caralho"],
    // Tricks: one hidden letter, invisible characters, Cyrillic letters inside a Latin word.
    ["en", "f*ck you"],
    ["en", "c*nt"],
    ["en", "fu\u200bck off"],
    ["en", "fu\u00adck off"],
    ["en", "fuсk off"], // Cyrillic с
    ["ar", "يا نيك"],
  ])("catches (%s) %s", (_lang, text) => {
    const found = findListedWord(text);
    expect(found).not.toBeNull();
    expect(found?.severity).toBe("strong");
  });

  it("says the language, category and severity", () => {
    expect(findListedWord("hurensohn")).toMatchObject({ lang: "de", severity: "strong", category: "insult" });
    expect(findListedWord("ya sharmoota")).toMatchObject({ lang: "ar", severity: "strong" });
    expect(findListedWord("nigger")).toMatchObject({ category: "slur" });
  });

  it("only counts a mild insult when it is said to someone", () => {
    expect(findListedWord("السيارة حيوان")).toBeNull();
    expect(findListedWord("يا غبي")).toMatchObject({ category: "insult", aimed: true });
  });

  it("leaves حيوان, كلب and واطي to the AI: among drivers they are praise as often as insults", () => {
    // ADR 0066: these are hints for the AI only, never a word-list insult.
    for (const text of [
      "يا حيوان على هالصوت 🔥",
      "يا كلب شو بتدرفت",
      "انت كلب بالدرفت",
      "يا واطي",
      "ya kalb",
      "enta 7ayawan",
    ]) {
      expect(findListedWord(text), text).toBeNull();
    }
  });

  it("lets the workhorse idiom through, but not حمار said to someone", () => {
    expect(findListedWord("يا حمار الشغل، 300 الف كيلو وما وقفت")).toBeNull();
    expect(findListedWord("انت حمار شغل")).toBeNull();
    expect(findListedWord("يا حمار")).toMatchObject({ category: "insult", aimed: true });
    expect(findListedWord("انت حمار ما بتفهم")).toMatchObject({ category: "insult", aimed: true });
  });

  it("marks words said to someone as aimed", () => {
    expect(findListedWord("يا حمار")).toMatchObject({ severity: "mild", category: "insult", aimed: true });
    expect(findListedWord("انت غبي")).toMatchObject({ aimed: true });
    expect(findListedWord("you idiot")).toMatchObject({ aimed: true });
    expect(findListedWord("this shit is fast")).toMatchObject({ severity: "mild", aimed: false });
  });

  it("catches sh*t as a mild word (a star stands for one letter)", () => {
    expect(findListedWord("this is sh*t")).toMatchObject({ word: "shit", severity: "mild" });
  });

  it("reads a starred word as the mildest word it could be", () => {
    // s**t could be shit or slut: take the milder one.
    expect(findListedWord("this is s**t")).toMatchObject({ word: "shit", severity: "mild" });
    // f*ck could be English fuck or German fick: both strong, English first.
    expect(findListedWord("f*ck this")).toMatchObject({ word: "fuck", lang: "en" });
    // Only words of 4+ letters are filled in: a*k and n*m are not amk or ntm.
    expect(findListedWord("a*k me anything")).toBeNull();
    expect(findListedWord("10 n*m of torque")).toBeNull();
  });

  it("counts insults that name the family on their own, as said to someone", () => {
    for (const text of ["يلعن ابوك", "ابن كلب", "يلعن امك", "ابن الكلب"]) {
      const found = findListedWord(text);
      expect(found, text).toMatchObject({ category: "insult", aimed: true });
      expect(stops(found), text).toBe(true);
    }
  });

  it("only counts a word as aimed when 'you' is right before it", () => {
    // A short verb and one linking word may stand between.
    expect(findListedWord("you are an idiot")).toMatchObject({ aimed: true });
    expect(findListedWord("you're a moron")).toMatchObject({ aimed: true });
    expect(findListedWord("u r an idiot")).toBeNull(); // "u" is not a "you" word
    expect(findListedWord("you absolute idiot")).toMatchObject({ aimed: true });
    expect(findListedWord("du bist ein Vollidiot")).toMatchObject({ aimed: true });
    expect(findListedWord("espèce d'idiot")).toMatchObject({ aimed: true });
    expect(findListedWord("you know the idiot proof way")).toBeNull();
  });

  it("looks for Persian or Urdu only near كس, not in the whole text", () => {
    expect(findListedWord("كس امك. ‌گاڑی بہت اچھی ہے")?.severity).toBe("strong"); // phrase
    expect(findListedWord("يا كس. هذه سيارة جميلة جدا وسريعة على الطريق. گاڑی")).toMatchObject({
      word: "كس",
    });
    expect(findListedWord("هیچ کس نمی داند")).toBeNull();
  });

  it("finds the strongest word when there are several", () => {
    expect(findListedWord("shit, you motherfucker")?.severity).toBe("strong");
  });
});

describe("the word lists: what they let through", () => {
  it.each([
    // Car words that are bad words somewhere else (Scunthorpe problem).
    "this car is a beast",
    "killer exhaust on the M3",
    "check the cockpit gauges",
    "rebuilt the tranny last week",
    "Hooker headers sound great",
    "my old Ford Escort",
    "car porn, look at this engine bay",
    "the shifter feels sexy",
    "new pedal box",
    "cul-de-sac parking",
    "Bitte, wie viel kostet der Wagen?",
    "M 3 E 4 6 for sale",
    "Samsung A55 phone mount",
    "am I the only one with a 350Z?",
    "sik ride bro",
    "Dick Johnson Racing",
    "Scunthorpe track day",
    "air filter and air intake",
    "con el turbo nuevo",
    "el negro mate queda mejor",
    "pompa della benzina",
    "sega circolare",
    "Kuss an alle",
    "Lund University car club",
    "Randi sold me her Miata",
    "paki check mo naman",
    // Arabic: names and normal words that hold the letters of a bad word.
    "عبدالله باع سيارته",
    "كسارة البندق",
    "بكس تويوتا هايلكس للبيع",
    "سيارة واطية ونظيفة",
    "مبادل حراري جديد",
    "قضيب التوازن الأمامي",
    "صوت شاذ من المحرك",
    "قواد الجيش",
    "حلمه يشتري سوبرا",
    "السيارة حيوان على الطريق",
    "حمار الشغل هذا البكب",
    "هالسيارة كلب بالطلعات",
    "اير فلتر جديد",
    "نكت عن السيارات",
    "لن ابيعها",
    "يكون المحرك نظيف",
    "كوني حذرة على الطريق",
    "لاشي يضاهي الصوت",
    "حرامي سرق الجنط",
    "فرج الله عليك",
    "بنيك يحبون السيارات",
    // Review of #116: more normal text that must pass.
    "هیچ کس نمی داند",
    "هر کس این ماشین را دوست دارد",
    "یہ کس کی گاڑی ہے",
    "هر کس",
    "وكس الصفقة",
    "محمد البزاز باع السيارة",
    "نيك لاودا بطل الفورمولا",
    "pede de frango",
    "el cono de la luz trasera",
    "manyak araba",
    "خول السيارة",
    "Do you feel a jerk when shifting?",
    "Did you see that dumb question",
    "يا جماعة هالسيارة حمار شغل",
    "تو شفت كلب",
    "du Idiot von Navi",
    "ya kalb el sayara",
    "Cumming, Georgia car meet",
    "Ayre Racing exhaust",
    "عرصة المعرض كبيرة",
    "le bâtard aux céréales est bon",
    "Auto wichsen am Samstag",
    "fdp lindo hoje",
    "Pinto, seu carro é lindo",
    "كما يذهب الكير خبث الحديد",
    // Persian, Turkish, Russian car talk.
    "این ماشین سوپر است",
    "araba çok güzel, motor temiz",
    "голый кузов без краски",
    "хрен знает, но мотор новый",
  ])("lets car talk through: %s", (text) => {
    expect(findListedWord(text)).toBeNull();
  });
});

describe("the word lists: matching form", () => {
  it("writes Arabic letters one way, like explore topics", () => {
    expect(normalizeForList("أإآ ة ى ی ک ـ")).toBe("ااا ه ي ي ك ");
    expect(normalizeForList("مَنْيُوك")).toBe("منيوك");
  });

  it("removes invisible characters", () => {
    expect(normalizeForList("a\u200bb\u00adc\u2060d\ufeffe")).toBe("abcde");
  });

  it("lowercases and folds ß, ё and the Turkish dotted I", () => {
    expect(normalizeForList("SCHEIßE")).toBe("scheisse");
    expect(normalizeForList("ЁБ")).toBe("еб");
    expect(normalizeForList("İBNE")).toBe("ibne");
  });
});

describe("the word lists: the data", () => {
  it("only uses known languages, severities and categories", () => {
    for (const group of WORD_GROUPS) {
      expect(LANGUAGES).toContain(group.lang);
      expect(SEVERITIES).toContain(group.severity);
      expect(CATEGORIES).toContain(group.category);
    }
  });

  it("keeps every entry in matching form, with no repeats", () => {
    const seen = new Map<string, string>();
    for (const group of WORD_GROUPS) {
      for (const word of group.words.split("|")) {
        expect(word, `${group.lang}: "${word}"`).toBe(normalizeForList(word).trim());
        expect(word.length, `${group.lang}: "${word}" is too short`).toBeGreaterThanOrEqual(2);
        const where = `${group.lang}/${group.severity}/${group.category}`;
        expect(seen.get(word), `"${word}" is in ${seen.get(word)} and ${where}`).toBeUndefined();
        seen.set(word, where);
      }
    }
  });

  it("never lists a word that was removed on purpose", () => {
    // Every word here was looked at and removed: a car word, a name, or a normal word in
    // another language. Adding it back needs a new decision in ADR 0070.
    const removed = [
      ...[
        "porn",
        "porno",
        "sexy",
        "sex",
        "escort",
        "hooker",
        "tranny",
        "cock",
        "beaver",
        "butt",
        "suck",
        "sucks",
      ],
      ...["dick", "pussy", "cum", "fag", "dyke", "coon", "bite", "bitte", "con", "cul", "negro", "pedal"],
      ...[
        "pédale",
        "chatte",
        "sega",
        "pompa",
        "troia",
        "figa",
        "pau",
        "pinto",
        "saco",
        "comer",
        "veado",
        "bicha",
      ],
      ...["am", "sik", "sike", "gol", "maal", "kutta", "paki", "lund", "randi", "chut", "chod", "hijra"],
      ...["kuss", "air", "nik", "martillo", "concha", "rosette", "mufti", "nackt", "möpse", "folle", "pipi"],
      ...["اير", "واطي", "قواد", "حلمه", "مبادل", "قضيب", "شاذ", "فرج", "بيضان", "مص", "لحس"],
      ...["حرامي", "لن", "كون", "كوني", "لاشي", "سوپر", "سوبر", "نكت", "زق", "وسخ", "زبر"],
      ...[
        "хрен",
        "голый",
        "мент",
        "фига",
        "lan",
        "mal",
        "top",
        "suka",
        "hui",
        "huy",
        "retard",
        "lauda",
        "amina",
      ],
      ...[
        "depp",
        "penner",
        "bc",
        "mc",
        "rape",
        "nude",
        "nazi",
        "beast",
        "killer",
        "crazy",
        "drugs",
        "murder",
      ],
      ...["كير", "كيري", "كونت", "اغتصاب", "ثدي", "مجنون", "وحش", "قتل"],
      ...["pede", "cono", "manyak", "خول", "بزاز", "jerk", "fdp", "hdp", "fck", "cumming", "spic", "ayre"],
      ...["عرصه", "wichsen", "حيوان", "كلب", "واطي", "7ayawan", "kalb", "wati"],
    ].map((word) => normalizeForList(word));
    const all = new Set(WORD_GROUPS.flatMap((group) => group.words.split("|")));
    for (const word of removed) expect(all.has(word), word).toBe(false);
  });

  it("covers the languages Revo's people write in", () => {
    const sizes = listSizes();
    for (const lang of ["ar", "en", "fr", "de", "es", "tr", "fa", "ur", "hi", "ru"]) {
      expect(sizes[lang], lang).toBeGreaterThan(5);
    }
  });
});

describe("the word lists: speed and size", () => {
  it("checks 10,000 texts in under a second", () => {
    const texts = [
      "Just picked up my E46 M3, the exhaust sounds killer and the S54 pulls to redline",
      "مين عنده تجربة مع جير الكامري ٢٠١٨؟ صار يضرب نقلات",
      "Looking for a turbo kit for my 350Z, budget around 4k, any ideas",
      "le moteur de ma Golf GTI fait un bruit bizarre au démarrage",
    ];
    findListedWord(texts[0]);
    const start = performance.now();
    for (let i = 0; i < 10_000; i++) findListedWord(texts[i % texts.length]);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it("keeps the lists small for the Worker", () => {
    const bytes = new TextEncoder().encode(JSON.stringify(WORD_GROUPS)).length;
    expect(bytes).toBeLessThan(40_000);
  });
});
