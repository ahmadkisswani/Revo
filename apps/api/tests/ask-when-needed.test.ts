import { describe, expect, it } from "vitest";
import { Client, eventually, uniqueEmail } from "./helpers";

/** birthYear: null = never given. */
async function person(name: string, birthYear: number | null) {
  const client = new Client(true, birthYear);
  const res = await client.call("POST", "/auth/sign-up", {
    displayName: name,
    email: uniqueEmail(),
    password: "correct-horse-battery",
  });
  await eventually(async () => ((await client.call("GET", "/people/me")).status === 200 ? true : undefined));
  return { client, id: res.body.id as string };
}

const thisYear = new Date().getUTCFullYear();
const listing = {
  category: "part",
  title: "Spare wheel",
  partType: "wheels",
  condition: "used",
  price: 50,
  currency: "JOD",
  city: "Amman",
};

describe("asking for the birth year only when it's needed", () => {
  it("asks before the first Market listing, then lets it through", async () => {
    const seller = await person("No Year Seller", null);
    const first = await seller.client.call("POST", "/market/listings", listing);
    expect(first.status).toBe(428);
    expect(first.body.code).toBe("details_needed");
    expect(first.body.fields).toEqual({ birthYear: "details.birthYearNeeded" });
    await seller.client.call("PUT", "/people/me/details", { birthYear: 1992 });
    expect((await seller.client.call("POST", "/market/listings", listing)).status).toBe(201);
  });

  it("asks before messaging someone new, but not someone who follows you", async () => {
    const [me, stranger, friend] = await Promise.all([
      person("No Year Writer", null),
      person("Stranger", 1990),
      person("Follower", 1990),
    ]);
    const request = await me.client.call("POST", "/chats", { to: stranger.id });
    expect(request.status).toBe(428);
    expect(request.body.fields).toEqual({ birthYear: "details.birthYearNeeded" });
    // Someone who follows me: an open chat, nothing to ask.
    await friend.client.call("PUT", `/people/id/${me.id}/follow`);
    expect((await me.client.call("POST", "/chats", { to: friend.id })).status).toBeLessThan(300);
  });

  it("doesn't let an adult start a chat request with someone under 18", async () => {
    const [adult, teen] = await Promise.all([person("Adult", 1985), person("Teen", thisYear - 15)]);
    const res = await adult.client.call("POST", "/chats", { to: teen.id });
    expect(res.status).toBe(400);
    expect(res.body.fields).toEqual({ to: "chat.minor" });
    // If the teen follows the adult, it's their choice: allowed.
    await teen.client.call("PUT", `/people/id/${adult.id}/follow`);
    expect((await adult.client.call("POST", "/chats", { to: teen.id })).status).toBeLessThan(300);
  });

  it("lets teenagers message each other", async () => {
    const [a, b] = await Promise.all([person("Teen A", thisYear - 16), person("Teen B", thisYear - 15)]);
    expect((await a.client.call("POST", "/chats", { to: b.id })).status).toBeLessThan(300);
  });
});
