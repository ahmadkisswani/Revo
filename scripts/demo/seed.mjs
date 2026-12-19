#!/usr/bin/env node
/**
 * Fills a Revo environment with demo people, garages, listings and chats through the public
 * API, exactly like real users would. Used for local screenshots and for staging (run from the
 * "Seed staging demo data" workflow). Never point it at production.
 *
 *   node scripts/demo/seed.mjs http://127.0.0.1:8787
 *   REVO_SEED_PACE=slow node scripts/demo/seed.mjs https://revo-staging.example.workers.dev
 *
 * Demo accounts get random passwords that are not stored: they exist to be seen, not used.
 * Running it twice is safe: people that already exist are skipped.
 */
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { commonsFiles } from "./commons.mjs";

const base = process.argv[2];
if (!base) throw new Error("Usage: seed.mjs <base url>");
const host = new URL(base).hostname;
const local = host === "localhost" || host === "127.0.0.1";
if (!["localhost", "127.0.0.1"].includes(host) && !host.includes("staging")) {
  throw new Error("Only local and staging can be seeded, never production.");
}
const API = `${base.replace(/\/$/, "")}/api/v1`;
const slow = process.env.REVO_SEED_PACE === "slow";
// Staging allows 10 sign-ups and 60 writes a minute per visitor; stay well under both.
const SIGN_UP_GAP = slow ? 7_000 : 0;
const WRITE_GAP = slow ? 1_200 : 0;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const PHOTOS = new URL("./photos/", import.meta.url);
// REVO_SEED_PHOTOS=commons uses real, freely licensed photos (needs internet); else drawn covers.
const useCommons = process.env.REVO_SEED_PHOTOS === "commons";
const FILES = {
  supra: [
    "File:Toyota Supra mk4.jpg",
    "File:TOYOTA SUPRA (A80) HONG KONG.jpg",
    "File:Toyota Supra Turbo - 45324969791.jpg",
  ],
  bbs: ["File:BBS wheel of BMW 320 Gruppe 5 in BMW-Museum in Munich, Bayern.JPG"],
  e46: ["File:Bmw-330d-E46-sedan-M.jpg"],
  lc: ["File:2021 Toyota Land Cruieser 300 ZX.jpg", "File:Toyota Land Cruiser J300 3.3 ZX 2022 (2).jpg"],
  patrol: ["File:NISSAN PATROL Y62 China (2).jpg", "File:NISSAN PATROL Y62 China (30).jpg"],
  mx5: ["File:Mazda MX-5 ND Wien 26 July 2020 JM (1).jpg", "File:Mazda MX-5 (ND) 1X7A7471.jpg"],
  golf: ["File:VOLKSWAGEN GOLF GTI (Mk7, Typ 5G) MACAU.jpg"],
  dsg: ["File:VW DSG transmission DTMB.jpg"],
  seats: ['File:" 10 - FIAT 131 Racing seats yellow and red sport cars.jpg'],
  civic: [
    "File:Honda Civic (2021) sedan Sport DSC 7054.jpg",
    "File:Honda Civic (2021) sedan Sport DSC 7055.jpg",
  ],
};
const photoCache = new Map();

/** Revo's own photos (in the repo, no credit needed). They come first, before Commons. */
const OWN = {
  supra: ["own/supra-white.jpg"],
  civic: ["own/civic-black.jpg"],
  gr86: ["own/gr86.jpg"],
  m4: ["own/m4.jpg"],
};
const ownPhotos = (key) =>
  Promise.all(
    (OWN[key] ?? []).map(async (file) => ({
      bytes: await readFile(new URL(file, PHOTOS)),
      type: "image/jpeg",
      credit: null,
      title: file,
    })),
  );

/** Real photos for a search, or the drawn cover when there is no internet or no match. */
async function photosFor(key, count, art) {
  const own = await ownPhotos(key);
  if (own.length >= count) return own.slice(0, count);
  if (useCommons) {
    if (!photoCache.has(key)) photoCache.set(key, await commonsFiles(FILES[key]).catch(() => []));
    const found = [...own, ...photoCache.get(key)].slice(0, count);
    if (found.length > 0) return found;
    console.log(`  (no photo for "${key}", using the drawn cover)`);
  }
  return Promise.all(
    art.map(async (file) => ({
      bytes: await readFile(new URL(`${file}.webp`, PHOTOS)),
      type: "image/webp",
      credit: null,
    })),
  );
}

const withCredits = (description, photos) => {
  const credits = [...new Set(photos.map((photo) => photo.credit).filter(Boolean))];
  return credits.length
    ? `${description ?? ""}\n\nPhotos: ${credits.join("; ")}`.trim().slice(0, 2000)
    : description;
};

class Person {
  constructor(name) {
    this.name = name;
    this.cookie = "";
  }
  async call(method, path, body, raw, rawType = "image/webp") {
    if (method !== "GET") await sleep(WRITE_GAP);
    const response = await fetch(`${API}${path}`, {
      method,
      headers: {
        "X-Revo-Client": "web",
        Origin: base,
        ...(this.cookie ? { Cookie: this.cookie } : {}),
        ...(raw ? { "Content-Type": rawType } : body ? { "Content-Type": "application/json" } : {}),
      },
      body: raw ?? (body ? JSON.stringify(body) : undefined),
    });
    const cookie = response.headers.get("set-cookie");
    if (cookie) this.cookie = cookie.split(";")[0];
    const text = await response.text();
    const data = text ? JSON.parse(text) : null;
    if (!response.ok) {
      const error = new Error(`${method} ${path} → ${response.status} ${data?.code ?? ""}`);
      error.code = data?.fields ? Object.values(data.fields)[0] : data?.code;
      throw error;
    }
    return data;
  }
  /** A post with photos is a multipart form, like the app sends it. */
  async postWithPhotos(body, photos, carId) {
    await sleep(WRITE_GAP);
    const form = new FormData();
    form.append("body", body);
    if (carId) form.append("carId", carId);
    for (const [index, photo] of photos.entries()) {
      form.append("photos", new Blob([photo.bytes], { type: photo.type }), `photo-${index}.jpg`);
    }
    const response = await fetch(`${API}/posts`, {
      method: "POST",
      headers: { "X-Revo-Client": "web", Origin: base, Cookie: this.cookie },
      body: form,
    });
    if (!response.ok) throw new Error(`POST /posts → ${response.status}`);
    return response.json();
  }
  async upload(method, path, photo) {
    return this.call(method, path, undefined, photo.bytes, photo.type);
  }
}

const PEOPLE = [
  {
    name: "Laith Haddad",
    bio: "JDM fan. Track days at the Jordan Motorsport circuit when I can.",
    cars: [
      {
        make: "Toyota",
        model: "Supra",
        year: 1998,
        nickname: "The A80",
        photos: "supra",
        art: "supra",
      },
    ],
    listings: [
      {
        car: 0,
        photos: "supra",
        count: 3,
        art: ["supra"],
        kind: "sale",
        price: 42000,
        currency: "JOD",
        city: "Amman",
        description:
          "Twin-turbo 2JZ-GTE with the 6-speed Getrag. 148,000 km, all original body panels, never in an accident. Clutch and timing belt done last year at 140,000 km, receipts included. Comes with the original wheels and the targa top. Serious buyers only, inspection welcome in Khalda.",
        phone: "+962790000101",
        whatsapp: true,
      },
      {
        part: {
          title: "BBS 18 inch rims, set of 4",
          partType: "wheels",
          condition: "used",
          fitsMake: "Toyota",
        },
        photos: "bbs",
        count: 2,
        art: ["rims"],
        price: 950,
        currency: "JOD",
        city: "Amman",
        description:
          "5x114.3, 8.5J ET35. Straight, no cracks, one small curb mark on one lip. Tyres not included. Pickup from Tla' Al-Ali.",
      },
    ],
  },
  {
    name: "Sara Nasser",
    avatarCar: 1,
    bio: "BMW person: an E46 for weekends and an M4 for the Dead Sea road.",
    cars: [
      {
        make: "BMW",
        model: "330i",
        year: 2003,
        nickname: "The silver one",
        photos: "e46",
        art: "e46",
      },
      { make: "BMW", model: "M4", year: 2016, photos: "m4", art: "e46" },
    ],
    listings: [
      {
        car: 0,
        photos: "e46",
        count: 1,
        art: ["e46"],
        kind: "sale",
        price: 6900,
        currency: "JOD",
        city: "Irbid",
        description:
          "330i M-Sport, automatic, 212,000 km. Cooling system and suspension bushes done this year, new tyres. Clean interior, AC works perfectly. Moving abroad, so the price is fair.",
        phone: "+962790000102",
        whatsapp: true,
      },
    ],
  },
  {
    name: "Khalid Al-Mansouri",
    bio: "Dunes every winter, Liwa when I can.",
    cars: [
      {
        make: "Toyota",
        model: "Land Cruiser",
        year: 2021,
        photos: "lc",
        art: "lc",
      },
      {
        make: "Nissan",
        model: "Patrol",
        year: 2019,
        photos: "patrol",
        art: "patrol",
      },
    ],
    listings: [
      {
        car: 0,
        photos: "lc",
        count: 2,
        art: ["lc"],
        kind: "rent",
        rentPeriod: "day",
        price: 450,
        currency: "AED",
        city: "Dubai",
        description:
          "GXR twin-turbo V6, 7 seats. Full insurance, 250 km a day included. Recovery kit and tyre deflator in the boot for desert trips. Delivery anywhere in Dubai for a small fee.",
        phone: "+971500000103",
        whatsapp: true,
      },
      {
        car: 1,
        photos: "patrol",
        count: 2,
        art: ["patrol"],
        kind: "sale",
        price: 165000,
        currency: "AED",
        city: "Dubai",
        description:
          "LE Platinum, GCC specs, 62,000 km. Dealer serviced with full history, warranty until next year. No paint work.",
      },
    ],
  },
  {
    name: "Maya Fares",
    bio: "Roadster season is every season.",
    cars: [{ make: "Mazda", model: "MX-5", year: 2016, photos: "mx5", art: "mx5" }],
    listings: [
      {
        car: 0,
        photos: "mx5",
        count: 2,
        art: ["mx5"],
        kind: "rent",
        rentPeriod: "week",
        price: 1200,
        currency: "SAR",
        city: "Jeddah",
        description:
          "2.0 Skyactiv, automatic, soft top. Perfect for the Corniche. Minimum age 25, driving licence held for 2 years. 1,000 km per week included.",
      },
    ],
  },
  {
    name: "Omar Saleh",
    bio: "Daily driver, weekend wrench.",
    cars: [
      {
        make: "Volkswagen",
        model: "Golf GTI",
        year: 2018,
        photos: "golf",
        art: "golf",
      },
    ],
    listings: [
      {
        part: {
          title: "DSG gearbox, 6-speed (DQ250)",
          partType: "gearbox",
          condition: "used",
          fitsMake: "Volkswagen",
          fitsModel: "Golf",
        },
        photos: "dsg",
        count: 1,
        art: ["gearbox"],
        price: 1400,
        currency: "JOD",
        city: "Zarqa",
        description:
          "Removed at 90,000 km for a manual swap. Mechatronic unit included, shifts clean, oil changed every 60,000 km. Can be tested before you buy.",
        phone: "+962790000105",
        whatsapp: false,
      },
      {
        part: {
          title: "Racing bucket seats, pair",
          partType: "interior",
          condition: "used",
        },
        photos: "seats",
        count: 1,
        art: ["seats"],
        price: 600,
        currency: "JOD",
        city: "Zarqa",
        description:
          "Fabric racing seats in yellow and red, no tears, side bolsters in good shape. Rails not included. Selling as a pair only.",
      },
    ],
  },
  {
    name: "Nour Khalil",
    bio: "First car, big plans.",
    cars: [
      {
        make: "Honda",
        model: "Civic",
        year: 2021,
        photos: "civic",
        art: "civic",
      },
    ],
    listings: [
      {
        car: 0,
        photos: "civic",
        count: 2,
        art: ["civic"],
        kind: "sale",
        price: 14500,
        currency: "JOD",
        city: "Amman",
        description:
          "1.5 turbo, one owner, 41,000 km, every service at the agency. Original paint, two keys. Licence valid until next summer.",
        phone: "+962790000106",
        whatsapp: true,
      },
    ],
  },
  {
    name: "Yazan Odeh",
    bio: "GR86 owner in Amman. Canyon roads and coffee runs.",
    cars: [
      { make: "Toyota", model: "GR86", year: 2022, nickname: "Night shift", photos: "gr86", art: "supra" },
    ],
    listings: [],
  },
];

/** Posts with photos (the author's car photo unless named), with likes and comments. */
const POSTS = [
  {
    author: "Sara Nasser",
    car: 1,
    body: "Sunday morning run to the Dead Sea road. Who's coming next week?",
    likes: ["Laith Haddad", "Omar Saleh", "Nour Khalil", "Yazan Odeh", "Maya Fares"],
    comments: [
      ["Laith Haddad", "Count me in! I'll bring the Supra."],
      ["Nour Khalil", "What time are you leaving Amman?"],
    ],
  },
  {
    author: "Yazan Odeh",
    body: "Golden hour in Abdoun. The GR86 finally got its new exhaust.",
    likes: ["Sara Nasser", "Khalid Al-Mansouri", "Laith Haddad"],
    comments: [["Sara Nasser", "That colour in this light is perfect."]],
  },
  {
    author: "Laith Haddad",
    body: "Fresh wheels and a full detail before Friday's meet. The 2JZ still pulls hard.",
    likes: ["Yazan Odeh", "Omar Saleh"],
    comments: [["Omar Saleh", "Those wheels suit it."]],
  },
  {
    author: "Nour Khalil",
    body: "Type R front lip fitted. Next: wheels. Any recommendations in Amman?",
    likes: ["Maya Fares"],
    comments: [["Laith Haddad", "Try the shop on Mecca Street, they did mine."]],
  },
  {
    author: "Khalid Al-Mansouri",
    car: 1,
    body: "Weekend in Wadi Rum. The Patrol didn't miss a beat on the sand.",
    likes: ["Sara Nasser", "Yazan Odeh"],
  },
  {
    author: "Maya Fares",
    body: "Roof down, first warm day of the year.",
    likes: ["Nour Khalil", "Sara Nasser", "Omar Saleh"],
  },
];

const FOLLOWS = [
  ["Yazan Odeh", "Sara Nasser"],
  ["Sara Nasser", "Yazan Odeh"],
  ["Laith Haddad", "Yazan Odeh"],
  ["Nour Khalil", "Laith Haddad"],
  ["Omar Saleh", "Sara Nasser"],
  ["Maya Fares", "Nour Khalil"],
  ["Khalid Al-Mansouri", "Laith Haddad"],
];

const CHATS = [
  {
    from: "Nour Khalil",
    seller: "Laith Haddad",
    listing: 0,
    lines: [
      "Hi, is the Supra still available?",
      "Yes it is. Want to see it this weekend?",
      "Saturday morning works for me.",
    ],
  },
  {
    from: "Omar Saleh",
    seller: "Sara Nasser",
    listing: 0,
    lines: ["Hi Sara, is the price final?", "Close to final. Come and drive it first."],
  },
  {
    from: "Maya Fares",
    seller: "Khalid Al-Mansouri",
    listing: 0,
    lines: ["Is the Land Cruiser free next Friday for two days?"],
  },
];

/** Dry run: only find the photos and print what would be used, without touching any app. */
async function dryRun() {
  for (const spec of PEOPLE) {
    for (const item of [
      ...spec.cars.map((car) => ({ ...car, count: 1, art: [car.art] })),
      ...spec.listings,
    ]) {
      const photos = await photosFor(item.photos, item.count, item.art);
      for (const photo of photos) {
        console.log(
          `${item.photos} → ${photo.title ?? "drawn cover"} (${photo.bytes.byteLength} bytes) ${photo.credit ?? ""}`,
        );
      }
    }
  }
}

async function main() {
  if (process.env.REVO_SEED_DRY === "1") return dryRun();
  const people = new Map();
  const listings = new Map();
  const garages = new Map();

  for (const spec of PEOPLE) {
    const person = new Person(spec.name);
    const slug = spec.name.toLowerCase().replace(/[^a-z]+/g, ".");
    try {
      await sleep(SIGN_UP_GAP);
      await person.call("POST", "/auth/sign-up", {
        displayName: spec.name,
        email: `demo.${slug}@revo.demo`,
        password: randomBytes(18).toString("base64url"),
      });
      // Staging confirms @revo.demo addresses by itself (AUTO_VERIFY_EMAIL_DOMAIN). Locally every
      // email code is 123456 (ADR 0015).
      if (local) await person.call("POST", "/auth/email/verify", { code: "123456" });
    } catch (error) {
      if (error.code === "email.taken") {
        console.log(`· ${spec.name} already exists, skipped`);
        continue;
      }
      throw error;
    }
    people.set(spec.name, person);
    console.log(`+ ${spec.name}`);

    // The profile is created from an event; give it a moment before setting the bio.
    for (let attempt = 0; attempt < 10; attempt++) {
      try {
        await person.call("PATCH", "/people/me", { bio: spec.bio });
        break;
      } catch {
        await sleep(1_000);
      }
    }

    const cars = [];
    const covers = [];
    for (const car of spec.cars) {
      const { art, photos: search, ...input } = car;
      const created = await person.call("POST", "/garage/cars", input);
      const [cover] = await photosFor(search, 1, [art]);
      await person.upload("PUT", `/garage/cars/${created.id}/photo`, cover);
      cars.push(created);
      covers.push({ ...cover, search });
    }
    // Demo people use their car as their profile picture: no faces of real people.
    if (covers[spec.avatarCar ?? 0])
      await person.upload("PUT", "/people/me/avatar", covers[spec.avatarCar ?? 0]);
    garages.set(spec.name, { cars, covers });

    const mine = [];
    for (const item of spec.listings) {
      const { car, part, art, photos: search, count, ...rest } = item;
      const photos = await photosFor(search, count, art);
      rest.description = withCredits(rest.description, photos);
      const input = part
        ? { category: "part", ...part, ...rest }
        : { category: "car", carId: cars[car].id, ...rest };
      const listing = await person.call("POST", "/market/listings", input);
      for (const photo of photos) await person.upload("POST", `/market/listings/${listing.id}/photos`, photo);
      mine.push(listing);
      console.log(`  listed ${listing.title}`);
    }
    listings.set(spec.name, mine);
  }

  for (const chat of CHATS) {
    const buyer = people.get(chat.from);
    const seller = people.get(chat.seller);
    const listing = listings.get(chat.seller)?.[chat.listing];
    if (!buyer || !seller || !listing) continue;
    const [first, ...replies] = chat.lines;
    const conversation = await buyer.call("POST", `/market/listings/${listing.id}/messages`, { body: first });
    // Replies alternate: seller, buyer, seller…
    for (const [index, body] of replies.entries()) {
      const author = index % 2 === 0 ? seller : buyer;
      await author.call("POST", `/market/conversations/${conversation.id}/messages`, { body });
    }
    console.log(`  chat: ${chat.from} → ${chat.seller}`);
  }
  // Posts with photos, then likes, comments and follows, so the feed looks alive.
  const posts = [];
  for (const spec of POSTS) {
    const author = people.get(spec.author);
    const garage = garages.get(spec.author);
    if (!author || !garage) continue;
    const photos = spec.photos
      ? await photosFor(spec.photos, spec.count ?? 1, [spec.photos])
      : [garage.covers[spec.car ?? 0]];
    const post = await author.postWithPhotos(spec.body, photos, garage.cars[spec.car ?? 0]?.id);
    posts.push({ ...spec, id: post.id });
    console.log(`  post by ${spec.author}`);
  }
  for (const post of posts) {
    for (const name of post.likes ?? []) await people.get(name)?.call("PUT", `/posts/${post.id}/like`);
    for (const [name, body] of post.comments ?? []) {
      await people.get(name)?.call("POST", `/posts/${post.id}/comments`, { body });
    }
  }
  for (const [follower, followee] of FOLLOWS) {
    const a = people.get(follower);
    const b = people.get(followee);
    if (!a || !b) continue;
    const target = await b.call("GET", "/auth/session");
    await a.call("PUT", `/people/id/${target.id}/follow`);
  }
  console.log("Demo data ready.");
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
