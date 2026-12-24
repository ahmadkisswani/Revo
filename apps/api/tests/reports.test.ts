import { describe, expect, it } from "vitest";
import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from "@revo/contracts";
import { BASE, Client, eventually, uniqueEmail } from "./helpers";

async function person(name: string, email = uniqueEmail()) {
  let client = new Client();
  const res = await client.call("POST", "/auth/sign-up", {
    displayName: name,
    email,
    password: "correct-horse-battery",
  });
  if (res.status !== 201) {
    client = new Client();
    await client.call("POST", "/auth/sign-in", { email, password: "correct-horse-battery" });
  }
  const id = ((await client.call("GET", "/auth/session")).body as { id: string }).id;
  await eventually(async () => ((await client.call("GET", "/people/me")).status === 200 ? true : undefined));
  return { client, id };
}

async function post(client: Client, body: string) {
  const form = new FormData();
  form.set("body", body);
  const res = await fetch(`${BASE}/posts`, {
    method: "POST",
    headers: { Cookie: client.cookie, [CLIENT_HEADER]: CLIENT_HEADER_VALUE },
    body: form,
  });
  return ((await res.json()) as { id: string }).id;
}

interface Queue {
  reports: {
    kind: string;
    targetId: string;
    count: number;
    reasons: string[];
    ownerId: string;
    ownerName: string;
  }[];
  appeals: { id: string; accountId: string; text: string }[];
}

describe("reports and appeals", () => {
  it("lets people report, and an admin remove what was reported", async () => {
    const owner = await person("Rami Haddad");
    const a = await person("Lina");
    const b = await person("Omar");
    const admin = await person("Admin", "admin@test.revo");
    const postId = await post(owner.client, "Selling cheap parts, DM me");

    // Nobody but an admin sees the queue; you can't report yourself.
    expect((await a.client.call("GET", "/admin/reports")).status).toBe(404);
    expect(
      (await owner.client.call("POST", "/reports", { kind: "post", targetId: postId, reason: "spam" }))
        .status,
    ).toBe(409);
    expect(
      (await a.client.call("POST", "/reports", { kind: "post", targetId: "nope", reason: "spam" })).status,
    ).toBe(404);

    expect(
      (await a.client.call("POST", "/reports", { kind: "post", targetId: postId, reason: "spam" })).status,
    ).toBe(204);
    // Reporting twice counts once.
    expect(
      (await a.client.call("POST", "/reports", { kind: "post", targetId: postId, reason: "spam" })).status,
    ).toBe(204);
    expect(
      (
        await b.client.call("POST", "/reports", {
          kind: "post",
          targetId: postId,
          reason: "scam",
          note: "fake",
        })
      ).status,
    ).toBe(204);

    const queue = (await admin.client.call("GET", "/admin/reports")).body as Queue;
    const item = queue.reports.find((r) => r.targetId === postId);
    expect(item).toMatchObject({ kind: "post", count: 2, ownerId: owner.id, ownerName: "Rami Haddad" });
    expect(item?.reasons.sort()).toEqual(["scam", "spam"]);

    expect(
      (
        await admin.client.call("POST", "/admin/reports/decide", {
          kind: "post",
          targetId: postId,
          action: "remove",
        })
      ).status,
    ).toBe(204);
    expect((await a.client.call("GET", `/posts/${postId}`)).status).toBe(404);
    const after = (await admin.client.call("GET", "/admin/reports")).body as Queue;
    expect(after.reports.some((r) => r.targetId === postId)).toBe(false);
  });

  it("lets a suspended person appeal once, and an admin lift the suspension", async () => {
    const user = await person("Yousef");
    const admin = await person("Admin", "admin@test.revo");
    // Not suspended: nothing to appeal.
    expect((await user.client.call("POST", "/appeals", { text: "I did nothing wrong at all" })).status).toBe(
      409,
    );

    expect((await admin.client.call("POST", "/admin/suspend", { accountId: user.id, days: 3 })).status).toBe(
      204,
    );
    expect((await user.client.call("POST", "/posts", { body: "hello" })).status).toBe(403);
    expect((await user.client.call("POST", "/appeals", { text: "short" })).status).toBe(400);
    expect(
      (await user.client.call("POST", "/appeals", { text: "It was a joke between friends, sorry" })).status,
    ).toBe(204);
    expect(
      (await user.client.call("POST", "/appeals", { text: "Please look again at my account" })).status,
    ).toBe(409);
    expect((await user.client.call("GET", "/appeals/mine")).body).toMatchObject({
      appeal: { status: "open" },
    });

    const queue = (await admin.client.call("GET", "/admin/reports")).body as Queue;
    const appeal = queue.appeals.find((x) => x.accountId === user.id);
    expect(appeal?.text).toContain("joke");
    expect((await admin.client.call("POST", `/admin/appeals/${appeal?.id}`, { accept: true })).status).toBe(
      204,
    );
    expect((await user.client.call("GET", "/auth/session")).body).toMatchObject({ suspendedUntil: null });
    expect((await user.client.call("GET", "/appeals/mine")).body).toMatchObject({
      appeal: { status: "accepted" },
    });
  });
});

describe("reporting a post with no text", () => {
  const PNG = Uint8Array.from(
    atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="),
    (char) => char.charCodeAt(0),
  );

  it("works for a photo-only post (its text is empty)", async () => {
    const owner = await person("Photo Only");
    const reporter = await person("Reporter Two");
    const form = new FormData();
    form.set("photos", new Blob([PNG], { type: "image/png" }), "car.png");
    const res = await fetch(`${BASE}/posts`, {
      method: "POST",
      headers: { Cookie: owner.client.cookie, [CLIENT_HEADER]: CLIENT_HEADER_VALUE },
      body: form,
    });
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    const report = await reporter.client.call("POST", "/reports", {
      kind: "post",
      targetId: id,
      reason: "sexual",
    });
    expect(report.status).toBe(204);
  });
});
