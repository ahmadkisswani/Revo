import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { Env } from "../src/env";
import { EXPLORE_RULE, explorePage } from "../src/modules/posts/explore";
import { EXPLORE_TOPICS, normalizeText } from "../src/modules/posts/explore-topics";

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
  const statement = (sql: string, args: unknown[] = []) => ({
    bind: (...values: unknown[]) => statement(sql, values),
    all: async () => ({ results: sqlite.prepare(sql).all(...(args as never[])) }),
    first: async () => sqlite.prepare(sql).get(...(args as never[])) ?? null,
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...(args as never[])).changes) } }),
  });
  const db = { prepare: (sql: string) => statement(sql) };
  return { env: { POSTS_DB: db } as unknown as Env, sqlite };
}

const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000).toISOString();

function addPost(
  sqlite: DatabaseSync,
  post: { id: string; author: string; hoursAgo?: number; body?: string; likes?: number; tags?: string[] },
) {
  const at = hoursAgo(post.hoursAgo ?? 1);
  sqlite
    .prepare(
      `INSERT INTO posts (id, author_id, author_name, body, like_count, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(post.id, post.author, `Name ${post.author}`, post.body ?? "Photo", post.likes ?? 0, at, at);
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

describe("explore topics", () => {
  const matches = async (topic: string, body: string) => {
    const { env, sqlite } = fakeEnv();
    addPost(sqlite, { id: "post", author: "someone", body });
    return (await ids(env, { topic })).includes("post");
  };

  it.each([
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
    ["off-road", "Weekend OFF ROAD trip"],
  ])("%s matches %s", async (topic, body) => {
    expect(await matches(topic, body)).toBe(true);
  });

  it.each([
    // Benzine (petrol) is not Mercedes-Benz.
    ["mercedes", "سعر البنزين ارتفع"],
    // Petrol alone is not a topic: too common.
    ["maintenance", "سعر البنزين ارتفع"],
    ["electric", "سعر البنزين ارتفع"],
    // "bring" in everyday Jordanian talk, not a Jeep.
    ["off-road", "بجيب القهوة"],
    // A rate or average, not a modified car.
    ["mods", "معدل استهلاك الوقود"],
    // "Arabic yesterday" holds the letters of "بي ام".
    ["bmw", "درس عربي امس"],
  ])("%s does not match %s", async (topic, body) => {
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
});
