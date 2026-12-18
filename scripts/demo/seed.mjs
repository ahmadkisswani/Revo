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
import { commonsPhotos } from "./commons.mjs";

const base = process.argv[2];
if (!base) throw new Error("Usage: seed.mjs <base url>");
const host = new URL(base).hostname;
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
const photoCache = new Map();

/** Real photos for a search, or the drawn cover when there is no internet or no match. */
async function photosFor(searches, count, art) {
  if (useCommons) {
    const key = `${JSON.stringify(searches)}|${count}`;
    if (!photoCache.has(key)) {
      // Try each search in turn until one finds a matching photo.
      let found = [];
      for (const [search, titleMust] of searches) {
        found = await commonsPhotos(search, count, titleMust).catch(() => []);
        if (found.length > 0) break;
      }
      photoCache.set(key, found);
    }
    const found = photoCache.get(key);
    if (found.length > 0) return found;
    console.log(`  (no free photo found for ${JSON.stringify(searches)}, using the drawn cover)`);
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
        photos: [
          ["Toyota Supra Mk4", ["supra"]],
          ["Toyota Supra A80", ["supra"]],
        ],
        art: "supra",
      },
    ],
    listings: [
      {
        car: 0,
        photos: [
          ["Toyota Supra Mk4", ["supra"]],
          ["Toyota Supra A80", ["supra"]],
        ],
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
        photos: [
          ["BBS alloy wheel", ["bbs"]],
          ["alloy wheel car", ["wheel"]],
        ],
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
    bio: "E46 330i owner, doing my own servicing with a lot of YouTube.",
    cars: [
      {
        make: "BMW",
        model: "330i",
        year: 2003,
        nickname: "The silver one",
        photos: [["BMW E46 sedan", ["e46"]]],
        art: "e46",
      },
    ],
    listings: [
      {
        part: {
          title: "BMW E46 headlights, facelift pair",
          partType: "lights",
          condition: "used",
          fitsMake: "BMW",
          fitsModel: "3 Series",
        },
        photos: [
          ["BMW E46 headlight", ["headl"]],
          ["car headlight", ["headl"]],
        ],
        count: 1,
        art: ["lights"],
        price: 180,
        currency: "JOD",
        city: "Irbid",
        description:
          "Original halogen units from a 2003 sedan. Clear lenses, no moisture inside, all tabs intact. Swapped them for xenon units.",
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
        photos: [["Toyota Land Cruiser 300", ["land cru", "300"]]],
        art: "lc",
      },
      {
        make: "Nissan",
        model: "Patrol",
        year: 2019,
        photos: [["Nissan Patrol Y62", ["patrol"]]],
        art: "patrol",
      },
    ],
    listings: [
      {
        car: 0,
        photos: [["Toyota Land Cruiser 300", ["land cru", "300"]]],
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
        photos: [["Nissan Patrol Y62", ["patrol"]]],
        count: 2,
        art: ["patrol"],
        kind: "sale",
        price: 165000,
        currency: "AED",
        city: "Dubai",
        description:
          "LE Platinum, GCC specs, 62,000 km. Dealer serviced with full history, warranty until next year. Pearl white, no paint work.",
      },
    ],
  },
  {
    name: "Maya Fares",
    bio: "Roadster season is every season.",
    cars: [{ make: "Mazda", model: "MX-5", year: 2016, photos: [["Mazda MX-5 ND", ["mx-5"]]], art: "mx5" }],
    listings: [
      {
        car: 0,
        photos: [["Mazda MX-5 ND", ["mx-5"]]],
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
        photos: [["Volkswagen Golf GTI Mk7", ["golf", "gti"]]],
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
        photos: [["DSG gearbox", ["dsg"]]],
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
          title: "Recaro bucket seats, pair with rails",
          partType: "interior",
          condition: "used",
          fitsMake: "Volkswagen",
        },
        photos: [
          ["Recaro seat", ["recaro"]],
          ["car bucket seat", ["seat"]],
        ],
        count: 1,
        art: ["seats"],
        price: 600,
        currency: "JOD",
        city: "Zarqa",
        description:
          "Cloth, no tears, side bolsters in good shape. Rails fit the Golf Mk7. Selling as a pair only.",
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
        year: 2020,
        photos: [["Honda Civic sedan", ["civic", "sedan"]]],
        art: "civic",
      },
    ],
    listings: [
      {
        car: 0,
        photos: [["Honda Civic sedan", ["civic", "sedan"]]],
        count: 2,
        art: ["civic"],
        kind: "sale",
        price: 14500,
        currency: "JOD",
        city: "Amman",
        description:
          "1.5 turbo, one owner, 55,000 km, every service at the agency. White, original paint, two keys. Licence valid until next summer.",
        phone: "+962790000106",
        whatsapp: true,
      },
    ],
  },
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
    lines: ["Would these fit a 2002 sedan?", "Yes, any facelift E46 sedan or touring."],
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

  for (const spec of PEOPLE) {
    const person = new Person(spec.name);
    const slug = spec.name.toLowerCase().replace(/[^a-z]+/g, ".");
    try {
      await sleep(SIGN_UP_GAP);
      await person.call("POST", "/auth/sign-up", {
        displayName: spec.name,
        email: `demo.${slug}@example.com`,
        password: randomBytes(18).toString("base64url"),
      });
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
    for (const car of spec.cars) {
      const { art, photos: search, ...input } = car;
      const created = await person.call("POST", "/garage/cars", input);
      const [cover] = await photosFor(search, 1, [art]);
      await person.upload("PUT", `/garage/cars/${created.id}/photo`, cover);
      cars.push(created);
    }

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
  console.log("Demo data ready.");
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
