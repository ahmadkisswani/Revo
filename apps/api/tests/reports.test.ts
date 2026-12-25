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

interface Log {
  decisions: {
    id: string;
    source: string;
    kind: string;
    targetId: string;
    rule: string;
    by: string;
    ownerId: string;
  }[];
}

describe("reports and appeals", () => {
  it("lets people report; only the super admin can take something down by hand (emergency)", async () => {
    const owner = await person("Rami Haddad");
    const a = await person("Lina");
    const b = await person("Omar");
    const admin = await person("Admin", "admin@test.revo");
    const postId = await post(owner.client, "Selling cheap parts, DM me");

    // Nobody but an admin sees the log; you can't report yourself.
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
    // Written in the log like the AI's decisions.
    const log = (await admin.client.call("GET", "/admin/reports")).body as Log;
    expect(log.decisions.find((d) => d.targetId === postId)).toMatchObject({
      source: "admin",
      rule: "E1-manual",
      by: admin.id,
      ownerId: owner.id,
    });
  });

  it("lets a suspended person appeal once; the super admin's own suspension is theirs to undo", async () => {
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
    // The AI leaves an appeal against the super admin's own suspension alone.
    await admin.client.call("POST", "/admin/reports/check");
    expect((await user.client.call("GET", "/appeals/mine")).body).toMatchObject({
      appeal: { status: "open" },
    });

    const log = (await admin.client.call("GET", "/admin/reports")).body as Log;
    const suspension = log.decisions.find((d) => d.source === "admin" && d.targetId === user.id);
    expect(suspension).toMatchObject({ rule: "E2-manual" });
    expect((await admin.client.call("POST", `/admin/decisions/${suspension?.id}/undo`)).status).toBe(204);
    expect((await user.client.call("GET", "/auth/session")).body).toMatchObject({ suspendedUntil: null });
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
