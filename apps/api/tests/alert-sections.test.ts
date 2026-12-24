import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { AlertGroup, AlertSectionPage } from "@revo/contracts";
import type { Env } from "../../alerts/src/index";
import {
  listAlerts,
  listAlertSections,
  markAllRead,
  SECTIONS_LOOK_BACK,
  startOfDay,
  unreadCount,
} from "../../alerts/src/service";

/**
 * The alerts service's grouping and day sections (ADR 0055), run for real over Node's SQLite with
 * the alerts Worker's own migrations, so the SQL (window functions included) is the one D1 runs.
 */
const MIGRATIONS = new URL("../../alerts/migrations/", import.meta.url).pathname;

function fakeEnv() {
  const sqlite = new DatabaseSync(":memory:");
  for (const file of readdirSync(MIGRATIONS).sort()) sqlite.exec(readFileSync(MIGRATIONS + file, "utf8"));
  /** Every query read with all(), so a test can ask SQLite how it runs it. */
  const reads: { sql: string; args: unknown[] }[] = [];
  const statement = (sql: string, args: unknown[] = []) => ({
    bind: (...values: unknown[]) => statement(sql, values),
    all: async () => {
      reads.push({ sql, args });
      return { results: sqlite.prepare(sql).all(...(args as never[])) };
    },
    first: async () => sqlite.prepare(sql).get(...(args as never[])) ?? null,
    run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...(args as never[])).changes) } }),
  });
  const db = {
    prepare: (sql: string) => statement(sql),
    batch: async (list: ReturnType<typeof statement>[]) => Promise.all(list.map((s) => s.run())),
  };
  return { env: { ALERTS_DB: db } as unknown as Env, sqlite, reads };
}

const ME = "me-1";
let seq = 0;

function add(
  sqlite: DatabaseSync,
  alert: { kind: string; actor: string; at: string; post?: string; snippet?: string; readAt?: string | null },
) {
  seq += 1;
  const id = `a${String(seq).padStart(5, "0")}`;
  sqlite
    .prepare(
      `INSERT INTO alerts (id, recipient_id, kind, actor_id, actor_name, post_id, snippet, dedupe_key, created_at, read_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      ME,
      alert.kind,
      alert.actor,
      `Name ${alert.actor}`,
      alert.post ?? null,
      alert.snippet ?? null,
      `${alert.kind}:${id}`,
      alert.at,
      alert.readAt === undefined ? "2026-12-24T09:59:00.000Z" : alert.readAt,
    );
  return id;
}

/** A group invite (the group_alerts table): never folded, so one alert = one row on screen. */
function addGroupInvite(sqlite: DatabaseSync, alert: { actor: string; at: string; readAt?: string | null }) {
  seq += 1;
  const id = `g${String(seq).padStart(5, "0")}`;
  sqlite
    .prepare(
      `INSERT INTO group_alerts (id, recipient_id, kind, actor_id, actor_name, group_id, group_name, dedupe_key, created_at, read_at)
       VALUES (?, ?, 'group_invite', ?, ?, ?, 'Group', ?, ?, ?)`,
    )
    .run(
      id,
      ME,
      alert.actor,
      `Name ${alert.actor}`,
      `grp-${id}`,
      `group_invite:${id}`,
      alert.at,
      alert.readAt === undefined ? "2026-12-24T09:59:00.000Z" : alert.readAt,
    );
  return id;
}

const NOW = new Date("2026-12-24T10:00:00.000Z");
const groupsOf = (page: AlertSectionPage) => page.sections.flatMap((s) => s.groups);
const sectionOf = (page: AlertSectionPage, key: string) =>
  page.sections.find((s) => s.groups.some((g) => g.key === key))?.key;

async function everyPage(env: Env, pageSize: number, timeZone = "UTC", maxPages = 50) {
  const pages: AlertSectionPage[] = [];
  let cursor: string | undefined;
  do {
    const page = await listAlertSections(env, ME, { timeZone, cursor, now: NOW, pageSize });
    pages.push(page);
    cursor = page.nextCursor ?? undefined;
  } while (cursor && pages.length < maxPages);
  return pages;
}

describe("alert sections and groups (server side, ADR 0055)", () => {
  it("folds three likes on one post into one group, newest people first", async () => {
    const { env, sqlite } = fakeEnv();
    add(sqlite, { kind: "like", actor: "p1", post: "post-1", at: "2026-12-24T08:00:00.000Z" });
    add(sqlite, { kind: "like", actor: "p2", post: "post-1", at: "2026-12-24T08:10:00.000Z" });
    add(sqlite, { kind: "like", actor: "p3", post: "post-1", at: "2026-12-24T08:20:00.000Z" });

    const page = await listAlertSections(env, ME, { timeZone: "UTC", now: NOW });
    const groups = groupsOf(page);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      kind: "like",
      count: 3,
      postId: "post-1",
      snippet: null,
      latestAt: "2026-12-24T08:20:00.000Z",
      unread: false,
      target: { type: "post", id: "post-1" },
    });
    expect(groups[0]!.actors.map((a) => a.name)).toEqual(["Name p3", "Name p2", "Name p1"]);
    expect(page.sections.map((s) => s.key)).toEqual(["today"]);
    expect(page.timeZone).toBe("UTC");
    expect(page.nextCursor).toBeNull();
  });

  it("folds follows into one group, keeps likes of other posts and comments apart", async () => {
    const { env, sqlite } = fakeEnv();
    add(sqlite, { kind: "follow", actor: "f1", at: "2026-12-24T07:00:00.000Z" });
    add(sqlite, { kind: "like", actor: "p1", post: "post-1", at: "2026-12-24T07:10:00.000Z" });
    add(sqlite, {
      kind: "comment",
      actor: "c1",
      post: "post-1",
      snippet: "Clean",
      at: "2026-12-24T07:20:00.000Z",
    });
    add(sqlite, { kind: "like", actor: "p2", post: "post-2", at: "2026-12-24T07:30:00.000Z" });
    add(sqlite, { kind: "follow", actor: "f2", at: "2026-12-24T07:40:00.000Z" });

    const groups = groupsOf(await listAlertSections(env, ME, { timeZone: "UTC", now: NOW }));
    expect(groups.map((g) => [g.kind, g.count])).toEqual([
      ["follow", 2],
      ["like", 1],
      ["comment", 1],
      ["like", 1],
    ]);
    expect(groups[0]!.target).toEqual({ type: "followers", id: ME });
    expect(groups[2]).toMatchObject({ snippet: "Clean", target: { type: "post", id: "post-1" } });
    expect(groups[1]!.target).toEqual({ type: "post", id: "post-2" });
  });

  it("starts a new group after 50 people, like the app did", async () => {
    const { env, sqlite } = fakeEnv();
    for (let i = 0; i < 52; i++) {
      const at = new Date(Date.parse("2026-12-24T05:00:00.000Z") + i * 60_000).toISOString();
      add(sqlite, { kind: "like", actor: `p${i}`, post: "post-1", at });
    }
    const groups = groupsOf(await listAlertSections(env, ME, { timeZone: "UTC", now: NOW }));
    expect(groups.map((g) => g.count)).toEqual([50, 2]);
  });

  it("puts alerts in today, this week and earlier by the person's own time zone", async () => {
    const { env, sqlite } = fakeEnv();
    // 22:30 UTC on the 23rd is 01:30 on the 24th in Amman (UTC+3): today there, yesterday in UTC.
    const lateNight = add(sqlite, {
      kind: "comment",
      actor: "c1",
      post: "x",
      at: "2026-12-23T22:30:00.000Z",
    });
    // 22:30 UTC on the 17th is the 18th in Amman: the 7th day back (this week); in UTC, earlier.
    const weekEdge = add(sqlite, { kind: "comment", actor: "c2", post: "x", at: "2026-12-17T22:30:00.000Z" });
    const old = add(sqlite, { kind: "comment", actor: "c3", post: "x", at: "2026-12-01T12:00:00.000Z" });
    // In Los Angeles (UTC-8) it is 02:00 on the 24th: 07:30 UTC was 23:30 on the 23rd there.
    const laEvening = add(sqlite, {
      kind: "comment",
      actor: "c4",
      post: "x",
      at: "2026-12-24T07:30:00.000Z",
    });
    const amman = await listAlertSections(env, ME, { timeZone: "Asia/Amman", now: NOW });
    const utc = await listAlertSections(env, ME, { timeZone: "UTC", now: NOW });
    const la = await listAlertSections(env, ME, { timeZone: "America/Los_Angeles", now: NOW });
    const key = (id: string) => `comment:${id}:0`;

    expect(sectionOf(amman, key(lateNight))).toBe("today");
    expect(sectionOf(amman, key(weekEdge))).toBe("week");
    expect(sectionOf(amman, key(old))).toBe("earlier");
    expect(sectionOf(utc, key(lateNight))).toBe("week");
    expect(sectionOf(utc, key(weekEdge))).toBe("earlier");
    expect(sectionOf(utc, key(laEvening))).toBe("today");
    expect(sectionOf(la, key(laEvening))).toBe("week");
    expect(amman.sections.map((s) => s.key)).toEqual(["today", "week", "earlier"]);
    expect(amman.timeZone).toBe("Asia/Amman");
  });

  it("finds the start of a local day, summer time included", () => {
    const iso = (ms: number) => new Date(ms).toISOString();
    expect(iso(startOfDay(NOW.getTime(), "Asia/Amman"))).toBe("2026-12-23T21:00:00.000Z");
    expect(iso(startOfDay(NOW.getTime(), "Asia/Amman", 6))).toBe("2026-12-17T21:00:00.000Z");
    expect(iso(startOfDay(NOW.getTime(), "UTC"))).toBe("2026-12-24T00:00:00.000Z");
    // New York moves its clocks on 8 March 2026 at 02:00: that day starts in winter time (UTC-5).
    expect(iso(startOfDay(Date.parse("2026-03-08T20:00:00.000Z"), "America/New_York"))).toBe(
      "2026-03-08T05:00:00.000Z",
    );
    expect(iso(startOfDay(Date.parse("2026-03-09T20:00:00.000Z"), "America/New_York"))).toBe(
      "2026-03-09T04:00:00.000Z",
    );
  });

  it("puts unread alerts first as 'new', and keeps them new on later pages after reading", async () => {
    const { env, sqlite } = fakeEnv();
    add(sqlite, { kind: "comment", actor: "c1", post: "x", at: "2026-12-24T09:00:00.000Z", readAt: null });
    add(sqlite, { kind: "comment", actor: "c2", post: "x", at: "2026-12-24T08:00:00.000Z", readAt: null });
    add(sqlite, { kind: "comment", actor: "c3", post: "x", at: "2026-12-24T09:30:00.000Z" });

    const first = await listAlertSections(env, ME, { timeZone: "UTC", now: NOW, pageSize: 1 });
    expect(first.sections).toMatchObject([
      { key: "new", groups: [{ unread: true, actors: [{ id: "c1" }] }] },
    ]);
    // The app marks everything read when the page opens; the next page still shows the other one as new.
    sqlite.prepare("UPDATE alerts SET read_at = ? WHERE read_at IS NULL").run("2026-12-24T10:00:30.000Z");
    const second = await listAlertSections(env, ME, {
      timeZone: "UTC",
      now: new Date(NOW.getTime() + 60_000),
      cursor: first.nextCursor!,
      pageSize: 1,
    });
    expect(second.sections).toMatchObject([
      { key: "new", groups: [{ unread: true, actors: [{ id: "c2" }] }] },
    ]);
    const third = await listAlertSections(env, ME, {
      timeZone: "UTC",
      cursor: second.nextCursor!,
      pageSize: 1,
    });
    expect(third.sections).toMatchObject([
      { key: "today", groups: [{ unread: false, actors: [{ id: "c3" }] }] },
    ]);
    expect(third.nextCursor).toBeNull();
    expect(await unreadCount(env, ME)).toBe(0);
    // A fresh first page sees them all as read.
    const fresh = await listAlertSections(env, ME, {
      timeZone: "UTC",
      now: new Date(NOW.getTime() + 120_000),
    });
    expect(fresh.sections.map((s) => s.key)).toEqual(["today"]);
  });

  it("never splits or repeats a group across pages, even when its likes are far apart", async () => {
    const { env, sqlite } = fakeEnv();
    const at = (h: number) => `2026-12-24T0${h}:00:00.000Z`;
    // Likes on post P at 9, 7, 5, 3, 1; a comment at 8; likes on Q at 6, 4, 2.
    for (const h of [9, 7, 5, 3, 1]) add(sqlite, { kind: "like", actor: `p${h}`, post: "P", at: at(h) });
    add(sqlite, { kind: "comment", actor: "c", post: "P", snippet: "Nice", at: at(8) });
    for (const h of [6, 4, 2]) add(sqlite, { kind: "like", actor: `q${h}`, post: "Q", at: at(h) });
    // Older ones in another section, also folded across the boundary of pages.
    for (const d of [20, 19, 18])
      add(sqlite, { kind: "follow", actor: `f${d}`, at: `2026-12-${d}T12:00:00.000Z` });

    for (const size of [1, 2, 3, 30]) {
      const groups = (await everyPage(env, size)).flatMap(groupsOf);
      expect(
        groups.map((g: AlertGroup) => [g.kind, g.count]),
        `page size ${size}`,
      ).toEqual([
        ["like", 5],
        ["comment", 1],
        ["like", 3],
        ["follow", 3],
      ]);
      expect(new Set(groups.map((g) => g.key)).size).toBe(groups.length);
    }
    const pages = await everyPage(env, 3);
    expect(pages.map((p) => p.sections.map((s) => s.key))).toEqual([["today"], ["week"]]);
  });

  it("looks only at the newest alerts, however many a person has (ADR 0058)", async () => {
    const { env, sqlite } = fakeEnv();
    // More follows than the window, one a minute, all read and in "earlier".
    const total = SECTIONS_LOOK_BACK + 120;
    const start = Date.parse("2026-11-01T00:00:00.000Z");
    sqlite.exec("BEGIN");
    for (let i = 0; i < total; i += 1)
      add(sqlite, { kind: "follow", actor: `f${i}`, at: new Date(start + i * 60_000).toISOString() });
    sqlite.exec("COMMIT");

    const groups = (await everyPage(env, 30)).flatMap(groupsOf);
    // The newest SECTIONS_LOOK_BACK follows, 50 to a row; the oldest ones are left out.
    expect(groups.map((g) => g.count)).toEqual(Array(SECTIONS_LOOK_BACK / 50).fill(50));
    expect(groups[0]!.actors[0]!.id).toBe(`f${total - 1}`);
    const last = groups.at(-1)!;
    expect(last.actors[0]!.id).toBe(`f${total - SECTIONS_LOOK_BACK + 49}`);
    expect(new Set(groups.map((g) => g.key)).size).toBe(groups.length);
  });

  it("reads alerts through the recipient index and stops after the window (ADR 0058)", async () => {
    const { env, sqlite, reads } = fakeEnv();
    add(sqlite, { kind: "like", actor: "p1", post: "post-1", at: "2026-12-24T08:00:00.000Z" });
    await listAlertSections(env, ME, { timeZone: "UTC", now: NOW });
    const { sql, args } = reads.at(-1)!;
    const plan = sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...(args as never[])) as {
      id: number;
      parent: number;
      detail: string;
    }[];
    // This proves the plan of Node's own SQLite only. D1 runs its own SQLite version, and a newer
    // SQLite can word the plan a little differently, so the checks match the important words
    // (table, index, recipient) with a regex, not the whole line.
    const details = plan.map((p) => p.detail);
    // Both tables are searched by their (recipient, time) index, never scanned whole...
    expect(
      details.some((d) => /^SEARCH alerts USING .*INDEX idx_alerts_recipient \(recipient_id=/.test(d)),
    ).toBe(true);
    expect(
      details.some((d) =>
        /^SEARCH group_alerts USING .*INDEX idx_group_alerts_recipient \(recipient_id=/.test(d),
      ),
    ).toBe(true);
    expect(details.filter((d) => /^SCAN (alerts|group_alerts)\b/.test(d))).toEqual([]);
    // ...each in its own subquery read row by row in the index's order (no sort before it), so its
    // LIMIT (the look-back window) stops the read.
    expect(args).toContain(SECTIONS_LOOK_BACK);
    for (const table of ["alerts", "group_alerts"]) {
      const search = plan.find((p) => p.detail.startsWith(`SEARCH ${table} `))!;
      const parent = plan.find((p) => p.id === search.parent)!;
      expect(parent.detail, table).toMatch(/^CO-ROUTINE\b/);
      const siblings = plan.filter((p) => p.parent === search.parent).map((p) => p.detail);
      expect(siblings, table).toEqual([search.detail]);
    }
  });

  it("shows exactly the newest alerts of both tables together, on any page size (ADR 0058)", async () => {
    const { env, sqlite } = fakeEnv();
    // 700 comments and 600 group invites, mixed in time: 1,300 alerts, each its own row.
    const start = Date.parse("2026-11-01T00:00:00.000Z");
    const all: { key: string; at: string; id: string }[] = [];
    sqlite.exec("BEGIN");
    for (let i = 0; i < 1300; i += 1) {
      const at = new Date(start + i * 60_000).toISOString();
      if (i % 13 < 7) {
        const id = add(sqlite, { kind: "comment", actor: `c${i}`, post: "x", at });
        all.push({ key: `comment:${id}:0`, at, id });
      } else {
        const id = addGroupInvite(sqlite, { actor: `g${i}`, at });
        all.push({ key: `group_invite:${id}:0`, at, id });
      }
    }
    sqlite.exec("COMMIT");
    const newest = all
      .sort((a, b) => (a.at === b.at ? (a.id < b.id ? 1 : -1) : a.at < b.at ? 1 : -1))
      .slice(0, SECTIONS_LOOK_BACK)
      .map((a) => a.key);

    const onePage = await everyPage(env, 5000);
    expect(onePage).toHaveLength(1);
    const keys = groupsOf(onePage[0]!).map((g) => g.key);
    expect(keys).toEqual(newest);
    // Both tables are in the window.
    expect(keys.some((k) => k.startsWith("comment:"))).toBe(true);
    expect(keys.some((k) => k.startsWith("group_invite:"))).toBe(true);

    for (const size of [7, 333]) {
      const pages = await everyPage(env, size, "UTC", 1000);
      expect(
        pages.flatMap(groupsOf).map((g) => g.key),
        `page size ${size}`,
      ).toEqual(newest);
      // Older alerts exist: only the last page says so.
      expect(pages.at(-1)!.moreHistory, `page size ${size}`).toBe(true);
      expect(pages.slice(0, -1).every((p) => !p.moreHistory)).toBe(true);
    }
  });

  it("says when there is no older history", async () => {
    const { env, sqlite } = fakeEnv();
    for (let i = 0; i < SECTIONS_LOOK_BACK; i += 1)
      add(sqlite, {
        kind: "comment",
        actor: `c${i}`,
        post: "x",
        at: new Date(Date.parse("2026-11-01T00:00:00.000Z") + i * 60_000).toISOString(),
      });
    const pages = await everyPage(env, 400);
    expect(pages.flatMap(groupsOf)).toHaveLength(SECTIONS_LOOK_BACK);
    expect(pages.map((p) => p.moreHistory)).toEqual([false, false, false]);
  });

  it("tells the app about an unread alert it cannot show, so the badge does not stay stuck", async () => {
    // A late event (retried, or parked and sent again) is saved with its own old time, so it can
    // land behind the newest 1,000. The badge counts it, but no row shows it.
    const { env, sqlite } = fakeEnv();
    const start = Date.parse("2026-11-01T00:00:00.000Z");
    sqlite.exec("BEGIN");
    for (let i = 0; i < SECTIONS_LOOK_BACK; i += 1)
      add(sqlite, {
        kind: "comment",
        actor: `c${i}`,
        post: "x",
        at: new Date(start + i * 60_000).toISOString(),
      });
    sqlite.exec("COMMIT");
    add(sqlite, { kind: "comment", actor: "late", post: "x", at: "2026-10-01T00:00:00.000Z", readAt: null });

    expect(await unreadCount(env, ME)).toBe(1);
    const first = await listAlertSections(env, ME, { timeZone: "UTC", now: NOW });
    expect(groupsOf(first).some((g) => g.unread)).toBe(false);
    // The server says so; the app then marks all read (POST /alerts/read), as when a row is new.
    expect(first.hasUnread).toBe(true);

    await markAllRead(env, ME);
    expect(await unreadCount(env, ME)).toBe(0);
    const again = await listAlertSections(env, ME, { timeZone: "UTC", now: NOW });
    expect(again.hasUnread).toBe(false);
  });

  it("starts again from the top when the cursor is not one of ours", async () => {
    const { env, sqlite } = fakeEnv();
    add(sqlite, { kind: "comment", actor: "c1", post: "x", at: "2026-12-24T09:00:00.000Z" });
    const page = await listAlertSections(env, ME, { timeZone: "UTC", now: NOW, cursor: "not-a-cursor" });
    expect(groupsOf(page)).toHaveLength(1);
  });

  it("keeps the old flat list for older apps", async () => {
    const { env, sqlite } = fakeEnv();
    add(sqlite, { kind: "like", actor: "p1", post: "post-1", at: "2026-12-24T08:00:00.000Z" });
    add(sqlite, { kind: "like", actor: "p2", post: "post-1", at: "2026-12-24T08:10:00.000Z", readAt: null });
    const page = await listAlerts(env, ME);
    expect(page.items.map((a) => [a.actor.id, a.read])).toEqual([
      ["p2", false],
      ["p1", true],
    ]);
    expect(page.nextCursor).toBeNull();
  });

  it("keeps SQL out of the alerts service (layers rule, ADR 0052)", () => {
    const source = readFileSync(new URL("../../alerts/src/service.ts", import.meta.url).pathname, "utf8");
    expect(/\.prepare\(|\.batch\(/.test(source)).toBe(false);
  });
});
