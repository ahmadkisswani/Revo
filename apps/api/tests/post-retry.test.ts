import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from "@revo/contracts";
import { describe, expect, it } from "vitest";
import { BASE, Client, uniqueEmail } from "./helpers";

async function driver(name: string): Promise<Client> {
  const client = new Client();
  await client.call("POST", "/auth/sign-up", {
    displayName: name,
    email: uniqueEmail(),
    password: "correct-horse-battery",
  });
  return client;
}

const PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="),
  (char) => char.charCodeAt(0),
);

/** The app's multipart post, with a retry key. */
async function post(client: Client, body: string, key?: string, photos = 0) {
  const form = new FormData();
  form.set("body", body);
  for (let i = 0; i < photos; i++) form.append("photos", new Blob([PNG], { type: "image/png" }), `p${i}.png`);
  const response = await fetch(`${BASE}/posts`, {
    method: "POST",
    headers: {
      Cookie: client.cookie,
      [CLIENT_HEADER]: CLIENT_HEADER_VALUE,
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: form,
  });
  return { status: response.status, body: (await response.json()) as any }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

async function myPosts(client: Client) {
  const me = (await client.call("GET", "/auth/session")).body as { id: string };
  return (await client.call("GET", `/posts/people/${me.id}`)).body.items as {
    id: string;
    body: string;
  }[];
}

const newKey = () => crypto.randomUUID();

describe("Idempotency-Key on new posts (ADR 0078)", () => {
  it("a retry with the same key returns the first post, with photos, and makes no second one", async () => {
    const client = await driver("Rana");
    const key = newKey();
    const first = await post(client, "Retry me", key, 1);
    const again = await post(client, "Retry me", key, 1);

    expect(first.status).toBe(201);
    expect(again.status).toBe(201);
    expect(again.body.id).toBe(first.body.id);
    expect(again.body.photoUrls).toEqual(first.body.photoUrls);
    expect((await myPosts(client)).filter((p) => p.body === "Retry me")).toHaveLength(1);
  });

  it("two requests with one key at the same time end with one post", async () => {
    const client = await driver("Sami");
    const key = newKey();
    const answers = await Promise.all([1, 2, 3].map(() => post(client, "At once", key, 1)));

    expect(answers.map((a) => a.status)).toEqual([201, 201, 201]);
    expect(new Set(answers.map((a) => a.body.id)).size).toBe(1);
    expect((await myPosts(client)).filter((p) => p.body === "At once")).toHaveLength(1);
  });

  it("another key, no key, or another person's same key make new posts", async () => {
    const one = await driver("Tala");
    const two = await driver("Yazan");
    const key = newKey();
    const a = await post(one, "Mine", key);
    const b = await post(one, "Mine", newKey());
    const c = await post(one, "Mine");
    const d = await post(two, "Mine", key);

    expect(new Set([a.body.id, b.body.id, c.body.id, d.body.id]).size).toBe(4);
  });

  it("a bad key is refused", async () => {
    const client = await driver("Zaid");
    const res = await post(client, "Hello", "bad key!");
    expect(res.status).toBe(400);
    expect(res.body.fields).toEqual({ idempotencyKey: "idempotency.invalid" });
  });
});
