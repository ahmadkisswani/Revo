import { describe, expect, it } from "vitest";
import { analyse, last30, ranked, series, weekChange } from "../src/modules/admin/analysis";

const now = Date.parse("2026-12-24T12:00:00Z");
const day = (ago: number) => new Date(now - ago * 86_400_000).toISOString().slice(0, 10);

describe("dashboard maths (moved from the web app, ADR 0052)", () => {
  it("keeps the top five and folds the rest into Other", () => {
    const rows = Array.from({ length: 9 }, (_, i) => ({ name: `C${i}`, n: 10 - i }));
    const { top, other } = ranked(rows, 100);
    expect(top.map((r) => r.name)).toEqual(["C0", "C1", "C2", "C3", "C4"]);
    expect(other).toMatchObject({ count: 4, n: 5 + 4 + 3 + 2 });
  });
  it("doesn't make an Other row for just one more", () => {
    const rows = Array.from({ length: 6 }, (_, i) => ({ name: `C${i}`, n: 1 }));
    expect(ranked(rows, 10).other).toBeNull();
    expect(ranked(rows, 10).top).toHaveLength(6);
  });
  it("gives each row its share of the people active this month", () => {
    const { rows, other } = ranked(
      [
        { name: "JO", n: 50 },
        { name: "SA", n: 25 },
      ],
      200,
    );
    expect(rows.map((r) => r.share)).toEqual([25, 13]);
    expect(rows[0]!.bar).toBe(25);
    expect(other).toBeNull();
    // A count larger than the month (rare, data a moment apart) never goes past 100%.
    expect(ranked([{ name: "JO", n: 9 }], 3).rows[0]).toMatchObject({ share: 100, bar: 100 });
  });
  it("compares the last 7 days with the 7 before", () => {
    const counts = [
      ...Array.from({ length: 7 }, (_, i) => ({ day: day(i), n: 3 })),
      ...Array.from({ length: 7 }, (_, i) => ({ day: day(i + 7), n: 2 })),
    ];
    expect(weekChange(counts, now)).toBe(50);
    expect(weekChange([{ day: day(0), n: 5 }], now)).toBeNull();
  });
  it("fills every one of the 30 days and works out totals and the daily average", () => {
    const days = last30([{ day: day(0), n: 4 }], now);
    expect(days).toHaveLength(30);
    expect(days[29]).toEqual({ day: day(0), n: 4 });
    expect(days[0]).toEqual({ day: day(29), n: 0 });
    const s = series(
      [
        { day: day(0), n: 45 },
        { day: day(40), n: 99 },
      ],
      now,
    );
    expect(s.total).toBe(45);
    expect(s.dailyAverage).toBe(2);
  });
  it("works out stickiness, ratios, error rate, speed and storage", () => {
    const a = analyse(
      {
        users: { total: 10, today: 3, week: 5, month: 12, signUps: [], active: [] },
        countries: [],
        platforms: [],
        apps: [],
        content: {
          posts: [{ day: day(1), n: 6 }],
          likes: [{ day: day(1), n: 9 }],
          comments: [],
          listings: [],
          messages: [],
        },
        databases: [
          { name: "auth", bytes: 2e9 },
          { name: "posts", bytes: 8.5e9 },
        ],
        health: [
          { hour: "2026-12-24T10", requests: 300, errors: 3, avgMs: 40 },
          { hour: "2026-12-24T11", requests: 100, errors: 0, avgMs: 0 },
          { hour: "2026-12-24T12", requests: 100, errors: 0, avgMs: 21 },
        ],
      },
      now,
    );
    expect(a.stickiness).toBe(25);
    expect(a.ratios).toEqual({ postsPerActive: 0.5, likesPerPost: 1.5, commentsPerPost: 0 });
    expect(a.health).toEqual({ requests: 500, errors: 3, errorRate: 0.6, avgMs: 31 });
    expect(a.storage).toEqual({ biggestBytes: 8.5e9, usedPercent: 85, nearFull: true });
  });
  it("says null where there is nothing to divide by", () => {
    const a = analyse(
      {
        users: { total: 0, today: 0, week: 0, month: 0, signUps: [], active: [] },
        countries: [],
        platforms: [],
        apps: [],
        content: { posts: [], likes: [], comments: [], listings: [], messages: [] },
        databases: [],
        health: [],
      },
      now,
    );
    expect(a.stickiness).toBe(0);
    expect(a.ratios).toEqual({ postsPerActive: null, likesPerPost: null, commentsPerPost: null });
    expect(a.health).toEqual({ requests: 0, errors: 0, errorRate: null, avgMs: 0 });
    expect(a.storage).toEqual({ biggestBytes: 0, usedPercent: 0, nearFull: false });
  });
});
