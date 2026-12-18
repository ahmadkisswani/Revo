import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from "@revo/contracts";
import { describe, expect, it } from "vitest";
import { BASE, Client, uniqueEmail } from "./helpers";

async function driver(name: string) {
  const client = new Client();
  const res = await client.call("POST", "/auth/sign-up", {
    displayName: name,
    email: uniqueEmail(),
    password: "correct-horse-battery",
  });
  return { client, account: res.body };
}

async function sellerWithCar(name = "Laith") {
  const seller = await driver(name);
  const car = await seller.client.call("POST", "/garage/cars", {
    make: "Toyota",
    model: "Supra",
    year: 1998,
  });
  return { ...seller, car: car.body };
}

const carSale = (carId: string) => ({
  category: "car",
  carId,
  kind: "sale",
  price: 42000,
  currency: "JOD",
  city: "Amman",
  description: "Stock, full service history.",
  phone: "+962 79 123-4567",
  whatsapp: true,
});

const rims = {
  category: "part",
  title: "BBS rims 18 inch",
  partType: "wheels",
  condition: "used",
  fitsMake: "BMW",
  price: 650,
  currency: "JOD",
  city: "Irbid",
};

const PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="),
  (char) => char.charCodeAt(0),
);

function addPhoto(client: Client, listingId: string, body: Uint8Array = PNG) {
  return fetch(`${BASE}/market/listings/${listingId}/photos`, {
    method: "POST",
    headers: { Cookie: client.cookie, [CLIENT_HEADER]: CLIENT_HEADER_VALUE, "Content-Type": "image/png" },
    body,
  });
}

describe("listings", () => {
  it("lists a garage car for sale with a phone and WhatsApp", async () => {
    const { client, account, car } = await sellerWithCar();

    const res = await client.call("POST", "/market/listings", carSale(car.id));

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      category: "car",
      title: "1998 Toyota Supra",
      phone: "+962791234567",
      whatsapp: true,
      seller: { id: account.id, name: "Laith" },
      car: { id: car.id },
      part: null,
      photoUrls: [],
    });
  });

  it("lists a part for sale without a garage car", async () => {
    const { client } = await driver("Rami");

    const res = await client.call("POST", "/market/listings", rims);

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      category: "part",
      kind: "sale",
      title: "BBS rims 18 inch",
      part: { type: "wheels", condition: "used", fitsMake: "BMW", fitsModel: null },
      car: null,
      phone: null,
      whatsapp: false,
    });
  });

  it("only lets you sell your own car, once at a time", async () => {
    const { car } = await sellerWithCar();
    const stranger = await driver("Stranger");

    const notMine = await stranger.client.call("POST", "/market/listings", carSale(car.id));
    expect(notMine.body.fields).toEqual({ carId: "listing.car.notYours" });

    const owner = await sellerWithCar("Owner");
    await owner.client.call("POST", "/market/listings", carSale(owner.car.id));
    const again = await owner.client.call("POST", "/market/listings", carSale(owner.car.id));
    expect(again.status).toBe(409);
    expect(again.body.fields).toEqual({ carId: "listing.car.alreadyListed" });
  });

  it("asks for a rent period and a valid phone", async () => {
    const { client, car } = await sellerWithCar();

    const res = await client.call("POST", "/market/listings", {
      ...carSale(car.id),
      kind: "rent",
      phone: "12",
    });

    expect(res.status).toBe(400);
    expect(res.body.fields).toEqual({
      rentPeriod: "listing.rentPeriod.required",
      phone: "listing.phone.invalid",
    });
  });

  it("filters by category, part type and words in the title", async () => {
    const { client } = await driver("Filter");
    const marker = `Brembo${Date.now()}`;
    await client.call("POST", "/market/listings", {
      ...rims,
      title: `${marker} calipers`,
      partType: "other",
    });

    const found = await client.call("GET", `/market/listings?category=part&partType=other&q=${marker}`);
    expect(found.body.items).toHaveLength(1);
    expect(found.body.items[0].title).toBe(`${marker} calipers`);

    const cars = await client.call("GET", `/market/listings?category=car&q=${marker}`);
    expect(cars.body.items).toHaveLength(0);
  });

  it("keeps a gallery of up to eight photos, owner only", async () => {
    const { client } = await driver("Gallery");
    const listing = (await client.call("POST", "/market/listings", rims)).body;

    for (let i = 0; i < 8; i++) expect((await addPhoto(client, listing.id)).status).toBe(201);
    const ninth = await addPhoto(client, listing.id);
    expect(ninth.status).toBe(400);
    expect(((await ninth.json()) as { fields: unknown }).fields).toEqual({ photo: "listing.photos.full" });

    const full = await client.call("GET", `/market/listings/${listing.id}`);
    expect(full.body.photoUrls).toHaveLength(8);

    const firstId = full.body.photoUrls[0].split("/").pop();
    const removed = await client.call("DELETE", `/market/listings/${listing.id}/photos/${firstId}`);
    expect(removed.body.photoUrls).toHaveLength(7);

    const stranger = await driver("Stranger");
    expect((await addPhoto(stranger.client, listing.id)).status).toBe(404);
  });

  it("closes a listing and hides it from browsing", async () => {
    const { client } = await driver("Closer");
    const listing = (await client.call("POST", "/market/listings", { ...rims, title: `Closed${Date.now()}` }))
      .body;

    expect((await client.call("POST", `/market/listings/${listing.id}/close`)).status).toBe(204);

    const browse = await client.call("GET", `/market/listings?q=${listing.title}`);
    expect(browse.body.items).toHaveLength(0);
    const mine = await client.call("GET", "/market/listings/mine");
    expect(mine.body.find((l: { id: string }) => l.id === listing.id).status).toBe("closed");
  });
});

describe("messages", () => {
  it("lets a buyer message a seller and the seller reply", async () => {
    const seller = await sellerWithCar("Seller");
    const buyer = await driver("Buyer");
    const listing = (await seller.client.call("POST", "/market/listings", carSale(seller.car.id))).body;

    const started = await buyer.client.call("POST", `/market/listings/${listing.id}/messages`, {
      body: "Is it still available?",
    });
    expect(started.status).toBe(201);
    expect(started.body).toMatchObject({ myRole: "buyer", with: { name: "Seller" }, unread: false });

    const sellerInbox = await seller.client.call("GET", "/market/conversations");
    expect(sellerInbox.body[0]).toMatchObject({ myRole: "seller", with: { name: "Buyer" }, unread: true });
    expect((await seller.client.call("GET", "/market/conversations/unread")).body.count).toBe(1);

    const conversationId = sellerInbox.body[0].id;
    const thread = await seller.client.call("GET", `/market/conversations/${conversationId}/messages`);
    expect(thread.body.messages).toMatchObject([{ body: "Is it still available?", fromMe: false }]);
    expect((await seller.client.call("GET", "/market/conversations/unread")).body.count).toBe(0);

    await seller.client.call("POST", `/market/conversations/${conversationId}/messages`, {
      body: "Yes, come see it.",
    });
    const buyerThread = await buyer.client.call("GET", `/market/conversations/${conversationId}/messages`);
    expect(buyerThread.body.messages.map((m: { fromMe: boolean }) => m.fromMe)).toEqual([true, false]);
  });

  it("keeps one conversation per buyer per listing", async () => {
    const seller = await driver("Seller");
    const buyer = await driver("Buyer");
    const listing = (await seller.client.call("POST", "/market/listings", rims)).body;

    await buyer.client.call("POST", `/market/listings/${listing.id}/messages`, { body: "Hi" });
    await buyer.client.call("POST", `/market/listings/${listing.id}/messages`, { body: "Hello again" });

    const inbox = await buyer.client.call("GET", "/market/conversations");
    const mine = inbox.body.filter((c: { listingId: string }) => c.listingId === listing.id);
    expect(mine).toHaveLength(1);
    expect(mine[0].lastMessage).toMatchObject({ body: "Hello again", fromMe: true });
  });

  it("refuses messages to your own or a closed listing", async () => {
    const seller = await driver("Seller");
    const listing = (await seller.client.call("POST", "/market/listings", rims)).body;

    const own = await seller.client.call("POST", `/market/listings/${listing.id}/messages`, { body: "Hi" });
    expect(own.status).toBe(409);
    expect(own.body.fields).toEqual({ listing: "listing.ownListing" });

    await seller.client.call("POST", `/market/listings/${listing.id}/close`);
    const buyer = await driver("Buyer");
    const closed = await buyer.client.call("POST", `/market/listings/${listing.id}/messages`, { body: "Hi" });
    expect(closed.body.fields).toEqual({ listing: "listing.closed" });
  });

  it("hides a conversation from anyone outside it", async () => {
    const seller = await driver("Seller");
    const buyer = await driver("Buyer");
    const outsider = await driver("Outsider");
    const listing = (await seller.client.call("POST", "/market/listings", rims)).body;
    const conversation = (
      await buyer.client.call("POST", `/market/listings/${listing.id}/messages`, { body: "Hi" })
    ).body;

    const read = await outsider.client.call("GET", `/market/conversations/${conversation.id}/messages`);
    const write = await outsider.client.call("POST", `/market/conversations/${conversation.id}/messages`, {
      body: "Let me in",
    });
    expect(read.status).toBe(404);
    expect(write.status).toBe(404);
  });

  it("needs a session", async () => {
    expect((await new Client().call("GET", "/market/listings")).status).toBe(401);
  });
});
