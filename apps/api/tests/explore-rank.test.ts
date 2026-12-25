import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { Env } from "../src/env";
import { createHash } from "node:crypto";
import {
  EXPLORE_RULE,
  explorePage,
  refillPostTopics,
  TOPIC_MATCHERS,
  topicsOf,
  wholeWordForms,
} from "../src/modules/posts/explore";
import { EXPLORE_TOPICS, normalizeText, TOPICS_VERSION } from "../src/modules/posts/explore-topics";

/**
 * Explore's order and fallback (ADR 0059), run over Node's SQLite with the posts module's own
 * migrations, so the SQL is the one D1 runs and time can be set exactly.
 */
const MIGRATIONS = new URL("../migrations/posts/", import.meta.url).pathname;
const NOW = new Date("2026-12-24T12:00:00.000Z");
const ME = "viewer";

function fakeEnv() {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync(MIGRATIONS).sort()) sqlite.exec(readFileSync(MIGRATIONS + file, "utf8"));
  /** Every query the code ran, with how many values it bound. */
  const ran: { sql: string; bound: number }[] = [];
  const statement = (sql: string, args: unknown[] = []) => ({
    bind: (...values: unknown[]) => {
      ran.push({ sql, bound: values.length });
      return statement(sql, values);
    },
    all: async () => ({ results: sqlite.prepare(sql).all(...(args as never[])) }),
    first: async () => sqlite.prepare(sql).get(...(args as never[])) ?? null,
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...(args as never[])).changes) } }),
  });
  const db = {
    prepare: (sql: string) => statement(sql),
    batch: async (list: { run: () => Promise<unknown> }[]) => {
      const out = [];
      for (const one of list) out.push(await one.run());
      return out;
    },
  };
  return { env: { POSTS_DB: db } as unknown as Env, sqlite, ran };
}

const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000).toISOString();

function addPost(
  sqlite: DatabaseSync,
  post: {
    id: string;
    author: string;
    hoursAgo?: number;
    body?: string;
    likes?: number;
    tags?: string[];
    /** A post saved before ADR 0060 has no topics saved yet. */
    old?: boolean;
  },
) {
  const at = hoursAgo(post.hoursAgo ?? 1);
  const body = post.body ?? "Photo";
  sqlite
    .prepare(
      `INSERT INTO posts (id, author_id, author_name, body, like_count, created_at, updated_at, topic_ids, topics_version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      post.id,
      post.author,
      `Name ${post.author}`,
      body,
      post.likes ?? 0,
      at,
      at,
      post.old ? null : topicsOf(body, null).topicIds,
      post.old ? null : TOPICS_VERSION,
    );
  sqlite
    .prepare("INSERT INTO post_photos (post_id, photo_id, position) VALUES (?, ?, 0)")
    .run(post.id, `ph-${post.id}`);
  for (const tag of post.tags ?? [])
    sqlite
      .prepare("INSERT INTO post_tags (post_id, tag, author_id, created_at) VALUES (?, ?, ?, ?)")
      .run(post.id, tag, post.author, at);
}

function follow(sqlite: DatabaseSync, followee: string) {
  sqlite
    .prepare("INSERT INTO followings (follower_id, followee_id, following, changed_at) VALUES (?, ?, 1, ?)")
    .run(ME, followee, hoursAgo(100));
}

const ids = async (env: Env, options: { topic?: string; limit?: number; cursor?: string } = {}) =>
  (await explorePage(env, ME, { ...options, now: NOW })).items.map((item) => item.postId);

describe("explore order", () => {
  it("never shows your own posts", async () => {
    const { env, sqlite } = fakeEnv();
    addPost(sqlite, { id: "mine", author: ME, likes: 50 });
    addPost(sqlite, { id: "theirs", author: "someone" });
    expect(await ids(env)).toEqual(["theirs"]);
  });

  it("keeps posts of people you follow, but puts a stranger's equal post above", async () => {
    const { env, sqlite } = fakeEnv();
    follow(sqlite, "friend");
    // Same likes and age; by id alone "z-friend" would come first.
    addPost(sqlite, { id: "z-friend", author: "friend", likes: 3, hoursAgo: 5 });
    addPost(sqlite, { id: "a-stranger", author: "stranger", likes: 3, hoursAgo: 5 });
    // A little older still wins: the boost is bigger than a few minutes of age.
    addPost(sqlite, { id: "y-friend-newer", author: "friend", likes: 3, hoursAgo: 4.9 });
    expect(await ids(env)).toEqual(["a-stranger", "y-friend-newer", "z-friend"]);
  });

  it("lets a clearly more popular followed post still win", async () => {
    const { env, sqlite } = fakeEnv();
    follow(sqlite, "friend");
    addPost(sqlite, { id: "stranger", author: "stranger", likes: 2 });
    addPost(sqlite, { id: "friend", author: "friend", likes: 20 });
    expect(await ids(env)).toEqual(["friend", "stranger"]);
    expect(EXPLORE_RULE.notFollowedBoost).toBeGreaterThan(1);
    expect(EXPLORE_RULE.notFollowedBoost).toBeLessThanOrEqual(1.5);
  });

  it("looks back 30 days when the last 14 days don't fill a page, and keeps that window while paging", async () => {
    const { env, sqlite } = fakeEnv();
    addPost(sqlite, { id: "p-recent", author: "a", hoursAgo: 24 });
    addPost(sqlite, { id: "p-20-days", author: "b", hoursAgo: 24 * 20 });
    addPost(sqlite, { id: "p-25-days", author: "c", hoursAgo: 24 * 25 });
    addPost(sqlite, { id: "p-40-days", author: "d", hoursAgo: 24 * 40 });
    expect(await ids(env)).toEqual(["p-recent", "p-20-days", "p-25-days"]);

    // One post in 14 days is less than a page of 2, so this scroll uses 30 days on every page.
    const first = await explorePage(env, ME, { limit: 2, now: NOW });
    const second = await explorePage(env, ME, { limit: 2, now: NOW, cursor: first.nextCursor! });
    expect(first.items.map((i) => i.postId)).toEqual(["p-recent", "p-20-days"]);
    expect(second.items.map((i) => i.postId)).toEqual(["p-25-days"]);
    expect(second.nextCursor).toBeNull();
  });

  it("stays on 14 days when they fill the first page", async () => {
    const { env, sqlite } = fakeEnv();
    addPost(sqlite, { id: "p-1", author: "a", hoursAgo: 1 });
    addPost(sqlite, { id: "p-2", author: "b", hoursAgo: 2 });
    addPost(sqlite, { id: "p-old", author: "c", hoursAgo: 24 * 20 });
    const first = await explorePage(env, ME, { limit: 2, now: NOW });
    expect(first.items.map((i) => i.postId)).toEqual(["p-1", "p-2"]);
    // Nothing older than 14 days follows, so no next page.
    expect(first.nextCursor).toBeNull();
  });
});

/** Texts and the topic they must match (also hashed by the TOPICS_VERSION guard). */
const MATCHES: [topic: string, body: string][] = [
  ["mods", "تعديلات جديدة على السيارة"],
  ["mods", "أول تعديل على المحرك"],
  ["drift", "دريفت بالليل"],
  ["drift", "جلسة درفت"],
  ["track-day", "يوم في الحلبه"],
  ["classic", "سيارة كلاسيكية جميلة"],
  ["bmw", "بي إم دبليو الفئة الثالثة"],
  ["bmw", "بي ام 330"],
  ["mercedes", "مارسيدس 190"],
  ["mercedes", "مرسيدس بنز"],
  ["jdm", "تويوتا سوبرا"],
  ["jdm", "#نيسان_باترول"],
  ["jdm", "نيسان جديده للبيع"],
  ["mods", "ركبت أكزوست جديد"],
  ["drift", "تخميس على الحلبه"],
  ["maintenance", "فحص كمبيوتر قبل الشراء"],
  ["maintenance", "تخمين السياره كم؟"],
  ["maintenance", "عملت الفحص اليوم"],
  ["mercedes", "البنز الجديد"],
  ["electric", "سيارتي كهربا مش بنزين"],
  ["electric", "الكهربا أوفر من البنزين"],
  ["electric", "هايبرد ولا بنزين؟"],
  ["off-road", "رحلة أوف رود"],
  ["off-road", "جيب رانجلر"],
  ["detailing", "تلميع كامل"],
  ["car-meets", "لقاء سيارات يوم الجمعة"],
  ["car-meets", "تجمع سيارات بعمان"],
  ["jdm", "My new GT-R"],
  // Whole words with و / ب / ل / وال / بال / لل joined to the front.
  ["mercedes", "والبنز أحلى"],
  ["maintenance", "مريت بالفحص الصبح"],
  ["maintenance", "رحت للفحص"],
  ["maintenance", "صيانة وفحص"],
  ["jdm", "بنيسان باترول"],
  ["electric", "شغالة بالكهربا"],
  // Short vowel marks, Persian-keyboard letters and an emoji glued on don't hide a word.
  ["track-day", "يوم في الحَلبة"],
  ["mods", "تعديلاتٌ جديدة"],
  ["bmw", "my m3🔥"],
  ["electric", "سیارة کهربا"],
  ["off-road", "Weekend OFF ROAD trip"],
  // Unicode spaces, marks and invisible direction marks (phones add RLM to RTL text) are
  // spaces too, so they don't hide a whole word.
  ["mercedes", "بنز\u00A0جديد"],
  ["mercedes", "بنز… جديد"],
  ["mercedes", "بنز\u200F"],
  ["mercedes", "جديد \u200Fبنز\u200F للبيع"],
  ["mercedes", "بنز\u2009جديد"],
  ["bmw", "my\u3000m3"],
  ["bmw", "m3🇯🇴"],
  ["bmw", "m3👍🏽"],
  ["maintenance", "«الفحص»"],
  ["electric", "محرك كهربائي"],
  ["electric", "سيارة كهربائية"],
];

/** Texts that must not match the topic. */
const NOT_MATCHES: [topic: string, body: string][] = [
  // Benzine (petrol) is not Mercedes-Benz.
  ["mercedes", "سعر البنزين ارتفع"],
  ["mercedes", "والبنزين غالي"],
  ["mercedes", "بالبنزين ولا بالكهربا؟"],
  ["mercedes", "للبنزين محطة"],
  // Petrol alone is not a topic: too common.
  ["maintenance", "سعر البنزين ارتفع"],
  ["electric", "سعر البنزين ارتفع"],
  // "bring" in everyday Jordanian talk, not a Jeep.
  ["off-road", "بجيب القهوة"],
  // A rate or average, not a modified car.
  ["mods", "معدل استهلاك الوقود"],
  // "Arabic yesterday" holds the letters of "بي ام".
  ["bmw", "درس عربي امس"],
  // A no-break space after بنزين is still petrol.
  ["mercedes", "بنزين\u00A0غالي"],
];

describe("explore topics", () => {
  const matches = async (topic: string, body: string) => {
    const { env, sqlite } = fakeEnv();
    addPost(sqlite, { id: "post", author: "someone", body });
    return (await ids(env, { topic })).includes("post");
  };

  it.each(MATCHES)("%s matches %s", async (topic, body) => {
    expect(await matches(topic, body)).toBe(true);
  });

  it.each(NOT_MATCHES)("%s does not match %s", async (topic, body) => {
    expect(await matches(topic, body)).toBe(false);
  });

  it("matches a hashtag even when the text is something else", async () => {
    const { env, sqlite } = fakeEnv();
    addPost(sqlite, { id: "tagged", author: "someone", body: "Sunday", tags: ["درفت"] });
    expect(await ids(env, { topic: "drift" })).toEqual(["tagged"]);
  });

  it("keeps every topic word already in matching form", () => {
    for (const topic of EXPLORE_TOPICS)
      for (const word of [...topic.words, ...topic.wholeWords]) {
        expect(normalizeText(word)).toBe(word);
        expect(word).not.toMatch(/[%_]/);
      }
  });

  it("turns every Unicode space and punctuation mark into a space and drops invisible marks", () => {
    expect(normalizeText("a\u00A0b\u2026c\u200Fd\u200Ce\u2009f\u3000g\u061Fh")).toBe("a b cde f g h");
    // Symbols are not punctuation: they stay.
    expect(normalizeText("4x4 + $")).toBe("4x4 + $");
  });

  it("adds the joined Arabic prefixes to whole words, from one list", () => {
    expect(wholeWordForms("فحص")).toEqual(
      expect.arrayContaining(["فحص", "الفحص", "وفحص", "بفحص", "لفحص", "والفحص", "بالفحص", "للفحص"]),
    );
    // A word that already has ال gets only the forms that join before it.
    expect(wholeWordForms("الفحص")).toEqual(["الفحص", "والفحص", "بالفحص", "للفحص"]);
    expect(wholeWordForms("m3")).toEqual(["m3"]);
  });
});

describe("explore topic speed (ADR 0060)", () => {
  it("works out a post's topics when it is saved, from its text, car title and hashtags", () => {
    expect(topicsOf("رحت للفحص بالبنز", null)).toEqual({
      topicIds: " mercedes maintenance ",
      version: TOPICS_VERSION,
    });
    expect(topicsOf(null, "2020 Toyota Supra").topicIds).toBe(" jdm ");
    expect(topicsOf("Sunday #drift", null).topicIds).toBe(" drift ");
    expect(topicsOf("Wash day", null).topicIds).toBe(" ");
  });

  it("matches over the saved topic ids: no text matching in SQL, well under 100 bound values", async () => {
    const { env, sqlite, ran } = fakeEnv();
    addPost(sqlite, { id: "post", author: "someone", body: "Supra" });
    addPost(sqlite, { id: "post2", author: "someone", body: "Supra" });
    const first = await explorePage(env, ME, { topic: "jdm", limit: 1, now: NOW });
    expect(first.nextCursor).not.toBeNull();
    await explorePage(env, ME, { topic: "jdm", limit: 1, now: NOW, cursor: first.nextCursor! });
    const topicQueries = ran.filter((q) => q.sql.includes("topic_ids"));
    expect(topicQueries.length).toBeGreaterThan(1);
    for (const q of topicQueries) {
      expect(q.bound).toBeLessThanOrEqual(100);
      expect(q.sql).not.toMatch(/replace\(|p\.body|json_each\(\?\) w/i);
      // SQLite's own program for the query: no replace() and only one LIKE (the topic id).
      const program = sqlite.prepare(`EXPLAIN ${q.sql}`).all(...(Array(q.bound).fill("x") as never[]));
      const calls = program.map((op) => String(op.p4 ?? ""));
      expect(calls.filter((call) => call.startsWith("replace"))).toEqual([]);
      expect(calls.filter((call) => call.startsWith("like"))).toHaveLength(1);
    }
  });

  it("stays fast with 50,000 posts that match no topic", async () => {
    const { env, sqlite } = fakeEnv();
    const insert = sqlite.prepare(
      `INSERT INTO posts (id, author_id, author_name, body, like_count, created_at, updated_at, topic_ids, topics_version)
       VALUES (?, ?, 'n', ?, ?, ?, ?, ?, ?)`,
    );
    const photo = sqlite.prepare("INSERT INTO post_photos (post_id, photo_id, position) VALUES (?, ?, 0)");
    const body =
      "سيارة جميلة اليوم في عمان مع الأصدقاء، تصوير رائع للسيارة بعد الغسيل #cars #weekend ".repeat(3);
    sqlite.exec("BEGIN");
    for (let i = 0; i < 50_000; i++) {
      // Spread over 54 days (the review's bench), so the 14-day query and the 30-day fallback run.
      const at = hoursAgo(i % 1300);
      const { topicIds, version } = topicsOf(body + i, null);
      insert.run(`p${i}`, `a${i % 999}`, body + i, i % 50, at, at, topicIds, version);
      photo.run(`p${i}`, `ph${i}`);
    }
    sqlite.exec("COMMIT");
    for (const topic of ["jdm", "mods", "maintenance", "electric"]) {
      const started = performance.now();
      const page = await explorePage(env, ME, { topic, now: NOW });
      const ms = performance.now() - started;
      expect(page.items).toEqual([]);
      // Before ADR 0060 one topic took 16–38 s here; now it is about as fast as "all".
      expect(ms, topic).toBeLessThan(1500);
    }
  }, 120_000);

  it("fills topics for posts saved before they existed, newest first, in small batches", async () => {
    const { env, sqlite } = fakeEnv();
    addPost(sqlite, { id: "old-new", author: "a", body: "رحت للفحص", old: true, hoursAgo: 1 });
    addPost(sqlite, { id: "old-older", author: "b", body: "Supra day", old: true, hoursAgo: 5 });
    addPost(sqlite, {
      id: "old-tagged",
      author: "c",
      body: "Sunday",
      old: true,
      hoursAgo: 6,
      tags: ["درفت"],
    });
    // Until it is filled, an old post still matches by its tags only.
    expect(await ids(env, { topic: "maintenance" })).toEqual([]);
    expect(await ids(env, { topic: "drift" })).toEqual(["old-tagged"]);

    expect(await refillPostTopics(env, 60_000, { batch: 1, maxBatches: 1, now: NOW })).toBe(1);
    expect(await ids(env, { topic: "maintenance" })).toEqual(["old-new"]);
    expect(await ids(env, { topic: "jdm" })).toEqual([]);

    expect(await refillPostTopics(env, 60_000, { batch: 1, maxBatches: 10, now: NOW })).toBe(2);
    expect(await ids(env, { topic: "jdm" })).toEqual(["old-older"]);
    expect(await refillPostTopics(env, 60_000, { now: NOW })).toBe(0);
  });

  it("does posts again when the rules get a new version, but never writes over newer topics", async () => {
    const { env, sqlite } = fakeEnv();
    addPost(sqlite, { id: "stale", author: "a", body: "Supra", old: true });
    sqlite
      .prepare("UPDATE posts SET topic_ids = ' ', topics_version = ? WHERE id = 'stale'")
      .run(TOPICS_VERSION - 1);
    addPost(sqlite, { id: "edited", author: "b", body: "Photo", old: true });
    sqlite
      .prepare("UPDATE posts SET topic_ids = ' jdm ', topics_version = ? WHERE id = 'edited'")
      .run(TOPICS_VERSION);
    expect(await refillPostTopics(env, 60_000, { now: NOW })).toBe(1);
    expect((await ids(env, { topic: "jdm" })).sort()).toEqual(["edited", "stale"]);
  });

  it("does not write topics onto a post that was erased while the refill ran", async () => {
    const { env, sqlite } = fakeEnv();
    addPost(sqlite, { id: "erased", author: "a", body: "Supra", old: true });
    // The account is erased after the refill read the post and before its batch runs.
    const db = env.POSTS_DB as unknown as { batch: (list: unknown[]) => Promise<unknown> };
    const batch = db.batch;
    db.batch = async (list) => {
      sqlite
        .prepare("UPDATE posts SET body = NULL, topic_ids = NULL, deleted_at = ? WHERE id = 'erased'")
        .run(NOW.toISOString());
      return batch(list);
    };
    await refillPostTopics(env, 60_000, { now: NOW });
    expect(sqlite.prepare("SELECT topic_ids, topics_version FROM posts WHERE id = 'erased'").get()).toEqual({
      topic_ids: null,
      topics_version: null,
    });
  });

  it("only fills posts Explore can still show (the last 30 days)", async () => {
    const { env, sqlite } = fakeEnv();
    const days = EXPLORE_RULE.fallbackWindowDays;
    addPost(sqlite, { id: "inside", author: "a", body: "Supra", old: true, hoursAgo: 24 * days - 1 });
    addPost(sqlite, { id: "outside", author: "b", body: "Supra", old: true, hoursAgo: 24 * days + 1 });
    addPost(sqlite, { id: "stale-outside", author: "c", body: "Supra", hoursAgo: 24 * days + 2 });
    sqlite
      .prepare("UPDATE posts SET topic_ids = ' ', topics_version = ? WHERE id = 'stale-outside'")
      .run(TOPICS_VERSION - 1);
    expect(await refillPostTopics(env, 60_000, { now: NOW })).toBe(1);
    const row = (id: string) =>
      sqlite.prepare("SELECT topic_ids, topics_version FROM posts WHERE id = ?").get(id);
    expect(row("inside")).toEqual({ topic_ids: " jdm ", topics_version: TOPICS_VERSION });
    expect(row("outside")).toEqual({ topic_ids: null, topics_version: null });
    expect(row("stale-outside")).toEqual({ topic_ids: " ", topics_version: TOPICS_VERSION - 1 });
    expect(await refillPostTopics(env, 60_000, { now: NOW })).toBe(0);
  });

  it("finds the posts to fill with its own index, seeking only the window, without reading every post", async () => {
    const { env, sqlite, ran } = fakeEnv();
    await refillPostTopics(env, 60_000, { now: NOW });
    const query = ran.find((q) => q.sql.includes("topics_version IS NULL"))!;
    const plan = sqlite
      .prepare(`EXPLAIN QUERY PLAN ${query.sql}`)
      .all(50, "[1]", hoursAgo(24 * 30))
      .map((row) => String(row.detail));
    // Both halves seek the index by version and by the window's start: posts older than the
    // window are never read, however many there are. Nothing scans the posts table or sorts.
    expect(
      plan.filter((step) => step.includes("idx_posts_topics_todo (topics_version=? AND created_at>?)")),
    ).toHaveLength(2);
    expect(plan.filter((step) => /SCAN posts|TEMP B-TREE/.test(step))).toEqual([]);
  });

  it("has a new TOPICS_VERSION whenever what the topic rules produce changes", () => {
    // If this fails you changed a topic word, a fold, a prefix or how matching works: raise
    // TOPICS_VERSION in explore-topics.ts so saved posts get their topics again, then put the new
    // hash here. It hashes results, not source code, so a change hidden in a helper or a regex
    // is caught too.
    const probe: string[] = [];
    // Blocks fully assigned for many Unicode versions, so a newer Node doesn't change the hash.
    const ranges: [number, number][] = [
      [0x0020, 0x007f], // ASCII
      [0x00a0, 0x0100], // Latin-1: no-break space, « », accents
      [0x0600, 0x0700], // Arabic: letters, short vowel marks, tatweel, Arabic marks, Persian letters
      [0x0750, 0x0780], // Arabic Supplement
      [0x2000, 0x2065], // Unicode spaces, dashes, quotes, …, direction marks (RLM, ZWNJ)
      [0x3000, 0x3001], // ideographic space
      [0xfeff, 0xff00], // byte order mark
    ];
    for (const [from, to] of ranges)
      for (let c = from; c < to; c++) probe.push(normalizeText(String.fromCodePoint(c)));
    for (const emoji of ["🔥", "🚗", "❤️", "👍🏽", "🇯🇴"]) probe.push(normalizeText(`a${emoji}b`));
    const matchers = TOPIC_MATCHERS.map(({ id, tags, words, wholeWords }) => ({
      id,
      tags: [...tags],
      words,
      wholeWords,
    }));
    const samples = [
      ...[...MATCHES, ...NOT_MATCHES].map(([, body]) => body),
      "تعديلاتٌ جديدة 🔥 #Drift",
      "سیارة کهربا للبيع",
      "بالفحص والبنز وللكهربا",
      "My new GT-R and an E46 m3",
    ].map((body) => [body, topicsOf(body, null).topicIds, topicsOf(null, body).topicIds]);
    const hash = createHash("sha256")
      .update(JSON.stringify({ probe, matchers, samples }))
      .digest("hex")
      .slice(0, 16);
    expect({ version: TOPICS_VERSION, hash }).toEqual({ version: 2, hash: "afb2a7ce033445c6" });
  });
});
