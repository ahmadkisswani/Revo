import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from "@revo/contracts";
import { describe, expect, it } from "vitest";
import { BASE, Client, eventually, uniqueEmail } from "./helpers";

async function driver(name: string) {
  const client = new Client();
  const res = await client.call("POST", "/auth/sign-up", {
    displayName: name,
    email: uniqueEmail(),
    password: "correct-horse-battery",
  });
  return { client, id: (res.body as { id: string }).id };
}

async function post(client: Client, body: string, carId?: string) {
  const form = new FormData();
  form.set("body", body);
  if (carId) form.set("carId", carId);
  const response = await fetch(`${BASE}/posts`, {
    method: "POST",
    headers: { Cookie: client.cookie, [CLIENT_HEADER]: CLIENT_HEADER_VALUE },
    body: form,
  });
  return ((await response.json()) as { id: string }).id;
}

describe("time on screen (views)", () => {
  it("refuses more than 100 views or a bad time", async () => {
    const { client } = await driver("Hana");
    const many = Array.from({ length: 101 }, (_, i) => ({ postId: `p${i}`, ms: 3000 }));
    expect((await client.call("POST", "/foryou/views", { views: many })).status).toBe(400);
    expect((await client.call("POST", "/foryou/views", { views: [{ postId: "x", ms: -1 }] })).status).toBe(
      400,
    );
  });

  it("accepts views, ignoring posts that don't exist", async () => {
    const { client } = await driver("Hana");
    const author = await driver("Basel");
    const id = await post(author.client, "Fresh clay bar and wax today");
    const res = await client.call("POST", "/foryou/views", {
      views: [
        { postId: id, ms: 4000 },
        { postId: "no-such-post", ms: 9000 },
      ],
    });
    expect(res.status).toBe(204);
  });
});

describe("your interests", () => {
  it("learns the car from a liked post, and Reset forgets it", async () => {
    const author = await driver("Laith");
    const car = (
      await author.client.call("POST", "/garage/cars", { make: "Toyota", model: "Supra", year: 1998 })
    ).body as { id: string };
    const id = await post(author.client, "2JZ on the dyno", car.id);
    const { client } = await driver("Maya");
    await client.call("PUT", `/posts/${id}/like`);

    const learned = await eventually(async () => {
      const res = await client.call("GET", "/foryou/interests");
      const tags = (res.body as { interests: string[] }).interests;
      return tags.includes("toyota supra") ? tags : undefined;
    });
    expect(learned).toContain("toyota");

    expect((await client.call("DELETE", "/foryou/interests")).status).toBe(204);
    expect((await client.call("GET", "/foryou/interests")).body).toEqual({ interests: [] });
  });
});
