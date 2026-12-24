import { describe, expect, it } from "vitest";
import { Client, eventually, uniqueEmail } from "./helpers";

async function person(name: string) {
  const client = new Client(true, null);
  const res = await client.call("POST", "/auth/sign-up", {
    displayName: name,
    email: uniqueEmail(),
    password: "correct-horse-battery",
  });
  await eventually(async () => ((await client.call("GET", "/people/me")).status === 200 ? true : undefined));
  return { client, id: res.body.id as string };
}

describe("about you (private details)", () => {
  it("starts empty with safe defaults, and saves only what the person sends", async () => {
    const a = await person("Details Owner");
    const first = await a.client.call("GET", "/people/me/details");
    expect(first.status).toBe(200);
    expect(first.body.details).toEqual({
      country: null,
      city: null,
      birthYear: null,
      gender: null,
      language: null,
      timeZone: null,
      suggestions: true,
      partners: false,
      promptDismissed: false,
    });
    // Suggestions are offered, never saved by themselves.
    expect(first.body.suggested).toHaveProperty("country");

    const saved = await a.client.call("PUT", "/people/me/details", {
      country: "JO",
      city: "Amman",
      birthYear: 1995,
      timeZone: "Asia/Amman",
      language: "ar",
    });
    expect(saved.status).toBe(200);
    expect(saved.body.details).toMatchObject({ country: "JO", city: "Amman", birthYear: 1995, gender: null });

    // A later change keeps what it doesn't mention; null clears one item.
    const changed = await a.client.call("PUT", "/people/me/details", { gender: "unsaid", city: null });
    expect(changed.body.details).toMatchObject({
      country: "JO",
      city: null,
      birthYear: 1995,
      gender: "unsaid",
    });
  });

  it("keeps partner sharing off unless switched on, and remembers Skip", async () => {
    const a = await person("Privacy Person");
    const res = await a.client.call("PUT", "/people/me/details", {
      suggestions: false,
      promptDismissed: true,
    });
    expect(res.body.details).toMatchObject({ suggestions: false, partners: false, promptDismissed: true });
  });

  it("rejects wrong values", async () => {
    const a = await person("Wrong Values");
    const young = new Date().getUTCFullYear() - 5;
    for (const body of [
      { country: "Jordan" },
      { birthYear: young },
      { birthYear: 1800 },
      { gender: "x" },
      { timeZone: "Mars/Base" },
    ]) {
      expect((await a.client.call("PUT", "/people/me/details", body)).status).toBe(400);
    }
  });

  it("is private: never part of the public profile", async () => {
    const a = await person("Private A");
    const b = await person("Viewer B");
    await a.client.call("PUT", "/people/me/details", { country: "JO", city: "Irbid", birthYear: 1990 });
    const seen = await b.client.call("GET", `/people/id/${a.id}`);
    expect(JSON.stringify(seen.body)).not.toMatch(/Irbid|1990|birth|city/i);
  });
});
