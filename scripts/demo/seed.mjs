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

class Person {
  constructor(name) {
    this.name = name;
    this.cookie = "";
  }
  async call(method, path, body, raw) {
    if (method !== "GET") await sleep(WRITE_GAP);
    const response = await fetch(`${API}${path}`, {
      method,
      headers: {
        "X-Revo-Client": "web",
        Origin: base,
        ...(this.cookie ? { Cookie: this.cookie } : {}),
        ...(raw ? { "Content-Type": "image/webp" } : body ? { "Content-Type": "application/json" } : {}),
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
  async photo(path, file) {
    return this.call("POST", path, undefined, await readFile(new URL(`${file}.webp`, PHOTOS)));
  }
}

const PEOPLE = [
  {
    name: "Laith Haddad",
    bio: "Weekend track days. JDM forever.",
    cars: [{ make: "Toyota", model: "Supra", year: 1998, nickname: "Orange one", art: "supra" }],
    listings: [
      {
        car: 0,
        art: ["supra"],
        kind: "sale",
        price: 42000,
        currency: "JOD",
        city: "Amman",
        description:
          "2JZ, manual, 148,000 km. Full service history, new clutch last year. Stock interior, no accidents.",
        phone: "+962790000101",
        whatsapp: true,
      },
      {
        part: {
          title: "18 inch forged rims, set of 4",
          partType: "wheels",
          condition: "used",
          fitsMake: "Toyota",
        },
        art: ["rims"],
        price: 950,
        currency: "JOD",
        city: "Amman",
        description: "5x114.3, small scratch on one lip. Tyres not included.",
      },
    ],
  },
  {
    name: "Sara Nasser",
    bio: "E46 owner. Learning to do my own service.",
    cars: [{ make: "BMW", model: "330i", year: 2003, nickname: "The silver one", art: "e46" }],
    listings: [
      {
        part: {
          title: "E46 headlights, facelift pair",
          partType: "lights",
          condition: "used",
          fitsMake: "BMW",
          fitsModel: "3 Series",
        },
        art: ["lights"],
        price: 180,
        currency: "JOD",
        city: "Irbid",
        description: "Clear lenses, both working. Swapped for aftermarket ones.",
        phone: "+962790000102",
        whatsapp: true,
      },
    ],
  },
  {
    name: "Khalid Al-Mansouri",
    bio: "Desert trips every winter.",
    cars: [
      { make: "Toyota", model: "Land Cruiser", year: 2021, art: "lc" },
      { make: "Nissan", model: "Patrol", year: 2019, art: "patrol" },
    ],
    listings: [
      {
        car: 0,
        art: ["lc"],
        kind: "rent",
        rentPeriod: "day",
        price: 450,
        currency: "AED",
        city: "Dubai",
        description: "Full insurance included. Perfect for desert trips. Driver available on request.",
        phone: "+971500000103",
        whatsapp: true,
      },
      {
        car: 1,
        art: ["patrol"],
        kind: "sale",
        price: 165000,
        currency: "AED",
        city: "Dubai",
        description: "GCC specs, dealer serviced, 62,000 km.",
      },
    ],
  },
  {
    name: "Maya Fares",
    bio: "Roadster season is every season.",
    cars: [{ make: "Mazda", model: "MX-5", year: 2016, art: "mx5" }],
    listings: [
      {
        car: 0,
        art: ["mx5"],
        kind: "rent",
        rentPeriod: "week",
        price: 1200,
        currency: "SAR",
        city: "Jeddah",
        description: "Weekly rental, soft top, automatic. Minimum age 25.",
      },
    ],
  },
  {
    name: "Omar Saleh",
    bio: "Daily driver, weekend wrench.",
    cars: [{ make: "Volkswagen", model: "Golf GTI", year: 2018, art: "golf" }],
    listings: [
      {
        part: {
          title: "DSG gearbox, 6-speed",
          partType: "gearbox",
          condition: "used",
          fitsMake: "Volkswagen",
          fitsModel: "Golf",
        },
        art: ["gearbox"],
        price: 1400,
        currency: "JOD",
        city: "Zarqa",
        description: "Removed at 90,000 km for a manual swap. Shifts clean.",
        phone: "+962790000105",
        whatsapp: false,
      },
      {
        part: {
          title: "Bucket seats, pair with rails",
          partType: "interior",
          condition: "new",
          fitsMake: "Volkswagen",
        },
        art: ["seats"],
        price: 600,
        currency: "JOD",
        city: "Zarqa",
      },
    ],
  },
  {
    name: "Nour Khalil",
    bio: "First car, big plans.",
    cars: [{ make: "Honda", model: "Civic", year: 2020, art: "civic" }],
    listings: [
      {
        car: 0,
        art: ["civic"],
        kind: "sale",
        price: 14500,
        currency: "JOD",
        city: "Amman",
        description: "One owner, 55,000 km, all services at the agency.",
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

async function main() {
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
      const { art, ...input } = car;
      const created = await person.call("POST", "/garage/cars", input);
      await person.call(
        "PUT",
        `/garage/cars/${created.id}/photo`,
        undefined,
        await readFile(new URL(`${art}.webp`, PHOTOS)),
      );
      cars.push(created);
    }

    const mine = [];
    for (const item of spec.listings) {
      const { car, part, art, ...rest } = item;
      const input = part
        ? { category: "part", ...part, ...rest }
        : { category: "car", carId: cars[car].id, ...rest };
      const listing = await person.call("POST", "/market/listings", input);
      for (const file of art) await person.photo(`/market/listings/${listing.id}/photos`, file);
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
