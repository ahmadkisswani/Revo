import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from "@revo/contracts";
import { describe, expect, it } from "vitest";
import { BASE, Client, uniqueEmail } from "./helpers";

async function driver(name = "Omar Saleh") {
  const client = new Client();
  const res = await client.call("POST", "/auth/sign-up", {
    displayName: name,
    email: uniqueEmail(),
    password: "correct-horse-battery",
  });
  return { client, account: res.body };
}

const e46 = { make: "BMW", model: "330i", year: 2003, nickname: "The silver one" };

// Smallest valid PNG (1x1 pixel).
const PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="),
  (char) => char.charCodeAt(0),
);

async function upload(client: Client, carId: string, body: Uint8Array, type = "image/png") {
  return fetch(`${BASE}/garage/cars/${carId}/photo`, {
    method: "PUT",
    headers: { Cookie: client.cookie, [CLIENT_HEADER]: CLIENT_HEADER_VALUE, "Content-Type": type },
    body,
  });
}

describe("my garage", () => {
  it("adds a car and lists it, newest first", async () => {
    const { client, account } = await driver();

    const first = await client.call("POST", "/garage/cars", { make: "Toyota", model: "Corolla", year: 2015 });
    const second = await client.call("POST", "/garage/cars", e46);

    expect(first.status).toBe(201);
    expect(second.body).toMatchObject({ ...e46, ownerId: account.id, photoUrl: null });

    const mine = await client.call("GET", "/garage/me");
    expect(mine.body.map((car: { model: string }) => car.model)).toEqual(["330i", "Corolla"]);
  });

  it("explains invalid car details field by field", async () => {
    const { client } = await driver();

    const res = await client.call("POST", "/garage/cars", { make: "", model: "", year: 1800 });

    expect(res.status).toBe(400);
    expect(res.body.fields).toEqual({
      make: "car.make.required",
      model: "car.model.required",
      year: "car.year.invalid",
    });
  });

  it("holds up to five cars", async () => {
    const { client } = await driver();
    for (let i = 0; i < 5; i++) {
      expect((await client.call("POST", "/garage/cars", { ...e46, year: 2000 + i })).status).toBe(201);
    }

    const sixth = await client.call("POST", "/garage/cars", e46);

    expect(sixth.status).toBe(409);
    expect(sixth.body.fields.garage).toBe("garage.full");
  });

  it("lets only the owner change or remove a car", async () => {
    const owner = await driver();
    const stranger = await driver("Sara");
    const car = (await owner.client.call("POST", "/garage/cars", e46)).body;

    expect((await stranger.client.call("PATCH", `/garage/cars/${car.id}`, { year: 2004 })).status).toBe(404);
    expect((await stranger.client.call("DELETE", `/garage/cars/${car.id}`)).status).toBe(404);

    const edited = await owner.client.call("PATCH", `/garage/cars/${car.id}`, { nickname: "Silver" });
    expect(edited.body).toMatchObject({ nickname: "Silver", model: "330i" });

    expect((await owner.client.call("DELETE", `/garage/cars/${car.id}`)).status).toBe(204);
    expect((await owner.client.call("GET", `/garage/cars/${car.id}`)).status).toBe(404);
  });

  it("shows another person's garage", async () => {
    const owner = await driver();
    await owner.client.call("POST", "/garage/cars", e46);
    const viewer = await driver("Nour");

    const res = await viewer.client.call("GET", `/garage/people/${owner.account.id}`);

    expect(res.body).toHaveLength(1);
  });

  it("needs a session", async () => {
    expect((await new Client().call("GET", "/garage/me")).status).toBe(401);
  });
});

describe("car photos", () => {
  it("stores a real image and serves it with long caching", async () => {
    const { client } = await driver();
    const car = (await client.call("POST", "/garage/cars", e46)).body;

    const res = await upload(client, car.id, PNG);
    const updated = (await res.json()) as { photoUrl: string };

    expect(res.status).toBe(200);
    expect(updated.photoUrl).toMatch(/^\/api\/v1\/photos\/[0-9a-f-]{36}$/);

    const photo = await fetch(`${BASE.replace("/api/v1", "")}${updated.photoUrl}`);
    expect(photo.status).toBe(200);
    // A re-made copy, never the original upload (see the photos tests).
    expect(photo.headers.get("content-type")).toBe("image/webp");
    expect(photo.headers.get("cache-control")).toContain("immutable");
  });

  it("refuses files that are not images, whatever they claim to be", async () => {
    const { client } = await driver();
    const car = (await client.call("POST", "/garage/cars", e46)).body;

    const res = await upload(client, car.id, new TextEncoder().encode("<svg onload=alert(1)>"), "image/png");

    expect(res.status).toBe(400);
    expect(((await res.json()) as { fields: Record<string, string> }).fields.photo).toBe("photo.type");
  });

  it("does not let strangers change someone's photo", async () => {
    const owner = await driver();
    const stranger = await driver("Sara");
    const car = (await owner.client.call("POST", "/garage/cars", e46)).body;

    expect((await upload(stranger.client, car.id, PNG)).status).toBe(404);
  });
});

describe("VIN lookup", () => {
  it("rejects a malformed VIN before calling anyone", async () => {
    const { client } = await driver();
    const res = await client.call("GET", "/garage/vin/NOT-A-VIN");
    expect(res.status).toBe(400);
    expect(res.body.fields.vin).toBe("vin.invalid");
  });
});
