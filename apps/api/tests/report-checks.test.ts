import { describe, expect, it } from "vitest";
import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from "@revo/contracts";
import { BASE, Client, eventually, uniqueEmail } from "./helpers";

// The fake moderation model (global-setup) flags "TESTHARASS" as harassment and
// "TESTVIOLENT" as plain violence. Neither blocks posting; both can matter once reported.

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
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

interface Queue {
  reports: { kind: string; targetId: string; ai: { verdict: string; flags: string[] } | null }[];
}

describe("AI checks reports (ADR 0046)", () => {
  it("removes what the model confirms, leaves the rest for an admin with the AI's note", async () => {
    const owner = await person("Bad Poster");
    const reporter = await person("Reporter");
    const admin = await person("Admin", "admin@test.revo");

    const rude = await post(owner.client, "you are a TESTHARASS loser");
    const crash = await post(owner.client, "Track day crash, TESTVIOLENT but everyone is fine");
    const clean = await post(owner.client, "Selling cheap parts, DM me");
    for (const [targetId, reason] of [
      [rude, "harassment"],
      [crash, "other"],
      [clean, "spam"],
    ])
      expect(
        (await reporter.client.call("POST", "/reports", { kind: "post", targetId, reason })).status,
      ).toBe(204);

    // Only admins can run the job by hand; the nightly-style job runs every few minutes too.
    expect((await reporter.client.call("POST", "/admin/reports/check")).status).toBe(404);
    const run = await admin.client.call("POST", "/admin/reports/check");
    expect(run.status).toBe(200);
    expect((run.body as { removed: number }).removed).toBeGreaterThanOrEqual(1);

    // Harassment reported as harassment, and the model agrees: taken down, report closed.
    expect((await reporter.client.call("GET", `/posts/${rude}`)).status).toBe(404);
    const queue = (await admin.client.call("GET", "/admin/reports")).body as Queue;
    const mine = queue.reports.filter((r) => [rude, crash, clean].includes(r.targetId));
    expect(mine.map((r) => r.targetId).sort()).toEqual([crash, clean].sort());
    // Flagged, but not for what was reported and not serious: stays for an admin, with the flags.
    expect(mine.find((r) => r.targetId === crash)?.ai).toEqual({ verdict: "flagged", flags: ["violence"] });
    // Spam can't be judged by the model: it says it found no problem, an admin still decides.
    expect(mine.find((r) => r.targetId === clean)?.ai).toEqual({ verdict: "clean", flags: [] });
    expect((await reporter.client.call("GET", `/posts/${crash}`)).status).toBe(200);
  });
});
