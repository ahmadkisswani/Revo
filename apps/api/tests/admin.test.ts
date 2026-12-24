import { describe, expect, it } from "vitest";
import type { AdminOverview } from "@revo/contracts";
import { Client, eventually, uniqueEmail } from "./helpers";

async function signUp(email: string) {
  const client = new Client();
  await client.call("POST", "/auth/sign-up", {
    displayName: "Someone",
    email,
    password: "correct-horse-battery",
  });
  return client;
}

describe("admin dashboard", () => {
  it("is hidden from everyone who isn't an admin", async () => {
    const client = await signUp(uniqueEmail());
    expect((await client.call("GET", "/admin/overview")).status).toBe(404);
    expect((await client.call("GET", "/auth/session")).body).toMatchObject({ isAdmin: false });
    expect((await new Client().call("GET", "/admin/overview")).status).toBe(401);
  });

  it("counts someone as active on the day they sign up or sign in, not only the next day", async () => {
    const email = `admin+${Date.now()}@test.revo`.replace(/\+\d+/, "");
    let admin = await signUp(email);
    if ((await admin.call("GET", "/auth/session")).status !== 200) {
      admin = new Client();
      await admin.call("POST", "/auth/sign-in", { email, password: "correct-horse-battery" });
    }
    const before = ((await admin.call("GET", "/admin/overview")).body as { users: { today: number } }).users
      .today;
    // A brand-new person uses the app once.
    const someone = await signUp(uniqueEmail());
    await someone.call("GET", "/people/me");
    await eventually(async () => {
      const today = ((await admin.call("GET", "/admin/overview")).body as { users: { today: number } }).users
        .today;
      return today > before ? true : undefined;
    });
  });

  it("shows the admin users, activity, content and health", async () => {
    const email = `admin+${Date.now()}@test.revo`.replace(/\+\d+/, "");
    let admin = await signUp(email);
    // The address may already exist from an earlier test run: sign in instead.
    if ((await admin.call("GET", "/auth/session")).status !== 200) {
      admin = new Client();
      await admin.call("POST", "/auth/sign-in", { email, password: "correct-horse-battery" });
    }
    expect((await admin.call("GET", "/auth/session")).body).toMatchObject({ isAdmin: true });
    const res = await admin.call("GET", "/admin/overview");
    expect(res.status).toBe(200);
    const body = res.body as {
      users: { total: number };
      countries: unknown[];
      content: { posts: unknown[] };
      health: unknown[];
    };
    expect(body.users.total).toBeGreaterThan(0);
    expect(Array.isArray(body.countries)).toBe(true);
    expect(Array.isArray(body.content.posts)).toBe(true);
    expect(Array.isArray(body.health)).toBe(true);
    const sizes = (res.body as { databases: { name: string; bytes: number }[] }).databases;
    expect(sizes.map((d) => d.name)).toEqual(["auth", "people", "garage", "market", "posts", "analytics"]);
  });

  it("sends the worked-out numbers so apps only draw them (ADR 0052)", async () => {
    const email = `admin+${Date.now()}@test.revo`.replace(/\+\d+/, "");
    let admin = await signUp(email);
    if ((await admin.call("GET", "/auth/session")).status !== 200) {
      admin = new Client();
      await admin.call("POST", "/auth/sign-in", { email, password: "correct-horse-battery" });
    }
    const body = (await admin.call("GET", "/admin/overview")).body as AdminOverview;
    const a = body.analysis;
    for (const s of [a.signUps, a.active, a.posts, a.likes, a.comments, a.listings, a.messages]) {
      expect(s.days).toHaveLength(30);
      expect(s.total).toBe(s.days.reduce((t, d) => t + d.n, 0));
      expect(s.dailyAverage).toBe(Math.round(s.total / 30));
    }
    // The sign-ups chart adds up to what the raw series says for the same 30 days.
    expect(a.signUps.total).toBe(body.users.signUps.reduce((t, d) => t + d.n, 0));
    expect(a.countries.rows.map((r) => r.name)).toEqual(body.countries.map((r) => r.name));
    expect(a.countries.top.length).toBeLessThanOrEqual(6);
    for (const row of a.countries.rows) expect(row.share).toBeLessThanOrEqual(100);
    expect(a.stickiness).toBe(
      body.users.month > 0 ? Math.round((body.users.today / body.users.month) * 100) : 0,
    );
    expect(a.health.requests).toBe(body.health.reduce((t, h) => t + h.requests, 0));
    expect(a.health.errors).toBe(body.health.reduce((t, h) => t + h.errors, 0));
    expect(a.storage.biggestBytes).toBe(Math.max(0, ...body.databases.map((d) => d.bytes)));
    expect(a.storage.nearFull).toBe(a.storage.biggestBytes > 8e9);
    expect(Object.keys(a.ratios).sort()).toEqual(["commentsPerPost", "likesPerPost", "postsPerActive"]);
  });
});
