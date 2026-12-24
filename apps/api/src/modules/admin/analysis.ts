import type { AdminAnalysis, AdminOverview, AdminRanked, AdminSeries, DayCount } from "@revo/contracts";

/**
 * The dashboard's maths (ADR 0052). Before, the web app worked these out; now every app gets the
 * same numbers from the API and only draws them. Pure functions: easy to test, no database.
 */

const DAY_MS = 86_400_000;
const DAYS = 30;
/** Ranked lists show this many rows, then "Other". */
const KEEP = 5;
/** D1 holds up to 10 GB per database; past 8 GB the dashboard warns. */
const DB_LIMIT_BYTES = 10e9;
const DB_WARN_BYTES = 8e9;

const sum = (days: DayCount[]) => days.reduce((s, d) => s + d.n, 0);
const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Every one of the last 30 days (oldest first); missing days are 0. */
export function last30(counts: DayCount[], now = Date.now()): DayCount[] {
  const byDay = new Map(counts.map((c) => [c.day, c.n]));
  return Array.from({ length: DAYS }, (_, i) => {
    const day = new Date(now - (DAYS - 1 - i) * DAY_MS).toISOString().slice(0, 10);
    return { day, n: byDay.get(day) ?? 0 };
  });
}

/** Last 7 days against the 7 before, in percent; null when there is nothing to compare. */
export function weekChange(counts: DayCount[], now = Date.now()): number | null {
  const days = last30(counts, now);
  const recent = sum(days.slice(-7));
  const before = sum(days.slice(-14, -7));
  if (before === 0) return null;
  return Math.round(((recent - before) / before) * 100);
}

export function series(counts: DayCount[], now = Date.now()): AdminSeries {
  const days = last30(counts, now);
  const total = sum(days);
  return { days, total, dailyAverage: Math.round(total / DAYS), weekChange: weekChange(counts, now) };
}

/**
 * A ranked list: every row with its share of `of` (people active this month), the top five,
 * and the rest folded into one "Other" row. Just one more row than five shows as itself.
 */
export function ranked(rows: { name: string; n: number }[], of: number): AdminRanked {
  const base = Math.max(1, of, ...rows.map((r) => r.n));
  const share = (n: number) => ({
    share: Math.round((n / base) * 100),
    bar: Math.min(100, (n / base) * 100),
  });
  const all = rows.map((r) => ({ name: r.name, n: r.n, ...share(r.n) }));
  if (all.length <= KEEP + 1) return { rows: all, top: all, other: null };
  const rest = all.slice(KEEP);
  const n = rest.reduce((s, r) => s + r.n, 0);
  return { rows: all, top: all.slice(0, KEEP), other: { count: rest.length, n, ...share(n) } };
}

/** a / b to one decimal, or null when b is 0. */
const ratio = (a: number, b: number) => (b > 0 ? round1(a / b) : null);

export function analyse(o: Omit<AdminOverview, "analysis" | "generatedAt">, now = Date.now()): AdminAnalysis {
  const c = o.content;
  const s = {
    signUps: series(o.users.signUps, now),
    active: series(o.users.active, now),
    posts: series(c.posts, now),
    likes: series(c.likes, now),
    comments: series(c.comments, now),
    listings: series(c.listings, now),
    messages: series(c.messages, now),
  };
  const requests = o.health.reduce((t, h) => t + h.requests, 0);
  const errors = o.health.reduce((t, h) => t + h.errors, 0);
  // Hours with no timed sample don't pull the average down.
  const timed = o.health.filter((h) => h.avgMs > 0);
  const avgMs = timed.length ? Math.round(timed.reduce((t, h) => t + h.avgMs, 0) / timed.length) : 0;
  const biggestBytes = Math.max(0, ...o.databases.map((d) => d.bytes));
  return {
    ...s,
    countries: ranked(o.countries, o.users.month),
    platforms: ranked(o.platforms, o.users.month),
    apps: ranked(o.apps, o.users.month),
    stickiness: o.users.month > 0 ? Math.round((o.users.today / o.users.month) * 100) : 0,
    ratios: {
      postsPerActive: ratio(s.posts.total, o.users.month),
      likesPerPost: ratio(s.likes.total, s.posts.total),
      commentsPerPost: ratio(s.comments.total, s.posts.total),
    },
    health: { requests, errors, errorRate: requests > 0 ? round2((errors / requests) * 100) : null, avgMs },
    storage: {
      biggestBytes,
      usedPercent: round1((biggestBytes / DB_LIMIT_BYTES) * 100),
      nearFull: biggestBytes > DB_WARN_BYTES,
    },
  };
}
