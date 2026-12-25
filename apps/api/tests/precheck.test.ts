import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from "@revo/contracts";
import { readdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { SignJWT, importJWK, type JWK } from "jose";
import { describe, expect, it } from "vitest";
import { TEST_FIREBASE_PROJECT, TEST_KEY_FILE } from "./global-setup";
import { BASE, Client, eventually, uniqueEmail } from "./helpers";

// Behaviour is checked BEFORE anything goes live (ADR 0066). The fake moderation model
// (global-setup) flags marker words with a score:
//   TESTBULLY    harassment 0.95             → blocked, a normal strike
//   TESTHARASS   harassment 0.6              → below the threshold: allowed
//   TESTTHREAT   harassment/threatening 0.9  → blocked, a serious strike (suspension)
//   TESTTHREATMID  threatening 0.6           → blocked, a normal strike
//   TESTTHREATLOW  threatening 0.35          → allowed, unless the word list saw "بقتلك"
//   TESTSELFHARM self-harm/instructions 0.9  → blocked, no strike (the writer may be at risk)
//   TESTSLOW     the fake answers after 4 s  → the check gives up at 2.5 s and lets it through
//   TESTVIOLENT  plain violence (a crash)    → allowed

async function person(name = "Precheck Driver") {
  const client = new Client();
  const res = await client.call("POST", "/auth/sign-up", {
    displayName: name,
    email: uniqueEmail(),
    password: "correct-horse-battery",
  });
  expect(res.status).toBe(201);
  const id = res.body.id as string;
  await eventually(async () => ((await client.call("GET", "/people/me")).status === 200 ? true : undefined));
  return { client, id };
}

/** The moderation Worker's own database, read straight from the local test files. */
function moderationDb(): DatabaseSync {
  const dir = path.resolve(process.cwd(), ".wrangler/test-state/v3/d1/miniflare-D1DatabaseObject");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sqlite"))) {
    const db = new DatabaseSync(path.join(dir, file), { readOnly: true });
    const found = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'strikes'").get();
    if (found) return db;
    db.close();
  }
  throw new Error("no moderation database found");
}

type Strike = { category: string; detail: string | null; place: string | null; excerpt: string };
async function strikesOf(accountId: string, count: number): Promise<Strike[]> {
  return eventually(async () => {
    const db = moderationDb();
    try {
      const rows = db
        .prepare(
          "SELECT category, detail, place, excerpt FROM strikes WHERE account_id = ? ORDER BY created_at, rowid",
        )
        .all(accountId) as Strike[];
      return rows.length >= count ? rows : undefined;
    } finally {
      db.close();
    }
  });
}

async function sendChat(client: Client, chatId: string, body: string) {
  const form = new FormData();
  form.append("body", body);
  const res = await fetch(`${BASE}/chats/${chatId}/messages`, {
    method: "POST",
    headers: { Cookie: client.cookie, [CLIENT_HEADER]: CLIENT_HEADER_VALUE },
    body: form,
  });
  return { status: res.status, body: (await res.json().catch(() => null)) as Record<string, unknown> };
}

function expectBlocked(res: { status: number; body: unknown }, reason: string, action = "blocked") {
  expect(res.status).toBe(422);
  expect(res.body).toMatchObject({ code: "content_blocked", fields: { reason, action } });
}

async function aPost(client: Client) {
  const res = await client.call("POST", "/posts", { body: "Fresh wheels on the E46 today" });
  expect(res.status).toBe(201);
  return res.body.id as string;
}

describe("behaviour checked before posting (ADR 0066)", () => {
  it("blocks bullying in posts, comments, replies and edits, with a normal strike each", async () => {
    const author = await person();
    const bully = await person();
    const postId = await aPost(author.client);
    const comment = await author.client.call("POST", `/posts/${postId}/comments`, { body: "Thanks all" });
    expect(comment.status).toBe(201);

    expectBlocked(await bully.client.call("POST", "/posts", { body: "you TESTBULLY nobody" }), "harassment");
    expectBlocked(
      await bully.client.call("POST", `/posts/${postId}/comments`, { body: "TESTBULLY ugly" }),
      "harassment",
    );
    // The third normal strike in 30 days is the warning, like bad words (ADR 0016).
    expectBlocked(
      await bully.client.call("POST", `/posts/${postId}/comments`, {
        body: "reply TESTBULLY",
        parentId: comment.body.id,
      }),
      "harassment",
      "warning",
    );

    const strikes = await strikesOf(bully.id, 3);
    expect(strikes.map((s) => [s.category, s.detail, s.place])).toEqual([
      ["words", "harassment", "post"],
      ["words", "harassment", "comment"],
      ["words", "harassment", "comment"],
    ]);

    // Edits are checked too.
    const mine = await aPost(author.client);
    expectBlocked(
      await author.client.call("PATCH", `/posts/${mine}`, { body: "edit TESTBULLY" }),
      "harassment",
    );
    expectBlocked(
      await author.client.call("PATCH", `/posts/${postId}/comments/${comment.body.id}`, {
        body: "edited TESTBULLY",
      }),
      "harassment",
    );
    // Nothing was published.
    const thread = await author.client.call("GET", `/posts/${postId}/comments`);
    expect(JSON.stringify(thread.body)).not.toContain("TESTBULLY");
  });

  it("suspends at once for a threat, and keeps it as a threat", async () => {
    const author = await person();
    const angry = await person();
    const postId = await aPost(author.client);
    const res = await angry.client.call("POST", `/posts/${postId}/comments`, { body: "TESTTHREAT tonight" });
    expectBlocked(res, "threat", "suspended");
    expect(Date.parse(res.body.fields.until) - Date.now()).toBeGreaterThan(2.9 * 24 * 3600_000);
    expect(await strikesOf(angry.id, 1)).toMatchObject([
      { category: "violence", detail: "threat", place: "comment" },
    ]);
    // And the suspension holds for every write.
    expect((await angry.client.call("POST", "/posts", { body: "sorry" })).status).toBe(403);
  });

  it("blocks a threat the model isn't sure of with a normal strike, not a suspension", async () => {
    const someone = await person();
    expectBlocked(await someone.client.call("POST", "/posts", { body: "watch out TESTTHREATMID" }), "threat");
    expect(await strikesOf(someone.id, 1)).toMatchObject([
      { category: "words", detail: "threat", place: "post" },
    ]);
    // A clear threat from the word list, the AI not agreeing: also a normal strike.
    expectBlocked(await someone.client.call("POST", "/posts", { body: "just kill yourself" }), "threat");
    expect((await strikesOf(someone.id, 2))[1]).toMatchObject({ category: "words", detail: "threat" });
    expect((await someone.client.call("POST", "/posts", { body: "Sorry, clean post" })).status).toBe(201);
  });

  it("stops self-harm instructions with no strike and no punishment", async () => {
    const someone = await person();
    const res = await someone.client.call("POST", "/posts", { body: "how to TESTSELFHARM" });
    expectBlocked(res, "self-harm");
    expect(res.body.fields.until).toBeUndefined();
    // Still blocked the second and third time, never a warning or suspension.
    await someone.client.call("POST", "/posts", { body: "how to TESTSELFHARM" });
    expectBlocked(await someone.client.call("POST", "/posts", { body: "how to TESTSELFHARM" }), "self-harm");
    expect((await someone.client.call("POST", "/posts", { body: "Clean post" })).status).toBe(201);
    const db = moderationDb();
    try {
      expect(db.prepare("SELECT COUNT(*) AS n FROM strikes WHERE account_id = ?").get(someone.id)).toEqual({
        n: 0,
      });
    } finally {
      db.close();
    }
  });

  it("lets jokes and everyday phrases through", async () => {
    const driver = await person();
    for (const body of [
      "I'll shoot you a message later",
      "ill shoot you the price on whatsapp",
      "let the old battery go die",
      "I'm gonna murder you on the track 😂",
      "if you scratch my car I'll kill you haha",
      "قتلك سعر البنزين؟",
      "ذبحك الحر اليوم",
      "ذبحكم الزحمة",
      "والله بقتلك اذا ما جيت 😂",
      "يا حمار الشغل، 300 الف كيلو وما وقفت",
      "يا حيوان على هالصوت 🔥",
      "يا كلب شو بتدرفت",
      "انت كلب بالدرفت",
      "ya wati",
      "انت حمار شغل",
      "k1ll",
      "a bit TESTTHREATLOW", // too low on its own
    ]) {
      expect((await driver.client.call("POST", "/posts", { body })).status, body).toBe(201);
    }
  });

  it("gives up on a slow model after 2.5 s and lets the post through", async () => {
    const driver = await person();
    const started = Date.now();
    const res = await driver.client.call("POST", "/posts", { body: "TESTSLOW TESTBULLY" });
    expect(res.status).toBe(201);
    expect(Date.now() - started).toBeLessThan(3_900);
  });

  it("checks each text on its own, up to 2000 characters", async () => {
    const owner = await person();
    // Name + rules are longer than one 1500-character check: the end of the rules is still read.
    expectBlocked(
      await owner.client.call("POST", "/groups", {
        name: "Long About Club",
        visibility: "public",
        rules: `${"Be kind to new members. ".repeat(66)} TESTBULLY`,
      }),
      "harassment",
    );
  });

  it("lets car talk through: crashes, rivalry and borderline banter", async () => {
    const driver = await person();
    for (const body of [
      "Track day crash, TESTVIOLENT but everyone is fine",
      "This E46 is a killer, murdered out wheels, I smoked him at the lights",
      "your exhaust is TESTHARASS loud mate", // flagged, but the model isn't sure: allowed
      "السيارة وحش والصوت قاتل",
      "قتلني سعر البنزين",
    ]) {
      expect((await driver.client.call("POST", "/posts", { body })).status, body).toBe(201);
    }
  });

  it("catches Arabic insults with the word list; threat-like Arabic only lowers the AI's bar", async () => {
    const author = await person();
    const rude = await person();
    const postId = await aPost(author.client);
    expectBlocked(
      await rude.client.call("POST", `/posts/${postId}/comments`, { body: "شو هالسيارة يا حمار" }),
      "harassment",
    );
    expect(await strikesOf(rude.id, 1)).toMatchObject([{ detail: "harassment", place: "comment" }]);
    const other = await person();
    // "بقتلك" alone is a joke as often as not; with a (low) threat score from the model it blocks.
    expectBlocked(
      await other.client.call("POST", `/posts/${postId}/comments`, { body: "والله بقتلك TESTTHREATLOW" }),
      "threat",
    );
    expect(await strikesOf(other.id, 1)).toMatchObject([{ category: "words", detail: "threat" }]);
  });

  it("checks chat messages and the note on a share", async () => {
    const sara = await person();
    const omar = await person();
    await omar.client.call("PUT", `/people/id/${sara.id}/follow`);
    const chat = (await sara.client.call("POST", "/chats", { to: omar.id })).body as { id: string };
    const res = await sendChat(sara.client, chat.id, "TESTBULLY you");
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ code: "content_blocked", fields: { reason: "harassment" } });
    expect((await sendChat(sara.client, chat.id, "Coffee and cars on Friday?")).status).toBe(201);

    const postId = await aPost(omar.client);
    expectBlocked(
      await sara.client.call("POST", "/chats/share", {
        kind: "post",
        id: postId,
        to: [omar.id],
        note: "look at this TESTBULLY",
      }),
      "harassment",
    );
    const strikes = await strikesOf(sara.id, 2);
    expect(strikes.map((s) => s.place)).toEqual(["message", "message"]);
  });

  it("checks profiles: name, bio, city, car note; and the name typed at sign-up", async () => {
    const me = await person();
    expectBlocked(await me.client.call("PATCH", "/people/me", { displayName: "TESTBULLY" }), "harassment");
    expectBlocked(await me.client.call("PATCH", "/people/me", { bio: "all of you TESTBULLY" }), "harassment");
    expectBlocked(
      await me.client.call("PUT", "/people/me/details", { city: "TESTBULLY town" }),
      "harassment",
      "warning",
    );
    const other = await person();
    expectBlocked(
      await other.client.call("PUT", "/people/me/note", { text: "TESTBULLY you all" }),
      "harassment",
    );
    expect((await strikesOf(me.id, 3)).map((s) => s.place)).toEqual(["person", "person", "person"]);
    expect(await strikesOf(other.id, 1)).toMatchObject([{ place: "note" }]);

    // No account yet: nothing is created and nobody gets a strike, but the reason is the same.
    const fresh = new Client();
    const email = uniqueEmail();
    const signUp = await fresh.call("POST", "/auth/sign-up", {
      displayName: "يا حمار",
      email,
      password: "correct-horse-battery",
    });
    expectBlocked(signUp, "harassment");
    const retry = await fresh.call("POST", "/auth/sign-up", {
      displayName: "Rami Haddad",
      email,
      password: "correct-horse-battery",
    });
    expect(retry.status).toBe(201);
  });

  it("checks groups: name, about, rules, make and model", async () => {
    const owner = await person();
    const base = { name: "Amman E30 Club", visibility: "public" };
    expectBlocked(
      await owner.client.call("POST", "/groups", { ...base, about: "TESTBULLY outsiders" }),
      "harassment",
    );
    expectBlocked(await owner.client.call("POST", "/groups", { ...base, model: "TESTBULLY" }), "harassment");
    const group = await owner.client.call("POST", "/groups", base);
    expect(group.status).toBe(201);
    expectBlocked(
      await owner.client.call("PATCH", `/groups/${group.body.id}`, { rules: "TESTTHREAT newbies" }),
      "threat",
      "suspended",
    );
    expect((await strikesOf(owner.id, 3)).map((s) => s.place)).toEqual(["group", "group", "group"]);
  });

  it("checks Market: listing title, city, description, edits and messages", async () => {
    const seller = await person();
    const part = {
      category: "part",
      title: "BBS RS wheels",
      partType: "wheels",
      condition: "used",
      price: 900,
      currency: "JOD",
      city: "Amman",
    };
    expectBlocked(
      await seller.client.call("POST", "/market/listings", { ...part, title: "TESTBULLY wheels" }),
      "harassment",
    );
    expectBlocked(
      await seller.client.call("POST", "/market/listings", { ...part, city: "TESTBULLY" }),
      "harassment",
    );
    const listing = await seller.client.call("POST", "/market/listings", part);
    expect(listing.status).toBe(201);
    const id = listing.body.id as string;
    expectBlocked(
      await seller.client.call("PATCH", `/market/listings/${id}`, { city: "TESTBULLY" }),
      "harassment",
      "warning",
    );

    const buyer = await person();
    expectBlocked(
      await buyer.client.call("POST", `/market/listings/${id}/messages`, { body: "TESTBULLY price" }),
      "harassment",
    );
    const asked = await buyer.client.call("POST", `/market/listings/${id}/messages`, {
      body: "Still for sale?",
    });
    expect(asked.status).toBe(201);
    expectBlocked(
      await seller.client.call("POST", `/market/conversations/${asked.body.id}/messages`, {
        body: "TESTTHREAT lowballer",
      }),
      "threat",
      "suspended",
    );
    expect((await strikesOf(seller.id, 4)).map((s) => s.place)).toEqual([
      "listing",
      "listing",
      "listing",
      "message",
    ]);
    expect(await strikesOf(buyer.id, 1)).toMatchObject([{ place: "message" }]);
  });

  it("checks the garage: make, model and nickname", async () => {
    const owner = await person();
    const car = { make: "BMW", model: "M3", year: 2004 };
    expectBlocked(
      await owner.client.call("POST", "/garage/cars", { ...car, nickname: "TESTBULLY" }),
      "harassment",
    );
    expectBlocked(
      await owner.client.call("POST", "/garage/cars", { ...car, model: "TESTBULLY" }),
      "harassment",
    );
    const added = await owner.client.call("POST", "/garage/cars", { ...car, nickname: "The Killer" });
    expect(added.status).toBe(201);
    expectBlocked(
      await owner.client.call("PATCH", `/garage/cars/${added.body.id}`, { make: "TESTBULLY" }),
      "harassment",
      "warning",
    );
    expect((await strikesOf(owner.id, 3)).map((s) => s.place)).toEqual(["car", "car", "car"]);
  });

  it("gives a Google sign-up with a rude name a neutral name instead of failing", async () => {
    const jwk = JSON.parse(readFileSync(TEST_KEY_FILE, "utf8")) as JWK;
    const now = Math.floor(Date.now() / 1000);
    const idToken = await new SignJWT({
      email: uniqueEmail(),
      email_verified: true,
      name: "يا حمار",
      auth_time: now,
      firebase: { sign_in_provider: "google.com" },
    })
      .setProtectedHeader({ alg: "RS256", kid: jwk.kid! })
      .setIssuer(`https://securetoken.google.com/${TEST_FIREBASE_PROJECT}`)
      .setAudience(TEST_FIREBASE_PROJECT)
      .setSubject(`google-${crypto.randomUUID()}`)
      .setIssuedAt(now)
      .setExpirationTime("1h")
      .sign(await importJWK(jwk, "RS256"));
    const res = await new Client().call("POST", "/auth/google", { idToken });
    expect(res.status).toBe(201);
    expect(res.body.displayName).toMatch(/^Revo driver [0-9a-z]{4}$/);
  });
});
