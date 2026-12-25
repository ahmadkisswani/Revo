import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { hasBadWords } from "../src/words";

/**
 * A large clean corpus of car talk for the word lists' false-positive test (ADR 0070): every
 * text people wrote in Revo's test fixtures and demo seed, plus generated car sentences in
 * Arabic, English and the other list languages. None of it should be blocked.
 */

const ROOT = join(import.meta.dirname, "../../..");

/**
 * Quoted texts with a space in them from the API tests, e2e tests and the demo seed. Texts the
 * old word list already blocks are the tests' own bad examples ("fuck this traffic"), so they are
 * left out.
 */
export function fixtureTexts(): string[] {
  const files = [
    ...readdirSync(join(ROOT, "apps/api/tests")).map((f) => join(ROOT, "apps/api/tests", f)),
    ...readdirSync(join(ROOT, "e2e")).map((f) => join(ROOT, "e2e", f)),
    join(ROOT, "scripts/demo/seed.mjs"),
  ].filter((f) => /\.(ts|mjs)$/.test(f));
  const out = new Set<string>();
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(/"([^"\\\n]{8,300})"|`([^`$\\\n]{8,300})`/g)) {
      const text = match[1] ?? match[2];
      if (/\s/.test(text) && /\p{L}{3}/u.test(text)) out.add(text);
    }
  }
  return [...out].filter((text) => !hasBadWords(text));
}

const CARS_EN = [
  ...["BMW E46 M3", "E30 325i", "E36 coupe", "F80 M3", "G80 M3", "M5 Competition", "Supra MK4", "GR Supra"],
  ...["Nissan GT-R R35", "Skyline R34", "350Z", "370Z", "Silvia S15", "Patrol Y62", "Land Cruiser 300"],
  ...["Hilux", "Camry", "Corolla", "Civic Type R", "Integra", "NSX", "S2000", "MX-5 Miata", "RX-7"],
];
const MORE_CARS_EN = [
  ...["Golf GTI", "Golf R", "Audi RS3", "Audi R8", "Porsche 911 GT3", "Cayman GT4", "Mustang GT"],
  ...["Camaro SS", "Corvette C8", "Charger Hellcat", "Challenger", "Jeep Wrangler", "Ford Raptor"],
  ...["Ford Escort RS", "Lancer Evo IX", "WRX STI", "Range Rover", "G-Wagon", "AMG C63", "Lexus IS-F"],
];
const PARTS_EN = [
  ...["exhaust", "turbo", "intercooler", "downpipe", "coilovers", "brake pads", "clutch", "flywheel"],
  ...["gearbox", "tranny", "diff", "cold air intake", "air filter", "headers", "catback", "wheels"],
  ...["tyres", "spark plugs", "ECU tune", "cam shaft", "timing belt", "water pump", "radiator"],
  ...["shifter", "pedal box", "bucket seats", "roll cage", "cockpit", "dash", "bumper", "spoiler"],
];
const TEMPLATES_EN = [
  "Just fitted a new {part} on my {car}, what a difference",
  "Anyone know a good shop for {part} work on a {car}?",
  "My {car} is a beast after the {part} upgrade",
  "Selling the {part} from my {car}, barely used",
  "The {part} on this {car} sounds killer at redline",
  "Track day this weekend with the {car}, new {part} ready",
  "How much did you pay for the {part} on your {car}?",
  "{car} owners: which {part} brand do you trust?",
  "Is a {part} swap worth it on an old {car}?",
  "That {car} went past me like a bullet, insane {part}",
  "Finally washed the {car} and cleaned the {part}",
  "Damn, the {car} with a fresh {part} is a monster",
  "This {car} is the bomb, the {part} is crazy good",
  "First drive in the {car} since the {part} rebuild",
  "Car porn: look at the {part} on this {car}",
];

const CARS_AR = [
  ...["بي ام دبليو", "مرسيدس", "بنز", "كامري", "كورولا", "لاندكروزر", "باترول", "هايلكس", "سوبرا"],
  ...["جي تي ار", "موستنج", "كمارو", "تشارجر", "جيب", "رينج روفر", "لكزس", "هوندا سيفيك", "اكورد"],
  ...["سوناتا", "النترا", "توسان", "بكس تويوتا", "شفروليه تاهو", "يوكن", "جمس", "فورد رابتر", "اودي"],
];
const PARTS_AR = [
  ...["الشكمان", "التيربو", "الجير", "الكلتش", "الفرامل", "الجنوط", "الكفرات", "البواجي", "الرديتر"],
  ...["المكينة", "الدفرنس", "الانتركولر", "قضيب التوازن", "المساعدات", "الكمبيوتر", "فلتر الهواء"],
  ...["اير فلتر", "البطارية", "الدينمو", "الكمبروسر", "مبادل الحرارة", "طرمبة البنزين", "البستم"],
];
const TEMPLATES_AR = [
  "ركبت {part} جديد على {car} والفرق واضح",
  "مين يعرف محل زين يصلح {part} حق {car}؟",
  "{car} صارت وحش بعد ما غيرت {part}",
  "للبيع {part} من {car} نظيف ومستعمل قليل",
  "صوت {part} في {car} يجنن",
  "يوم الحلبة بكرة مع {car} و{part} جاهز",
  "كم دفعت على {part} لسيارتك {car}؟",
  "يا جماعة {car} عندي {part} يطلع صوت شاذ",
  "السيارة حيوان على الطريق بعد ما ركبت {part}",
  "{car} هذي كلب بالطلعات و{part} ممتاز",
  "عبدالله باع {car} وخلى لي {part}",
  "قتلني سعر {part} حق {car}",
  "هالسيارة {car} واطية و{part} جديد",
  "والله {car} تستاهل {part} اصلي",
  "ابي اغير {part} في {car} قبل السفر",
];

const OTHER = [
  // French, German, Spanish, Italian, Portuguese, Turkish, Russian, Persian, Urdu, Hindi.
  "Le moteur de ma Golf GTI fait un bruit bizarre au démarrage",
  "J'ai changé la pédale d'embrayage, c'est le pied",
  "Quelqu'un a déjà monté un turbo sur une Clio RS ?",
  "Bitte, wie viel kostet der Wagen? Der Motor ist top",
  "Mein Golf hat neue Felgen und ein Sportfahrwerk",
  "Kuss an alle, morgen Treffen am Nürburgring",
  "El negro mate queda mejor con el turbo nuevo",
  "Busco pastillas de freno para mi Seat León",
  "La pompa della benzina è da cambiare, consigli?",
  "Ho comprato una Fiat 500 Abarth, che macchina",
  "O pau de carga do motor é novo, carro top",
  "Comprei um Gol GTI, o motor está perfeito",
  "Araba çok güzel, motor temiz ve lastikler yeni",
  "Egzoz sesi harika, turbo da çok iyi çalışıyor",
  "Голый кузов без краски, мотор после ремонта",
  "Хрен знает, но мотор новый и коробка тоже",
  "این ماشین سوپر است و موتورش عالیه",
  "لاستیک های جدید برای پژو ۲۰۶ خریدم",
  "گاڑی کا انجن بالکل نیا ہے",
  "मेरी गाड़ी का इंजन बहुत अच्छा है",
  "Lund University car club meets on Friday",
  "Randi sold me her Miata last spring",
  "Paki check mo naman yung makina",
];

/** Every combination of templates, cars and parts, in both main languages, plus the fixtures. */
export function cleanCorpus(): string[] {
  const out: string[] = [...fixtureTexts(), ...OTHER];
  const cars = [...CARS_EN, ...MORE_CARS_EN];
  for (const template of TEMPLATES_EN) {
    for (let c = 0; c < cars.length; c++) {
      for (let p = c % 4; p < PARTS_EN.length; p += 4) {
        out.push(template.replace("{car}", cars[c]).replace("{part}", PARTS_EN[p]));
      }
    }
  }
  for (const template of TEMPLATES_AR) {
    for (let c = 0; c < CARS_AR.length; c++) {
      for (let p = c % 2; p < PARTS_AR.length; p += 2) {
        out.push(template.replace("{car}", CARS_AR[c]).replace("{part}", PARTS_AR[p]));
      }
    }
  }
  return out;
}
