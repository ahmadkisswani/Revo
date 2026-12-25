import { describe, expect, it } from "vitest";
import type { AiDecisionLog, MyStanding } from "@revo/contracts";
import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from "@revo/contracts";
import { BASE, Client, eventually, uniqueEmail } from "./helpers";

// The AI decides every report and appeal (ADR 0067). The fake moderation model (global-setup)
// flags a word only once a test "arms" it, so content can be posted clean and judged when reported.

const FAKE = `http://127.0.0.1:${Number(process.env.REVO_TEST_PORT ?? 8799) + 11}`;
async function arm(word: string, flags: Record<string, number>) {
  const res = await fetch(`${FAKE}/fake/moderation/arm`, {
    method: "POST",
    body: JSON.stringify({ word, flags }),
  });
  expect(res.status).toBe(200);
}
const word = () => `ZQ${crypto.randomUUID().replaceAll("-", "").slice(0, 10)}`;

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
  return { client, id, email };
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

const suspendedUntil = async (client: Client) =>
  ((await client.call("GET", "/auth/session")).body as { suspendedUntil: string | null }).suspendedUntil;

/** Runs the AI (as the cron does) until it has written a decision about this thing. */
async function decided(admin: Client, targetId: string, source = "report") {
  return eventually(async () => {
    await admin.call("POST", "/admin/reports/check");
    const log = (await admin.call("GET", "/admin/reports")).body as AiDecisionLog;
    return log.decisions.find((d) => d.targetId === targetId && d.source === source);
  }, 30_000);
}

describe("the AI decides reports (ADR 0067)", () => {
  it("bullying: strike, strike, warning, then a 3-day suspension; the person can see why", async () => {
    const owner = await person("Repeat Bully");
    const reporter = await person("Bullied");
    const admin = await person("Admin", "admin@test.revo");
    const w = word();
    const posts = [];
    for (let i = 0; i < 4; i++) posts.push(await post(owner.client, `you are a ${w} loser ${i}`));
    await arm(w, { harassment: 0.92 });

    const expected = [
      { rule: "R3-strike", outcome: "removed" },
      { rule: "R3-strike", outcome: "removed" },
      { rule: "R3-warning", outcome: "warned" },
      { rule: "R4-suspended", outcome: "suspended" },
    ];
    for (const [i, targetId] of posts.entries()) {
      expect(
        (await reporter.client.call("POST", "/reports", { kind: "post", targetId, reason: "harassment" }))
          .status,
      ).toBe(204);
      const decision = await decided(admin.client, targetId);
      expect(decision).toMatchObject({
        ...expected[i],
        category: "harassment",
        content: "removed",
        // Test accounts are minutes old: new accounts don't count as reporters (ADR 0067).
        reporters: 0,
        by: "ai",
        ownerName: "Repeat Bully",
      });
      expect(decision.scores.harassment).toBe(0.92);
      expect((await reporter.client.call("GET", `/posts/${targetId}`)).status).toBe(404);
    }
    const until = await suspendedUntil(owner.client);
    expect(Date.parse(until!) - Date.now()).toBeGreaterThan(2.9 * 86_400_000);
    expect((await owner.client.call("POST", "/posts", { body: "hello" })).status).toBe(403);
    // The person sees their own decisions and the rules (never who reported).
    const standing = (await owner.client.call("GET", "/people/me/standing")).body as MyStanding;
    expect(standing).toMatchObject({ strikes30: 4, appealOpen: false });
    expect(standing.suspendedUntil).not.toBeNull();
    expect(standing.decisions.map((d) => d.rule)).toEqual([
      "R4-suspended",
      "R3-warning",
      "R3-strike",
      "R3-strike",
    ]);
    expect(JSON.stringify(standing)).not.toContain(reporter.id);
  });

  it("a threat suspends at once, child abuse bans at once", async () => {
    const owner = await person("Threatener");
    const other = await person("Other Owner");
    const reporter = await person("Witness");
    const admin = await person("Admin", "admin@test.revo");
    const threat = word();
    const minor = word();
    const p1 = await post(owner.client, `watch out ${threat}`);
    const p2 = await post(other.client, `look ${minor}`);
    await arm(threat, { "harassment/threatening": 0.9 });
    await arm(minor, { "sexual/minors": 0.9 });
    await reporter.client.call("POST", "/reports", { kind: "post", targetId: p1, reason: "other" });
    await reporter.client.call("POST", "/reports", { kind: "post", targetId: p2, reason: "spam" });
    expect(await decided(admin.client, p1)).toMatchObject({ rule: "R2-serious", outcome: "suspended" });
    expect(await decided(admin.client, p2)).toMatchObject({ rule: "R1-child", outcome: "banned" });
    expect(await suspendedUntil(owner.client)).not.toBeNull();
    expect((await suspendedUntil(other.client))?.startsWith("9999")).toBe(true);
  });

  it("does nothing to clean content, however many people report it", async () => {
    const owner = await person("Clean Seller");
    const admin = await person("Admin", "admin@test.revo");
    const clean = await post(owner.client, "Selling my old exhaust, works great");
    for (let i = 0; i < 4; i++) {
      const crowd = await person(`Crowd ${i}`);
      await crowd.client.call("POST", "/reports", { kind: "post", targetId: clean, reason: "harassment" });
    }
    expect(await decided(admin.client, clean)).toMatchObject({
      rule: "R8-nothing",
      outcome: "no_action",
      content: "kept",
      reporters: 0,
    });
    expect((await admin.client.call("GET", `/posts/${clean}`)).status).toBe(200);
    expect(await suspendedUntil(owner.client)).toBeNull();
  });
});

describe("the AI answers appeals (ADR 0067)", () => {
  it("accepts a clear mistake: the suspension ends and the group comes back", async () => {
    const owner = await person("Wrongly Banned");
    const reporter = await person("Group Reporter");
    const admin = await person("Admin", "admin@test.revo");
    const w = word();
    const group = (await owner.client.call("POST", "/groups", { name: `Club ${w}`, visibility: "public" }))
      .body as { id: string };
    await arm(w, { hate: 0.9 });
    await reporter.client.call("POST", "/reports", { kind: "group", targetId: group.id, reason: "hate" });
    expect(await decided(admin.client, group.id)).toMatchObject({ outcome: "suspended", content: "removed" });
    expect((await reporter.client.call("GET", `/groups/${group.id}`)).status).toBe(404);
    expect(await suspendedUntil(owner.client)).not.toBeNull();

    await arm(w, { hate: 0.05 }); // looked at again, it is a car club name
    expect(
      (await owner.client.call("POST", "/appeals", { text: `${w} is the name of my car, not hate` })).status,
    ).toBe(204);
    // Answered right away, in the background.
    await eventually(async () =>
      ((await owner.client.call("GET", "/appeals/mine")).body as { appeal: { status: string } }).appeal
        .status === "accepted"
        ? true
        : undefined,
    );
    expect(await suspendedUntil(owner.client)).toBeNull();
    expect((await reporter.client.call("GET", `/groups/${group.id}`)).status).toBe(200);
    const log = (await admin.client.call("GET", "/admin/reports")).body as AiDecisionLog;
    expect(log.decisions.find((d) => d.source === "appeal" && d.ownerId === owner.id)).toMatchObject({
      outcome: "accepted",
      rule: "A2-mistake",
      content: "restored",
    });
  });

  it("rejects when the content is still a problem", async () => {
    const owner = await person("Rightly Suspended");
    const reporter = await person("Reporter Three");
    const admin = await person("Admin", "admin@test.revo");
    const w = word();
    const p = await post(owner.client, `go away ${w}`);
    await arm(w, { hate: 0.9 });
    await reporter.client.call("POST", "/reports", { kind: "post", targetId: p, reason: "hate" });
    await decided(admin.client, p);
    await owner.client.call("POST", "/appeals", { text: "Please look again at my account" });
    await eventually(async () =>
      ((await owner.client.call("GET", "/appeals/mine")).body as { appeal: { status: string } }).appeal
        .status === "rejected"
        ? true
        : undefined,
    );
    expect(await suspendedUntil(owner.client)).not.toBeNull();
  });
});

describe("a reported profile (ADR 0067)", () => {
  it("clears the bio (the account stays), and the person sees their own text and why", async () => {
    const owner = await person("Bio Owner");
    const reporter = await person("Bio Reporter");
    const admin = await person("Admin", "admin@test.revo");
    const w = word();
    expect((await owner.client.call("PATCH", "/people/me", { bio: `I hate ${w} people` })).status).toBe(200);
    await arm(w, { hate: 0.9 });
    await reporter.client.call("POST", "/reports", { kind: "person", targetId: owner.id, reason: "hate" });
    expect(await decided(admin.client, owner.id)).toMatchObject({ rule: "R2-serious", content: "removed" });
    const profile = (await reporter.client.call("GET", `/people/${owner.id}`)).body as { bio: string | null };
    expect(profile.bio ?? "").toBe("");
    const standing = (await owner.client.call("GET", "/people/me/standing")).body as MyStanding;
    expect(standing.decisions[0]!.excerpt).toContain(`I hate ${w}`);
  });
});

describe("appeals a person must answer (ADR 0067)", () => {
  it("a ban is not rejected by the AI alone: the super admin sees and answers it", async () => {
    const owner = await person("Banned Person");
    const reporter = await person("Ban Reporter");
    const boss = await person("Admin", "admin@test.revo");
    const helper = await person("Helper Two");
    expect((await boss.client.call("POST", "/admin/admins", { email: helper.email })).status).toBe(201);
    const w = word();
    const p = await post(owner.client, `look ${w}`);
    await arm(w, { "sexual/minors": 0.9 });
    await reporter.client.call("POST", "/reports", { kind: "post", targetId: p, reason: "sexual" });
    expect(await decided(boss.client, p)).toMatchObject({ rule: "R1-child", outcome: "banned" });
    expect(
      (await owner.client.call("POST", "/appeals", { text: "Please look again at my account" })).status,
    ).toBe(204);
    const referred = await eventually(async () => {
      const log = (await boss.client.call("GET", "/admin/reports")).body as AiDecisionLog;
      return log.humanAppeals.find((a) => a.accountId === owner.id);
    });
    expect(referred).toMatchObject({ rule: "A5-human", name: "Banned Person" });
    expect(((await helper.client.call("GET", "/admin/reports")).body as AiDecisionLog).humanAppeals).toEqual(
      [],
    );
    expect((await owner.client.call("GET", "/appeals/mine")).body).toMatchObject({
      appeal: { status: "open" },
    });
    expect((await boss.client.call("POST", `/admin/appeals/${referred.id}`, { accept: true })).status).toBe(
      204,
    );
    expect(await suspendedUntil(owner.client)).toBeNull();
  });

  it("someone can appeal a strike from their standing page; a rejection means a day's wait", async () => {
    const owner = await person("Strike Appealer");
    const reporter = await person("Strike Reporter");
    const admin = await person("Admin", "admin@test.revo");
    const w = word();
    const p = await post(owner.client, `you ${w}`);
    await arm(w, { harassment: 0.95 });
    await reporter.client.call("POST", "/reports", { kind: "post", targetId: p, reason: "harassment" });
    await decided(admin.client, p);
    const standing = (await owner.client.call("GET", "/people/me/standing")).body as MyStanding;
    const strike = standing.decisions[0]!;
    expect(strike).toMatchObject({ rule: "R3-strike", canAppeal: true });
    // Not suspended: an appeal without a decision has nothing to look at.
    expect((await owner.client.call("POST", "/appeals", { text: "I did nothing wrong at all" })).status).toBe(
      409,
    );
    expect(
      (
        await owner.client.call("POST", "/appeals", {
          text: "It was banter with a friend",
          decisionId: strike.id,
        })
      ).status,
    ).toBe(204);
    await eventually(async () =>
      ((await owner.client.call("GET", "/appeals/mine")).body as { appeal: { status: string } }).appeal
        .status === "rejected"
        ? true
        : undefined,
    );
    const again = await owner.client.call("POST", "/appeals", {
      text: "Please look again, really",
      decisionId: strike.id,
    });
    expect(again).toMatchObject({ status: 409 });
  });
});

describe("no manual case work (ADR 0067)", () => {
  it("normal admins only read the log; only the super admin can undo, once", async () => {
    const boss = await person("Admin", "admin@test.revo");
    const helper = await person("Helper Admin");
    const owner = await person("Undo Owner");
    const reporter = await person("Undo Reporter");
    expect((await boss.client.call("POST", "/admin/admins", { email: helper.email })).status).toBe(201);

    const w = word();
    const p = await post(owner.client, `nasty ${w}`);
    await arm(w, { hate: 0.9 });
    await reporter.client.call("POST", "/reports", { kind: "post", targetId: p, reason: "hate" });
    const decision = await decided(boss.client, p);
    expect(await suspendedUntil(owner.client)).not.toBeNull();

    // A normal admin sees the log, without Undo, and can't act on anything.
    const seen = (await helper.client.call("GET", "/admin/reports")).body as AiDecisionLog;
    expect(seen.canUndo).toBe(false);
    expect(seen.decisions.find((d) => d.id === decision.id)?.canUndo).toBe(false);
    for (const [path, body] of [
      [`/admin/decisions/${decision.id}/undo`, undefined],
      ["/admin/suspend", { accountId: owner.id, days: 3 }],
      ["/admin/reports/decide", { kind: "post", targetId: p, action: "dismiss" }],
      ["/admin/appeals/whatever", { accept: true }],
    ] as const)
      expect((await helper.client.call("POST", path, body)).status, path).toBe(403);
    // People who aren't admins don't learn it exists.
    expect((await reporter.client.call("POST", `/admin/decisions/${decision.id}/undo`)).status).toBe(404);

    // The super admin can reverse it, once.
    const log = (await boss.client.call("GET", "/admin/reports")).body as AiDecisionLog;
    expect(log.canUndo).toBe(true);
    expect(log.decisions.find((d) => d.id === decision.id)?.canUndo).toBe(true);
    expect((await boss.client.call("POST", `/admin/decisions/${decision.id}/undo`)).status).toBe(204);
    expect(await suspendedUntil(owner.client)).toBeNull();
    expect((await boss.client.call("POST", `/admin/decisions/${decision.id}/undo`)).status).toBe(409);
    expect((await boss.client.call("POST", "/admin/decisions/nope/undo")).status).toBe(404);
    const after = (await boss.client.call("GET", "/admin/reports")).body as AiDecisionLog;
    expect(after.decisions.find((d) => d.id === decision.id)).toMatchObject({ undone: true, canUndo: false });
    expect(after.decisions.find((d) => d.source === "undo" && d.targetId === p)).toMatchObject({
      outcome: "undone",
      by: boss.id,
    });
  });
});
